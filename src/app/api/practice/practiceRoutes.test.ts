import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";

/*
 * 실습의 중계 라우트(명세 ⑭ §24 "제출" · TESTING-practice.md "중계 라우트") — 지키는 줄:
 * - 읽기 넷(problems · problem · solution · submissions GET)과 한 건(submissions/<번호>)은 backend 의 같은 길에 질의를 글자 그대로 붙인다.
 * - 제출(POST submissions)은 따로: 몸 4MiB(4,194,304바이트)까지 — 64KB 를 넘는 몸이 backend 에 바이트 그대로 닿고, 넘으면 413(backend 를 부르지 않는다).
 *   기한 100초 — 10초에 끊기지 않는다.
 * - 쿠키와 content-type 만 옮긴다 · X-Request-Id(들어온 값 이음) · X-Caller-Service: front · 응답은 no-store · 상태 코드와 몸 그대로.
 * - backend 에 닿지 못하면 503 backend_unreachable 의 봉투.
 * - 제출 번호가 경로 조각의 꼴(`[0-9A-Za-z-]{1,64}`)이 아니면 backend 를 부르지 않고 422 invalid_submission_id.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn(() => Promise.resolve()) }));

/** 한 건의 라우트만 둘째 인자(경로의 번호)를 받는다 — 나머지는 받지 않으므로 이 꼴에 그대로 들어맞는다 */
type RouteContext = { params: Promise<{ id: string }> };
// 메서드 꼴로 적어 매개변수를 양쪽으로 맞춰 본다 — 둘째 인자가 꼭 있어야 하는 한 건의 GET 도, 없는 나머지 GET · POST 도 이 꼴에 든다
type Handler = { handle(request: NextRequest, context?: RouteContext): Promise<Response> }["handle"];
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", Handler>>;

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  problems: () => import("./problems/route"),
  problem: () => import("./problem/route"),
  solution: () => import("./solution/route"),
  submissions: () => import("./submissions/route"),
  submission: () => import("./submissions/[id]/route"),
  review: () => import("./submissions/[id]/review/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const OWNER_COOKIE = "study_owner=signed-owner-token; study_visitor=Q2xhdWRl";
const SUBMISSION_ID = "11111111-2222-4333-8444-555555555555";
const FOUR_MIB = 4 * 1024 * 1024;
const NO_STORE = /no-store/;

interface ReadPath { route: string; pathAndQuery: string; context?: RouteContext }
const READ_PATHS: ReadPath[] = [
  { route: "problems", pathAndQuery: "/api/practice/problems?topic=cs/os/process" },
  { route: "problem", pathAndQuery: "/api/practice/problem?path=cs/os/process/practice/01-fork" },
  { route: "solution", pathAndQuery: "/api/practice/solution?path=cs/os/process/practice/01-fork" },
  { route: "submissions", pathAndQuery: "/api/practice/submissions?path=cs/os/process/practice/01-fork" },
  { route: "submission", pathAndQuery: `/api/practice/submissions/${SUBMISSION_ID}`, context: { params: Promise.resolve({ id: SUBMISSION_ID }) } },
  { route: "review", pathAndQuery: `/api/practice/submissions/${SUBMISSION_ID}/review`, context: { params: Promise.resolve({ id: SUBMISSION_ID }) } },
];
const LABELLED_READ_PATHS = READ_PATHS.map((path) => [`GET ${path.pathAndQuery}`, path] as const);

function browserRequest(pathAndQuery: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}): NextRequest {
  const headers: Record<string, string> = { ...BROWSER_ONLY_HEADERS, cookie: OWNER_COOKIE, ...init.headers };
  return new NextRequest(`http://front.test${pathAndQuery}`, { method: init.method ?? "GET", headers, body: init.body, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1]);
}

function submissionRequest(body: string, headers: Record<string, string> = { "content-length": String(Buffer.byteLength(body)) }) {
  return browserRequest("/api/practice/submissions", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });
}

/** 크기가 정확히 `bytes` 인 제출 몸(ASCII) */
function submissionBodyOfBytes(bytes: number): string {
  const head = "{\"path\":\"cs/os/process/practice/01-fork\",\"files\":[{\"path\":\"solution.py\",\"content\":\"";
  const tail = "\"}]}";
  return head + "a".repeat(bytes - head.length - tail.length) + tail;
}

const VERDICT_ENVELOPE = { success: true, data: { submission_id: SUBMISSION_ID, status: "failed", recorded: true } };

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("실습의 읽기 — 공통 중계로 backend 의 같은 길에", () => {
  it.each(LABELLED_READ_PATHS)("%s 는 경로 · 질의 · cookie 를 그대로 보내고 다른 머리글은 넘기지 않는다 · 응답은 상태와 봉투 그대로", async (_label, path) => {
    const handler = (await loadRoute(path.route)).GET;
    expect(handler, `${path.route} 에 GET 이 없다`).toBeTypeOf("function");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { ok: path.pathAndQuery } }));

    const response = await handler!(browserRequest(path.pathAndQuery), path.context);

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}${path.pathAndQuery}`);
    expect(calls[0].headers.get("cookie")).toBe(OWNER_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { ok: path.pathAndQuery } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });

  it.each(LABELLED_READ_PATHS)("%s — backend 의 거절(403 owner_only)을 상태와 봉투 그대로 · no-store", async (_label, path) => {
    const handler = (await loadRoute(path.route)).GET!;
    fakeBackend(() => backendRejection(403, "owner_only"));
    const response = await handler(browserRequest(path.pathAndQuery), path.context);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "owner_only" } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });

  it.each(LABELLED_READ_PATHS)("%s — backend 가 public 캐시를 허락해도 응답은 no-store", async (_label, path) => {
    const handler = (await loadRoute(path.route)).GET!;
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: {} });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    const response = await handler(browserRequest(path.pathAndQuery), path.context);
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
    expect(response.headers.get("cache-control")).not.toMatch(/public|max-age/);
  });

  it.each(LABELLED_READ_PATHS)("%s — backend 에 닿지 못하면 503 backend_unreachable · no-store", async (_label, path) => {
    const handler = (await loadRoute(path.route)).GET!;
    unreachableBackend();
    const response = await handler(browserRequest(path.pathAndQuery), path.context);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });

  it("route 파일마다 backend 에 있는 메서드만 연다", async () => {
    const expected: Record<string, string[]> = {
      problems: ["GET"], problem: ["GET"], solution: ["GET"], submissions: ["GET", "POST"], submission: ["GET"], review: ["GET", "POST"],
    };
    for (const [route, methods] of Object.entries(expected)) {
      const routeModule = await loadRoute(route);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect([...opened].sort(), route).toEqual(methods);
    }
  });

  it.each([
    "?path=@evil.example/x",
    "?path=//evil.example/x&next=http://evil.example/",
    "?path=..%2F..%2Fapi%2Fowner",
  ])("질의 %s 도 backend 의 주소 · 고정 경로 밖으로 나가지 못한다", async (query) => {
    for (const route of ["problem", "solution", "submissions"]) {
      const { GET } = await loadRoute(route);
      const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
      await GET!(browserRequest(`/api/practice/${route}${query}`));
      expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
      expect(calls[0].url.pathname).toBe(`/api/practice/${route}`);
      expect(calls[0].url.search).toBe(query);
    }
  });
});

describe("실습의 한 건 — 제출 번호는 경로 조각 하나", () => {
  it.each([[".."], ["../../api/owner"], ["a/b"], ["x".repeat(65)], ["번호"], ["a b"]])("꼴이 틀린 번호(%s)는 backend 를 부르지 않고 422 invalid_submission_id · no-store", async (id) => {
    const { GET } = await loadRoute("submission");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await GET!(browserRequest(`/api/practice/submissions/${encodeURIComponent(id)}`), { params: Promise.resolve({ id }) });
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ success: false, error: { code: "invalid_submission_id" } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });

  it("꼴이 맞는 번호는 그 번호의 길로 — 대문자 UUID 도", async () => {
    const { GET } = await loadRoute("submission");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const upper = SUBMISSION_ID.toUpperCase();
    await GET!(browserRequest(`/api/practice/submissions/${upper}`), { params: Promise.resolve({ id: upper }) });
    expect(calls.map((call) => call.url.pathname)).toEqual([`/api/practice/submissions/${upper}`]);
  });
});

describe("실습의 제출 — 몸 4MiB", () => {
  it("64KB 를 넘는 몸(200KB)이 backend 에 바이트 그대로 닿는다", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = submissionBodyOfBytes(200 * 1024);
    const response = await POST!(submissionRequest(body));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/practice/submissions`);
    expect(calls[0].body).toBe(body);
    expect(response.status).toBe(200);
  });

  it("한글 · 줄바꿈 · 이스케이프가 든 몸도 바이트 그대로", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = "{ \"path\" : \"cs/os/process/practice/01-fork\",\n \"files\":[{\"path\":\"solution.py\",\"content\":\"# 한글 \\u00e9 \\\"q\\\"\\n\"}] }";
    await POST!(submissionRequest(body));
    expect(calls[0].body).toBe(body);
  });

  it("딱 4MiB(4,194,304바이트)인 몸은 backend 에 그대로 간다", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = submissionBodyOfBytes(FOUR_MIB);
    expect(Buffer.byteLength(body)).toBe(FOUR_MIB);
    const response = await POST!(submissionRequest(body));
    expect(calls).toHaveLength(1);
    expect(calls[0].body.length).toBe(FOUR_MIB);
    expect(response.status).toBe(200);
  });

  it("Content-Length 가 4MiB 를 넘으면 backend 를 부르지 않고 413 request_body_too_large · no-store", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = submissionBodyOfBytes(FOUR_MIB + 1);
    const response = await POST!(submissionRequest(body));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ success: false, error: { code: "request_body_too_large" } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });

  it("길이를 밝히지 않은 몸이 4MiB 를 넘어도 413 — 바이트로 잰다(한글: 글자 수는 4MiB 아래)", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = `{"path":"cs/os/process/practice/01-fork","files":[{"path":"a.py","content":"${"가".repeat(1_398_200)}"}]}`;
    expect(body.length).toBeLessThan(FOUR_MIB);
    expect(Buffer.byteLength(body)).toBeGreaterThan(FOUR_MIB);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(body);
        for (let offset = 0; offset < bytes.length; offset += 256 * 1024) controller.enqueue(bytes.slice(offset, offset + 256 * 1024));
        controller.close();
      },
    });
    const response = await POST!(browserRequest("/api/practice/submissions", { method: "POST", body: stream, headers: { "content-type": "application/json" } }));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
  });
});

describe("실습의 제출 — 머리글과 응답", () => {
  it("쿠키와 content-type 만 옮긴다 · X-Request-Id 를 잇는다 · X-Caller-Service 는 front(들어온 값을 옮기지 않는다)", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = submissionBodyOfBytes(1000);
    await POST!(submissionRequest(body, { "content-length": String(body.length), "x-caller-service": "edge" }));
    expect(calls[0].headers.get("cookie")).toBe(OWNER_COOKIE);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
  });

  it("들어온 X-Request-Id 의 꼴이 틀리면 새 값을 싣는다", async () => {
    const { POST } = await loadRoute("submissions");
    const { calls } = fakeBackend(() => backendResponse(200, VERDICT_ENVELOPE));
    const body = submissionBodyOfBytes(500);
    await POST!(submissionRequest(body, { "content-length": String(body.length), "x-request-id": "bad:value" }));
    expect(calls[0].headers.get("x-request-id")).toMatch(/^req-[0-9a-f]{12}$/);
  });

  it.each([
    [200, VERDICT_ENVELOPE],
    [429, { success: false, error: { code: "runner_busy" } }],
    [429, { success: false, error: { code: "runner_limit_reached" } }],
    [502, { success: false, error: { code: "problem_broken" } }],
    [503, { success: false, error: { code: "runner_unavailable" } }],
    [504, { success: false, error: { code: "runner_timeout" } }],
    [422, { success: false, error: { code: "invalid_submission", detail: "경로가 겹친다" } }],
    [403, { success: false, error: { code: "owner_only" } }],
  ])("backend 의 %i 를 상태 코드와 봉투 그대로 · no-store", async (status, envelope) => {
    const { POST } = await loadRoute("submissions");
    fakeBackend(() => {
      const response = backendResponse(status, envelope);
      response.headers.set("cache-control", "public, max-age=60");
      return response;
    });
    const response = await POST!(submissionRequest(submissionBodyOfBytes(300)));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(envelope);
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
    expect(response.headers.get("cache-control")).not.toMatch(/public/);
  });

  it("backend 가 JSON 이 아닌 몸으로 답해도 상태와 몸을 그대로 돌려준다(던지지 않는다)", async () => {
    const { POST } = await loadRoute("submissions");
    fakeBackend(() => new Response("<html>502 Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } }));
    const response = await POST!(submissionRequest(submissionBodyOfBytes(300)));
    expect(response.status).toBe(502);
    expect(await response.text()).toBe("<html>502 Bad Gateway</html>");
  });

  it("backend 에 닿지 못하면 503 backend_unreachable 의 봉투 · no-store", async () => {
    const { POST } = await loadRoute("submissions");
    unreachableBackend();
    const response = await POST!(submissionRequest(submissionBodyOfBytes(300)));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(response.headers.get("cache-control")).toMatch(NO_STORE);
  });
});

describe("실습의 제출 — 기한 100초", () => {
  /**
   * backend 가 답하지 않고, fetch 에 넘어온 signal 이 끊기면 그때 거절한다.
   * 끊김은 fetch 에 넘어온 signal 자체로 본다 — 가짜 backend(`fakeBackend`)가 적는 `call.signal` 은 그것으로 새로 만든 `Request` 의
   * signal 이라 부모를 약한 참조로 따라가고, 그 `Request` 를 아무도 쥐지 않으면 GC 뒤에 끊김이 전해지지 않는다(전체 실행에서 흔들렸다).
   * Request 하나로 부르는 구현이면 그 Request 를 붙잡아 둔다(같은 까닭).
   */
  function silentBackend() {
    const signals: AbortSignal[] = [];
    const heldRequests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      heldRequests.push(input);
      const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
      if (!signal) return Promise.reject(new Error("기한의 signal 없이 backend 를 불렀다"));
      signals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        if (signal.aborted) reject(signal.reason);
        signal.addEventListener("abort", () => reject(signal.reason ?? new DOMException("aborted", "AbortError")), { once: true });
      });
    }));
    return { signals, heldRequests };
  }

  /** 가짜 타이머 — AbortSignal.timeout 도 가짜 setTimeout 위에서 돌게 한다(구현이 어느 것을 쓰든 같은 시계) */
  function useFakeClock() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds: number) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("The operation timed out.", "TimeoutError")), milliseconds);
      return controller.signal;
    });
  }

  const flushRealTasks = async () => { for (let round = 0; round < 5; round++) await new Promise((resolve) => setImmediate(resolve)); };

  it("10초 · 99초에는 끊기지 않고, 100초가 지나면 끊겨 503 backend_unreachable", async () => {
    const { POST } = await loadRoute("submissions");
    useFakeClock();
    const { signals } = silentBackend();
    let settled: Response | null = null;
    const pending = POST!(submissionRequest(submissionBodyOfBytes(300))).then((response) => { settled = response; return response; });
    await flushRealTasks();
    expect(signals, "backend 를 부르지 않았다").toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10_001);
    await flushRealTasks();
    expect(signals[0].aborted, "10초에 끊겼다(공통 중계의 기한)").toBe(false);
    expect(settled).toBeNull();

    await vi.advanceTimersByTimeAsync(89_000);   // 99.001초
    await flushRealTasks();
    expect(signals[0].aborted, "100초 전에 끊겼다").toBe(false);
    expect(settled).toBeNull();

    await vi.advanceTimersByTimeAsync(1_100);    // 100.101초
    await flushRealTasks();
    expect(settled, "100초가 지나도 끊기지 않았다").not.toBeNull();
    const response = await pending;
    expect(signals[0].aborted).toBe(true);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

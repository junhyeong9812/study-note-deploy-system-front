import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_ONLY_HEADERS, CHAT_COOKIE_EXPIRED, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED,
  VISITOR_COOKIE_ISSUED, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "./fakeBackend.testing";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

async function loadRelay() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./backendRelay");
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("copySetCookies — Set-Cookie 를 개수 그대로 옮긴다", () => {
  it("둘이면 둘을 하나씩 옮기고 Expires 의 쉼표에서 깨지지 않는다", async () => {
    const { copySetCookies } = await loadRelay();
    const source = backendResponse(200, {}, [VISITOR_COOKIE_ISSUED, CHAT_COOKIE_EXPIRED]).headers;
    const target = new Headers({ "content-type": "application/json" });
    copySetCookies(source, target);
    expect(target.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED, CHAT_COOKIE_EXPIRED]);
    expect(target.get("content-type")).toBe("application/json");
  });

  it("없으면 하나도 놓지 않는다", async () => {
    const { copySetCookies } = await loadRelay();
    const target = new Headers();
    copySetCookies(backendResponse(200, {}).headers, target);
    expect(target.getSetCookie()).toEqual([]);
  });
});

describe("relayToBackend — 요청을 backend 의 고정 경로로 옮긴다", () => {
  it("메서드와 질의 문자열을 그대로 backend 의 그 경로로 보낸다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await relayToBackend(
      new Request("http://front.test/api/quiz/answers?topic=cs/network/tcp-handshake&number=3"), "/api/quiz/answers");
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/quiz/answers?topic=cs/network/tcp-handshake&number=3`);
  });

  it("본문을 바꾸지 않고 보낸다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const body = '{"attempt_id":"0f8fad5b-d9cb-469f-a165-70867728950e","answer":"  세 번 악수한다\\n그리고 끝 "}';
    await relayToBackend(new Request("http://front.test/api/quiz/answers", {
      method: "POST", headers: { "content-type": "application/json" }, body,
    }), "/api/quiz/answers");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toBe(body);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
  });

  // ⑬ T2 로 바뀜: 요청 식별자는 front 가 새로 내지 않고 들어온 값(nginx 가 정한 추적의 ID)을 싣는다 — 꼴이 맞으면
  it("요청의 cookie 를 그대로 넘기고 들어온 요청 식별자(꼴이 맞는 것)를 싣는다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const cookie = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
    await relayToBackend(new Request("http://front.test/api/quiz/review", {
      headers: { cookie, "x-request-id": "browser-chosen-id" },
    }), "/api/quiz/review");
    expect(calls[0].headers.get("cookie")).toBe(cookie);
    expect(calls[0].headers.get("x-request-id")).toBe("browser-chosen-id");
  });

  it("브라우저가 보낸 다른 헤더(host · authorization · x-forwarded-* …)는 backend 로 가지 않는다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await relayToBackend(new Request("http://front.test/api/quiz/answers", {
      method: "POST",
      headers: { ...BROWSER_ONLY_HEADERS, cookie: "study_visitor=abc", "content-type": "application/json" },
      body: "{}",
    }), "/api/quiz/answers");
    const sentNames = [...calls[0].headers.keys()];
    expect(sentNames.filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);   // ⑬ T2: 들어온 추적의 ID 는 그대로 잇는다
  });

  it.each([
    [200, { success: true, data: { saved: true } }],
    [404, { success: false, error: { code: "not_found" } }],
    [409, { success: false, error: { code: "question_changed" } }],
    [422, { success: false, error: { code: "answer_too_long" } }],
    [503, { success: false, error: { code: "content_unavailable" } }],
  ])("backend 의 상태 코드 %i 와 봉투를 그대로 돌려준다", async (status, envelope) => {
    const { relayToBackend } = await loadRelay();
    fakeBackend(() => backendResponse(status, envelope));
    const response = await relayToBackend(new Request("http://front.test/api/quiz/questions?topic=cs/a"), "/api/quiz/questions");
    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual(envelope);
  });

  it("backend 의 Set-Cookie 가 둘이면 응답에도 둘이 하나씩 있다", async () => {
    const { relayToBackend } = await loadRelay();
    fakeBackend(() => backendResponse(200, { success: true, data: {} }, [VISITOR_COOKIE_EXPIRED, CHAT_COOKIE_EXPIRED]));
    const response = await relayToBackend(new Request("http://front.test/api/quiz/my-records", { method: "DELETE" }), "/api/quiz/my-records");
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED, CHAT_COOKIE_EXPIRED]);
  });

  it("backend 가 Set-Cookie 를 내리지 않으면 응답에도 없다", async () => {
    const { relayToBackend } = await loadRelay();
    fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await relayToBackend(new Request("http://front.test/api/quiz/questions?topic=cs/a"), "/api/quiz/questions");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("backend 에 닿지 못하면 503 backend_unreachable 봉투", async () => {
    const { relayToBackend } = await loadRelay();
    unreachableBackend();
    const response = await relayToBackend(new Request("http://front.test/api/quiz/questions?topic=cs/a"), "/api/quiz/questions");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("시간 제한은 10초 — 그 시간이 지나 끊기면 503 backend_unreachable", async () => {
    const { relayToBackend } = await loadRelay();
    const timeoutController = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeoutController.signal);
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      signal?.addEventListener("abort", () => reject(signal.reason));
    }));
    vi.stubGlobal("fetch", fetchMock);

    const pending = relayToBackend(new Request("http://front.test/api/quiz/review"), "/api/quiz/review");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    timeoutController.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

    const response = await pending;
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

// ---- 방문자마다 다른 응답은 캐시되지 않는다 ----
const NO_STORE = "private, no-store";

describe("relayToBackend — 응답은 언제나 Cache-Control: private, no-store", () => {
  it.each([
    ["성공", () => backendResponse(200, { success: true, data: {} })],
    ["backend 의 거절 봉투", () => backendRejection(404, "visitor_unknown")],
    ["backend 의 장애 봉투", () => backendRejection(503, "storage_unavailable")],
  ])("%s 응답", async (_label, respond) => {
    const { relayToBackend } = await loadRelay();
    fakeBackend(respond);
    const response = await relayToBackend(new Request("http://front.test/api/quiz/review"), "/api/quiz/review");
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it.each(["public, max-age=600", "no-store", "max-age=31536000, immutable"])(
    "backend 가 Cache-Control: %s 를 줘도 이 값이다", async (upstreamValue) => {
      const { relayToBackend } = await loadRelay();
      fakeBackend(() => {
        const response = backendResponse(200, { success: true, data: {} }, [VISITOR_COOKIE_ISSUED]);
        response.headers.set("cache-control", upstreamValue);
        return response;
      });
      const response = await relayToBackend(new Request("http://front.test/api/quiz/my-records"), "/api/quiz/my-records");
      expect(response.headers.get("cache-control")).toBe(NO_STORE);
      expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED]);
    },
  );

  it("backend 에 닿지 못한 503 에도", async () => {
    const { relayToBackend } = await loadRelay();
    unreachableBackend();
    const response = await relayToBackend(new Request("http://front.test/api/quiz/review"), "/api/quiz/review");
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });
});

// ---- 중계가 받는 본문의 상한 ----
const BODY_LIMIT_BYTES = 64 * 1024;
const TOO_LARGE = { success: false, error: { code: "request_body_too_large" } };
const BODY_TIMEOUT = { success: false, error: { code: "request_body_timeout" } };

function postRequest(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request("http://front.test/api/quiz/answers", {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body, duplex: "half",
  } as RequestInit);
}

/** 길이 머리글 없이 chunkBytes 씩 1MB 까지 흘리는 큰 본문 — 읽힌 바이트 수를 센다(끝까지 읽어도 끝나게 1MB 에서 닫는다) */
const LARGE_BODY_BYTES = 1024 * 1024;
function endlessBody(chunkBytes: number) {
  const pulled = { bytes: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled.bytes >= LARGE_BODY_BYTES) { controller.close(); return; }
      pulled.bytes += chunkBytes;
      controller.enqueue(new Uint8Array(chunkBytes).fill(0x61));
    },
    cancel() { pulled.cancelled = true; },
  });
  return { stream, pulled };
}

/** 길이 머리글 없이 text 를 chunkBytes 씩 나눠 흘리고 끝나는 본문 */
function chunkedBody(text: string, chunkBytes: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) { controller.close(); return; }
      controller.enqueue(bytes.slice(offset, offset + chunkBytes));
      offset += chunkBytes;
    },
  });
}

describe("relayToBackend — 본문 상한 64KB", () => {
  it("Content-Length 가 64KB + 1 이면 backend 를 부르지 않고 413 request_body_too_large", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const body = "a".repeat(BODY_LIMIT_BYTES + 1);
    const response = await relayToBackend(postRequest(body, { "content-length": String(BODY_LIMIT_BYTES + 1) }), "/api/quiz/answers");
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual(TOO_LARGE);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("Content-Length 가 아주 크다고 말하면 본문을 읽기 전에 413 — 본문을 끝까지 읽지 않는다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const { stream, pulled } = endlessBody(16 * 1024);
    const response = await relayToBackend(postRequest(stream, { "content-length": String(10 * 1024 * 1024) }), "/api/quiz/answers");
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual(TOO_LARGE);
    expect(pulled.bytes).toBeLessThanOrEqual(BODY_LIMIT_BYTES + 2 * 16 * 1024);
  });

  it("딱 64KB(Content-Length 65536)는 그대로 backend 로 간다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { saved: true } }));
    const body = "a".repeat(BODY_LIMIT_BYTES);
    const response = await relayToBackend(postRequest(body, { "content-length": String(BODY_LIMIT_BYTES) }), "/api/quiz/answers");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(body);
    expect(response.status).toBe(200);
  });

  it("길이 머리글이 없는 본문이 64KB 를 넘으면 읽다가 끊고 413 — backend 를 부르지 않는다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const { stream, pulled } = endlessBody(16 * 1024);
    const response = await relayToBackend(postRequest(stream), "/api/quiz/answers");
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual(TOO_LARGE);
    expect(pulled.bytes).toBeLessThanOrEqual(BODY_LIMIT_BYTES + 2 * 16 * 1024);
  });

  it("길이 머리글이 없는 본문이 딱 64KB(여러 조각)면 바꾸지 않고 backend 로 간다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { saved: true } }));
    const body = "가나".repeat(BODY_LIMIT_BYTES / 6) + "a".repeat(BODY_LIMIT_BYTES % 6);
    expect(new TextEncoder().encode(body).length).toBe(BODY_LIMIT_BYTES);
    const response = await relayToBackend(postRequest(chunkedBody(body, 7_000)), "/api/quiz/answers");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(body);
    expect(response.status).toBe(200);
  });

  it("길이 머리글이 없는 본문이 64KB + 1 바이트면 413", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await relayToBackend(postRequest(chunkedBody("a".repeat(BODY_LIMIT_BYTES + 1), 7_000)), "/api/quiz/answers");
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
  });

  it("본문이 10초 기한 안에 다 오지 않으면 끊고 408 request_body_timeout — backend 를 부르지 않는다", async () => {
    const { relayToBackend } = await loadRelay();
    const timeoutController = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeoutController.signal);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    let pulls = 0;
    const stalled = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls === 1) { controller.enqueue(new TextEncoder().encode('{"answer":"')); return; }
        return new Promise<void>(() => {});   // 다음 조각이 영영 오지 않는다
      },
    });

    const pending = relayToBackend(postRequest(stalled), "/api/quiz/answers");
    await vi.waitFor(() => expect(pulls).toBeGreaterThanOrEqual(2));
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    timeoutController.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));

    const response = await pending;
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(408);
    expect(await response.json()).toEqual(BODY_TIMEOUT);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("본문이 없는 GET 은 지금처럼 backend 로 간다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await relayToBackend(new Request("http://front.test/api/quiz/review"), "/api/quiz/review");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe("");
    expect(response.status).toBe(200);
  });
});

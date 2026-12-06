import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendResponse, fakeBackend, unreachableBackend, type BackendCall,
} from "@/shared/api/fakeBackend.testing";

/*
 * 조각 3 · T5a — 채점 의견의 중계 `POST /api/quiz/opinions`(명세 2026-12-06 learning-path "조각 3 의 계약 — T5a front" · "설계 선검증의 반영" 8).
 * 채팅 중계(`/api/chat`)와 같은 관례의 스트림 중계다 — `relayToBackend` 처럼 본문을 다 모은 뒤 돌려주지 않는다.
 *
 * 이 파일이 고정하는 계약:
 * - POST 만 내보낸다.
 * - backend `${BACKEND_URL}/api/quiz/opinions` 로 본문을 글자 그대로, `cookie` · `Accept` · `Content-Type` · `X-Request-Id`(꼴이 맞으면 그대로) ·
 *   `X-Caller-Service: front` 를 싣는다. 브라우저만의 머리글(x-forwarded-* · authorization · origin …)은 넘기지 않는다.
 * - `X-Visitor-Address` 는 채팅 중계와 같은 규칙으로 뽑은 주소 하나(브라우저가 보낸 같은 이름의 값은 버린다 · 뽑지 못하면 없다).
 * - backend 의 SSE 를 오는 대로 흘린다(끝을 기다리지 않는다) · 스트림을 열기 전의 거절(JSON 봉투)은 상태 · 몸 그대로.
 * - backend 에 닿지 못하면 503 `backend_unreachable` 봉투.
 * - 모든 응답에 `Cache-Control` 의 `no-store`.
 */

vi.mock("@/shared/lib/logger", () => ({
  log: () => Promise.resolve(),
  formatLine: (requestId: string, message: string) => `${requestId}:front:${message}`,
}));

const EDGE = "198.51.100.10";
const VISITOR_ADDRESS = "203.0.113.7";
const FORGED = "6.6.6.6";
const BROWSER_CLAIMED = "192.0.2.222";
const ATTEMPT_ID = "0b6f2a4e-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
const OPINION_BODY = JSON.stringify({ attempt_id: ATTEMPT_ID });
const OPINION_STREAM =
  "event:start\ndata:{}\n\nevent:token\ndata:{\"text\":\"맞은 점\\n[권하는 채점: 부분]\"}\n\nevent:done\ndata:{}\n\n";

type RouteModule = Record<string, unknown> & { POST: (request: NextRequest) => Promise<Response> };

async function loadRoute(env: Record<string, string | undefined> = {}): Promise<RouteModule> {
  vi.resetModules();
  const values: Record<string, string | undefined> = {
    BACKEND_URL: TEST_BACKEND_URL, VISITS_REDIS_URL: "redis://visits-redis.test:6379", VISITS_TRUSTED_PROXIES: EDGE, ...env,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  return (await import("./route")) as RouteModule;
}

function opinionRequest(headers: Record<string, string> = {}, body = OPINION_BODY): NextRequest {
  return new NextRequest("http://front.test/api/quiz/opinions", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream", cookie: "study_visitor=abc", ...headers },
    body,
  });
}

const streamResponse = (text = OPINION_STREAM) => new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });

/** 한 번 중계하고 backend 가 받은 요청과 front 의 응답 */
async function relayOnce(headers: Record<string, string> = {}, reply: () => Response = () => streamResponse(), env: Record<string, string | undefined> = {}) {
  const { POST } = await loadRoute(env);
  const { calls } = fakeBackend(() => reply());
  const response = await POST(opinionRequest(headers));
  expect(calls, "backend 를 한 번 불러야 한다").toHaveLength(1);
  return { call: calls[0] as BackendCall, response };
}

beforeEach(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

// =====================================================================================
describe("의견의 중계 — POST 만", () => {
  it("route 는 POST 만 내보낸다(GET · PUT · DELETE 가 없다)", async () => {
    const route = await loadRoute();
    expect(typeof route.POST).toBe("function");
    for (const method of ["GET", "PUT", "PATCH", "DELETE"]) expect(route[method], method).toBeUndefined();
  });
});

// =====================================================================================
describe("의견의 중계 — backend 로 보내는 것", () => {
  it("backend 의 /api/quiz/opinions 로 본문을 글자 그대로 · cookie · Accept · Content-Type 을 싣는다", async () => {
    const { call } = await relayOnce();
    expect(call.url.href).toBe(`${TEST_BACKEND_URL}/api/quiz/opinions`);
    expect(call.method).toBe("POST");
    expect(call.body).toBe(OPINION_BODY);
    expect(call.headers.get("cookie")).toBe("study_visitor=abc");
    expect(call.headers.get("accept")).toBe("text/event-stream");
    expect(call.headers.get("content-type")).toContain("application/json");
  });

  it("추적의 ID — 꼴이 맞으면 그대로 잇고, 틀리면 새 값 · 호출자 머리글은 front", async () => {
    const kept = await relayOnce({ "x-request-id": "edge-issued_id-1" });
    expect(kept.call.headers.get("x-request-id")).toBe("edge-issued_id-1");
    expect(kept.call.headers.get("x-caller-service")).toBe("front");
    const replaced = await relayOnce({ "x-request-id": "bad:id with spaces" });
    expect(replaced.call.headers.get("x-request-id")).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(replaced.call.headers.get("x-request-id")).not.toBe("bad:id with spaces");
  });

  it("방문자 주소는 채팅 중계와 같은 규칙 — 믿는 프록시를 건너뛴 첫 칸 하나를 X-Visitor-Address 로", async () => {
    const { call } = await relayOnce({ "x-forwarded-for": `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}` });
    expect(call.headers.get("x-visitor-address")).toBe(VISITOR_ADDRESS);
  });

  it("브라우저가 보낸 X-Visitor-Address 는 버린다 — 뽑은 주소로 바뀐다", async () => {
    const { call } = await relayOnce({ "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}`, "x-visitor-address": BROWSER_CLAIMED });
    expect(call.headers.get("x-visitor-address")).toBe(VISITOR_ADDRESS);
    expect([...call.headers.values()].join("\n")).not.toContain(BROWSER_CLAIMED);
  });

  it.each([
    ["X-Forwarded-For 없음", {}, EDGE],
    ["엣지 자신뿐", { "x-forwarded-for": EDGE }, EDGE],
    ["고른 칸이 주소 꼴이 아님", { "x-forwarded-for": `unknown, ${EDGE}` }, EDGE],
    ["믿는 프록시 설정이 없음", { "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` }, undefined],
  ] as const)("주소를 뽑지 못하면(%s) 머리글 없이 — 브라우저의 값도 싣지 않고 중계는 그대로", async (_label, headers, trusted) => {
    const { call, response } = await relayOnce({ ...headers, "x-visitor-address": BROWSER_CLAIMED }, undefined, { VISITS_TRUSTED_PROXIES: trusted });
    expect(call.headers.has("x-visitor-address")).toBe(false);
    expect([...call.headers.values()].join("\n")).not.toContain(BROWSER_CLAIMED);
    expect(response.status).toBe(200);
  });

  it("브라우저만의 머리글(x-forwarded-* · authorization · origin · referer …)은 넘기지 않는다", async () => {
    const { call } = await relayOnce({ ...BROWSER_ONLY_HEADERS, "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` });
    const allowed = [...FORWARDED_HEADER_NAMES, "accept", "x-visitor-address"];
    expect([...call.headers.keys()].filter((name) => !allowed.includes(name))).toEqual([]);
  });
});

// =====================================================================================
describe("의견의 중계 — 돌려주는 것", () => {
  it("backend 의 SSE 를 상태 · content-type 과 함께 글자 그대로 흘리고 no-store 를 단다", async () => {
    const { response } = await relayOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe(OPINION_STREAM);
  });

  it("스트림을 오는 대로 흘린다 — backend 가 아직 끝내지 않아도 먼저 온 사건이 브라우저에 닿는다", async () => {
    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const openBody = new ReadableStream<Uint8Array>({ start(streamController) { controller = streamController; } });
    const { POST } = await loadRoute();
    fakeBackend(() => new Response(openBody, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const responsePromise = POST(opinionRequest());
    controller.enqueue(encoder.encode("event:start\ndata:{}\n\n"));
    const timedOut = new Promise<"timed_out">((resolve) => setTimeout(() => resolve("timed_out"), 1_000));
    const response = await Promise.race([responsePromise, timedOut]);
    expect(response, "backend 가 끝나기 전에 응답이 시작되지 않았다").not.toBe("timed_out");
    const reader = (response as Response).body!.getReader();
    const first = await Promise.race([reader.read(), timedOut]);
    expect(first, "먼저 온 사건이 흐르지 않았다").not.toBe("timed_out");
    expect(new TextDecoder().decode((first as ReadableStreamReadResult<Uint8Array>).value)).toContain("event:start");
    controller.close();
    await reader.cancel().catch(() => undefined);
  });

  it.each([
    [404, "not_found"], [409, "in_progress"], [409, "question_changed"], [422, "invalid_request"], [429, "daily_limit"], [503, "busy"],
  ] as const)("스트림을 열기 전의 거절 %i %s 는 상태 · JSON 봉투 그대로 · no-store", async (status, code) => {
    const envelope = { success: false, error: { code } };
    const { response } = await relayOnce({}, () => backendResponse(status, envelope));
    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual(envelope);
  });

  it("backend 에 닿지 못하면 503 backend_unreachable 봉투 · no-store", async () => {
    const { POST } = await loadRoute();
    const { fetchMock } = unreachableBackend();
    const response = await POST(opinionRequest());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

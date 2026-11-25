import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_ONLY_HEADERS, CHAT_COOKIE_EXPIRED, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED,
  VISITOR_COOKIE_ISSUED, backendResponse, fakeBackend, unreachableBackend,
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

  it("요청의 cookie 를 그대로 넘기고 front 가 새로 낸 요청 식별자를 싣는다", async () => {
    const { relayToBackend } = await loadRelay();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const cookie = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
    await relayToBackend(new Request("http://front.test/api/quiz/review", {
      headers: { cookie, "x-request-id": "browser-chosen-id" },
    }), "/api/quiz/review");
    expect(calls[0].headers.get("cookie")).toBe(cookie);
    expect(calls[0].headers.get("x-request-id")).toMatch(/^req-[0-9a-f]{12}$/);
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
    expect(calls[0].headers.get("x-request-id")).not.toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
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

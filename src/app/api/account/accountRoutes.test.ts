import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CHAT_COOKIE_ISSUED, TEST_BACKEND_URL, VISITOR_COOKIE_ISSUED, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/* 로그인의 중계 넷 — 목적지(이 사이트의 경로 · GitHub 의 authorize 만) · 쿠키 · 기한 · 로그에 남지 않는 것 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({ log: (...values: unknown[]) => { logCalls.push(values); return Promise.resolve(); } }));

const EDGE = "198.51.100.10";
const VISITOR_ADDRESS = "203.0.113.7";
const LOGIN_COOKIE_EXPIRED = "__Host-study_login=; Path=/; Secure; HttpOnly; Max-Age=0; SameSite=Lax";
const AUTHORIZE_URL = "https://github.com/login/oauth/authorize?client_id=id&state=state-value";
const RESULT_PAGE = "/account/login-result?reason=";

async function load<T>(importModule: () => Promise<T>): Promise<T> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  vi.stubEnv("VISITS_TRUSTED_PROXIES", EDGE);
  return importModule();
}
const callback = async (query = "?code=code-value&state=state-value", headers: Record<string, string> = {}) =>
  (await load(() => import("./github/callback/route"))).GET(new NextRequest(`http://front.test/api/account/github/callback${query}`, { headers }));
const login = async (query = "", headers: Record<string, string> = {}) =>
  (await load(() => import("./login/route"))).GET(new NextRequest(`http://front.test/api/account/login${query}`, { headers }));
const finished = (result: unknown, returnTo: unknown = null, setCookies: string[] = []) =>
  backendResponse(200, { success: true, data: { result, return_to: returnTo } }, setCookies);

beforeEach(() => { logCalls.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("로그인의 시작", () => {
  it("GitHub 의 authorize 주소로 303 · 로그인 쿠키를 옮긴다 · 돌아갈 경로는 backend 로", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { authorize_url: AUTHORIZE_URL } }, [CHAT_COOKIE_ISSUED]));
    const response = await login("?return_to=%2Flearn%3Fx%3D1");
    expect(calls[0].url.pathname).toBe("/api/account/login/start");
    expect(calls[0].url.searchParams.get("return_to")).toBe("/learn?x=1");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(AUTHORIZE_URL);
    expect(response.headers.getSetCookie()).toEqual([CHAT_COOKIE_ISSUED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    ["다른 사이트", "https://evil.example/login/oauth/authorize?x"],
    ["앞이 같은 다른 사이트", "https://github.com.evil.example/login/oauth/authorize?x"],
    ["GitHub 의 다른 쪽", "https://github.com/login?return_to=x"],
    ["없음", undefined],
  ])("주소가 GitHub 의 authorize 가 아니면 보내지 않는다: %s", async (_label, authorizeUrl) => {
    fakeBackend(() => backendResponse(200, { success: true, data: { authorize_url: authorizeUrl } }, [CHAT_COOKIE_ISSUED]));
    const response = await login();
    expect(response.headers.get("location")).toBe(`${RESULT_PAGE}login_unavailable`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    ["cross-site", 0, `${RESULT_PAGE}invalid_request`],
    ["same-origin", 1, AUTHORIZE_URL], ["same-site", 1, AUTHORIZE_URL], ["none", 1, AUTHORIZE_URL], [null, 1, AUTHORIZE_URL],
  ])("Sec-Fetch-Site %s — backend 호출 %i · %s", async (site, backendCalls, location) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { authorize_url: AUTHORIZE_URL } }, [CHAT_COOKIE_ISSUED]));
    const response = await login("", site === null ? {} : { "sec-fetch-site": site });
    expect(calls).toHaveLength(backendCalls);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(location);
    expect(response.headers.getSetCookie()).toHaveLength(backendCalls);
  });

  it("기능이 꺼졌거나(404) 닿지 못하면 결과 쪽으로", async () => {
    fakeBackend(() => backendResponse(404, { success: false, error: { code: "login_unavailable" } }));
    expect((await login()).headers.get("location")).toBe(`${RESULT_PAGE}login_unavailable`);
    fakeBackend(() => { throw new TypeError("fetch failed"); });
    expect((await login()).headers.get("location")).toBe(`${RESULT_PAGE}login_unavailable`);
  });
});

describe("GitHub 에서 돌아온 뒤", () => {
  it("성공이면 돌아갈 경로로 303 · Set-Cookie 둘을 그대로 · 담아 두지 않고 리퍼러를 남기지 않는다", async () => {
    const { calls } = fakeBackend(() => finished("ok", "/learn?x=1", [VISITOR_COOKIE_ISSUED, LOGIN_COOKIE_EXPIRED]));
    const response = await callback("?code=code-value&state=state-value&return_to=%2F%2Fevil.example", { cookie: "study_visitor=abc" });
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ code: "code-value", state: "state-value" });
    expect(calls[0].headers.get("cookie")).toBe("study_visitor=abc");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/learn?x=1");
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED, LOGIN_COOKIE_EXPIRED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it.each([
    ["바깥 주소는 첫 화면으로", "//evil.example", "/"],
    ["절대 주소는 첫 화면으로", "https://evil.example/", "/"],
    ["이미 인코딩된 경로는 그대로", "/wiki/cs/%EC%9A%B4?x=%2F", "/wiki/cs/%EC%9A%B4?x=%2F"],
    ["점 뒤의 빗금 둘은 줄이지 않고 그대로(줄이면 //evil.example)", "/.//evil.example", "/.//evil.example"],
    ["한글은 인코딩해서", "/wiki/운", "/wiki/%EC%9A%B4"],
  ])("돌아갈 경로를 다시 검사한다 — %s", async (_label, returnTo, location) => {
    fakeBackend(() => finished("ok", returnTo));
    expect((await callback()).headers.get("location")).toBe(location);
  });

  it.each([
    ["not_allowed", "not_allowed"], ["state_reused", "state_reused"],
    ["evil&x=1", "unknown"], [undefined, "unknown"],
  ])("실패의 낱말 %s → %s", async (result, reason) => {
    fakeBackend(() => finished(result, "/learn", [LOGIN_COOKIE_EXPIRED]));
    const response = await callback();
    expect(response.headers.get("location")).toBe(`${RESULT_PAGE}${reason}`);
    expect(response.headers.getSetCookie()).toEqual([LOGIN_COOKIE_EXPIRED]);
  });

  it("30초를 기다리고, 넘거나 답을 읽지 못하면 backend_unreachable — 로그에 code · state · 쿠키 · 주소가 없다", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const headers = { cookie: "study_visitor=cookie-value", "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` };
    for (const respond of [
      () => { throw new DOMException("code-value timed out", "TimeoutError"); },
      () => new Response("<html>502</html>", { status: 502 }),
      () => backendResponse(500, { success: false, error: { code: "internal" } }),
    ]) {
      fakeBackend(respond);
      const response = await callback(undefined, headers);
      expect(response.headers.get("location")).toBe(`${RESULT_PAGE}backend_unreachable`);
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    }
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(logCalls).toHaveLength(3);
    expect(JSON.stringify(logCalls)).not.toMatch(/code-value|state-value|cookie-value|203\.0\.113/);
  });

  it("방문자 주소는 엣지가 적은 값에서 뽑는다 — 브라우저가 보낸 머리글은 버린다", async () => {
    const { calls } = fakeBackend(() => finished("denied"));
    await callback(undefined, { "x-visitor-address": "192.0.2.1", "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` });
    await callback(undefined, { "x-visitor-address": "192.0.2.1" });
    expect(calls.map((call) => call.headers.get("x-visitor-address"))).toEqual([VISITOR_ADDRESS, null]);
  });
});

describe("로그아웃 · 로그인 상태", () => {
  it.each([["cross-site"], ["same-site"]])("다른 사이트의 화면(%s)이 보낸 로그아웃은 옮기지 않고 403", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { logged_out: true } }));
    const { POST } = await load(() => import("./logout/route"));
    const response = await POST(new NextRequest("http://front.test/api/account/logout", { method: "POST", body: "{}", headers: { "sec-fetch-site": site } }));
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("로그인 상태는 backend 의 답 그대로 · 담아 두지 않는다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { available: true, logged_in: false, login: null } }));
    const { GET } = await load(() => import("./me/route"));
    const response = await GET(new NextRequest("http://front.test/api/account/me"));
    expect(calls[0].url.pathname).toBe("/api/account/me");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).data).toEqual({ available: true, logged_in: false, login: null });
  });
});

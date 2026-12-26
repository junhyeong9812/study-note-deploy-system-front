import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED, VISITOR_COOKIE_ISSUED, backendRejection, backendResponse, fakeBackend, type BackendCall,
} from "@/shared/api/fakeBackend.testing";
import { ACCEPTED_RETURN_PATHS, HARMLESS_RETURN_PATHS, REJECTED_RETURN_PATHS, SITE_ORIGIN } from "@/shared/lib/returnPath.testing";

/* 로그인의 중계 넷 — 바깥으로 나가지 않는 Location · 옮기는 것과 옮기지 않는 것 · 비밀이 로그와 응답에 없음.
 * 무엇을 어느 테스트가 지키는지는 TESTING-account-login.md */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...values: unknown[]) => { logCalls.push(values); return Promise.resolve(); },
  formatLine: (id: string, message: string) => `${id}:front:${message}`,
}));

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize?client_id=id&state=s&code_challenge=c&code_challenge_method=S256&allow_signup=false";
const RESULT_PAGE = "/account/login-result?reason=";
const LOGIN_COOKIE_ISSUED = "__Host-study_login=ls1.1766500000000.state.verifier.L2xlYXJu.mark; Path=/; Secure; HttpOnly; Max-Age=600; Expires=Thu, 24 Dec 2026 03:10:00 GMT; SameSite=Lax";
const LOGIN_COOKIE_EXPIRED = "__Host-study_login=; Path=/; Secure; HttpOnly; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
const SESSION_COOKIE_ISSUED = "study_visitor=s1_Q2xhdWRlVGVzdFRva2VuVmFsdWVGb3JTdHVkeVZpc2l0b3I; Path=/; Max-Age=31536000; Expires=Fri, 24 Dec 2027 03:00:00 GMT; Secure; HttpOnly; SameSite=Lax";

// 로그 · 응답에서 찾을 값 — 서로 겹치지 않고 다른 글에 우연히 나오지 않는다
const CODE = "c0de5ecret1a2b3c";
const STATE = "5tate5ecretQwErTy";
const SESSION_TOKEN = "s1_5essi0n5ecretZxCv";
const LOGIN_COOKIE_VALUE = "ls1.17.l0gin5ecretAsDf";
const SECRETS = [CODE, STATE, SESSION_TOKEN, LOGIN_COOKIE_VALUE];
const COOKIE = `study_visitor=${SESSION_TOKEN}; __Host-study_login=${LOGIN_COOKIE_VALUE}`;

type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", (request: NextRequest) => Response | Promise<Response>>>;
const ROUTES = {
  login: { load: () => import("./login/route"), path: "/api/account/login" },
  callback: { load: () => import("./github/callback/route"), path: "/api/account/github/callback" },
  me: { load: () => import("./me/route"), path: "/api/account/me" },
  logout: { load: () => import("./logout/route"), path: "/api/account/logout" },
} satisfies Record<string, { load: () => Promise<RouteModule>; path: string }>;
type RouteName = keyof typeof ROUTES;

async function loadRoute(name: RouteName, backendUrl = TEST_BACKEND_URL): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", backendUrl);
  return ROUTES[name].load();
}

async function call(name: RouteName, { query = "", headers = {}, backendUrl }: { query?: string; headers?: Record<string, string>; backendUrl?: string } = {}) {
  const module = await loadRoute(name, backendUrl);
  const url = `http://front.test${ROUTES[name].path}${query}`;
  return name === "logout"
    ? module.POST!(new NextRequest(url, { method: "POST", body: "{}", headers: { "content-type": "application/json", ...headers } }))
    : module.GET!(new NextRequest(url, { headers }));
}

const CALLBACK_QUERY = `?code=${CODE}&state=${STATE}`;
const started = (authorizeUrl: unknown, setCookies: string[] = [LOGIN_COOKIE_ISSUED]) =>
  backendResponse(200, { success: true, data: { authorize_url: authorizeUrl } }, setCookies);
const finished = (result: unknown, returnTo: unknown = null, setCookies: string[] = [LOGIN_COOKIE_EXPIRED]) =>
  backendResponse(200, { success: true, data: { result, return_to: returnTo } }, setCookies);
const locationOf = (response: Response) => response.headers.get("location") ?? "";

const consoleCalls: unknown[][] = [];
beforeEach(() => {
  logCalls.length = 0;
  consoleCalls.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...values: unknown[]) => { consoleCalls.push(values); });
  }
});
const servers: Server[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

/** 진짜 HTTP 서버(루프백) — fetch 가 리다이렉트를 따르는지는 갈아 끼운 fetch 로는 보이지 않는다 */
async function listen(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Error 는 JSON 으로 바꾸면 비므로 글과 까닭까지 펼쳐 적는다 */
function written(value: unknown): string {
  if (value instanceof Error) return `${value.name} ${value.message} ${value.stack ?? ""} ${written(value.cause)}`;
  if (Array.isArray(value)) return value.map(written).join(" ");
  if (typeof value === "object" && value !== null) return Object.entries(value).map(([key, item]) => `${key}=${written(item)}`).join(" ");
  return String(value);
}

describe("돌아갈 경로가 라우트를 거친 끝 — Location 은 늘 이 사이트", () => {
  /** 검사하지 않는 backend — 시작에서 받은 return_to 를 콜백의 답에 그대로 돌려준다 */
  async function roundTrip(rawQueryValue: string): Promise<string> {
    let remembered: string | null = null;
    fakeBackend((backendCall) => {
      if (!backendCall.url.pathname.endsWith("/start")) return finished("ok", remembered);
      remembered = backendCall.url.searchParams.get("return_to");
      return started(AUTHORIZE_URL);
    });
    const start = await call("login", { query: `?return_to=${rawQueryValue}` });
    expect(locationOf(start)).toBe(AUTHORIZE_URL);
    const end = await call("callback", { query: CALLBACK_QUERY });
    expect(end.status).toBe(303);
    return locationOf(end);
  }
  // 짝이 없는 서로게이트는 주소에 실을 수 없다(encodeURIComponent 가 던진다) — 콜백의 답(JSON)으로만 온다
  const inUrl = ([, path]: [string, string]) => path.isWellFormed();

  it.each(REJECTED_RETURN_PATHS)("콜백 — 첫 화면으로: %s", async (_label, returnTo) => {
    fakeBackend(() => finished("ok", returnTo));
    expect(locationOf(await call("callback", { query: CALLBACK_QUERY }))).toBe("/");
  });

  it.each(ACCEPTED_RETURN_PATHS)("콜백 — 같은 곳으로: %s", async (_label, returnTo) => {
    fakeBackend(() => finished("ok", returnTo));
    const location = locationOf(await call("callback", { query: CALLBACK_QUERY }));
    expect(new URL(location, SITE_ORIGIN).href).toBe(new URL(returnTo, SITE_ORIGIN).href);
    expect(new URL(location, SITE_ORIGIN).origin).toBe(SITE_ORIGIN);
    expect(location.startsWith("//")).toBe(false);
  });

  it.each(HARMLESS_RETURN_PATHS)("콜백 — 이 사이트를 벗어나지 않는다: %s", async (_label, returnTo) => {
    fakeBackend(() => finished("ok", returnTo));
    const location = locationOf(await call("callback", { query: CALLBACK_QUERY }));
    expect(location).toMatch(/^\//);
    expect(new URL(location, SITE_ORIGIN).origin).toBe(SITE_ORIGIN);
  });

  it.each([["null", null], ["수", 7], ["참", true], ["배열", ["//evil.example"]], ["객체", { toString: "//evil.example" }]])(
    "콜백 — 글자열이 아닌 return_to(%s)는 첫 화면으로", async (_label, returnTo) => {
      fakeBackend(() => finished("ok", returnTo));
      expect(locationOf(await call("callback", { query: CALLBACK_QUERY }))).toBe("/");
    });

  it.each(REJECTED_RETURN_PATHS.filter(inUrl))("시작에서 콜백까지 — 첫 화면으로: %s", async (_label, returnTo) => {
    expect(await roundTrip(encodeURIComponent(returnTo))).toBe("/");
  });

  it.each(ACCEPTED_RETURN_PATHS.filter(inUrl))("시작에서 콜백까지 — 같은 곳으로: %s", async (_label, returnTo) => {
    expect(new URL(await roundTrip(encodeURIComponent(returnTo)), SITE_ORIGIN).href).toBe(new URL(returnTo, SITE_ORIGIN).href);
  });

  // 주소 창에 그대로 적은 꼴 — 질의를 한 번 푼 글자가 검사의 대상이다
  it.each([
    ["%0a 가 낀 빗금 둘", "/%0a/evil.example"],
    ["%09 가 낀 빗금 둘", "/%09/evil.example"],
    ["%00 이 낀 빗금 둘", "/%00/evil.example"],
    ["%2f 둘", "%2f%2fevil.example"],
    ["빗금 뒤 %5c", "/%5cevil.example"],
    ["틀린 UTF-8(짝이 없는 서로게이트의 바이트) 뒤의 주소", "%ED%A0%80//evil.example"],
  ])("시작에서 콜백까지 — 인코딩된 채 온 값도 첫 화면으로: %s", async (_label, rawQueryValue) => {
    expect(await roundTrip(rawQueryValue)).toBe("/");
  });
});

describe("로그인의 시작", () => {
  it("로그인 쿠키의 줄을 속성까지 그대로 옮긴다 · 브라우저의 쿠키를 backend 로 싣는다", async () => {
    const { calls } = fakeBackend(() => started(AUTHORIZE_URL));
    const response = await call("login", { headers: { cookie: COOKIE } });
    expect(response.headers.getSetCookie()).toEqual([LOGIN_COOKIE_ISSUED]);
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
  });

  it.each([
    ["사용자 자리에 github.com", "https://github.com@evil.example/login/oauth/authorize?x"],
    ["http", "http://github.com/login/oauth/authorize?x"],
    ["물음표 없음", "https://github.com/login/oauth/authorize"],
    ["앞이 같은 다른 경로", "https://github.com/login/oauth/authorize/../../../evil?x"],
    ["앞의 공백", " https://github.com/login/oauth/authorize?x"],
    ["이 사이트의 경로", "/login/oauth/authorize?x"],
    ["글자열이 아님", [AUTHORIZE_URL]],
    ["null", null],
  ])("authorize 주소의 꼴이 아니면 보내지 않고 쿠키도 옮기지 않는다: %s", async (_label, authorizeUrl) => {
    fakeBackend(() => started(authorizeUrl));
    const response = await call("login");
    expect(response.status).toBe(303);
    expect(locationOf(response)).toBe(`${RESULT_PAGE}login_unavailable`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("200 이 아닌 답의 authorize_url 은 쓰지 않는다", async () => {
    fakeBackend(() => backendResponse(503, { success: true, data: { authorize_url: AUTHORIZE_URL } }));
    expect(locationOf(await call("login"))).toBe(`${RESULT_PAGE}login_unavailable`);
  });

  it("backend 가 다른 곳으로 리다이렉트하면 브라우저를 그리로 보내지 않는다", async () => {
    const elsewhere = await listen((_request, response) => { response.end("{}"); });
    const backendUrl = await listen((_request, response) => { response.writeHead(302, { location: `${elsewhere}/phishing` }).end(); });
    const response = await call("login", { backendUrl, headers: { cookie: COOKIE } });
    expect(locationOf(response)).toBe(`${RESULT_PAGE}login_unavailable`);
  });

  it.each([
    ["깨진 JSON", () => new Response("{\"success\":true,", { status: 200 })],
    ["빈 몸", () => new Response("", { status: 200 })],
    ["봉투의 data 가 null", () => backendResponse(200, { success: true, data: null })],
    ["몸이 null", () => backendResponse(200, null)],
    ["500", () => backendRejection(500, "internal")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("답을 쓸 수 없으면 결과 쪽으로 · 담아 두지 않는다: %s", async (_label, respond) => {
    fakeBackend(respond);
    const response = await call("login");
    expect(response.status).toBe(303);
    expect(locationOf(response)).toBe(`${RESULT_PAGE}login_unavailable`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("거절한 cross-site 의 응답도 담아 두지 않는다", async () => {
    fakeBackend(() => started(AUTHORIZE_URL));
    expect((await call("login", { headers: { "sec-fetch-site": "cross-site" } })).headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("GitHub 에서 돌아온 뒤", () => {
  it("backend 로 가는 질의는 code · state · error 뿐이다", async () => {
    const { calls } = fakeBackend(() => finished("denied"));
    await call("callback", { query: `?error=access_denied&state=${STATE}&error_description=x&error_uri=https%3A%2F%2Fevil.example&account_id=1&github_id=2&result=ok&return_to=%2F%2Fevil.example` });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.pathname).toBe("/api/account/login/callback");
    expect([...calls[0].url.searchParams].sort()).toEqual([["error", "access_denied"], ["state", STATE]]);
  });

  it("세션 쿠키와 로그인 쿠키의 만료를 속성까지 그대로, 온 차례로 옮긴다", async () => {
    fakeBackend(() => finished("ok", "/learn", [SESSION_COOKIE_ISSUED, LOGIN_COOKIE_EXPIRED]));
    expect((await call("callback", { query: CALLBACK_QUERY })).headers.getSetCookie()).toEqual([SESSION_COOKIE_ISSUED, LOGIN_COOKIE_EXPIRED]);
  });

  it.each([
    "denied", "state_mismatch", "state_expired", "state_reused", "invalid_request", "code_rejected",
    "github_unavailable", "pending", "closed", "not_allowed", "storage_unavailable", "busy", "login_unavailable",
  ])("설계의 낱말 %s 는 그대로 결과 쪽으로 — return_to 로 가지 않는다", async (result) => {
    fakeBackend(() => finished(result, "/learn"));
    const response = await call("callback", { query: CALLBACK_QUERY });
    expect(response.status).toBe(303);
    expect(locationOf(response)).toBe(`${RESULT_PAGE}${result}`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it.each([["객체에 물려받은 이름", "constructor"], ["객체에 물려받은 이름 둘", "__proto__"], ["대문자", "OK"], ["뒤의 공백", "ok "], ["배열", ["ok"]], ["참", true], ["null", null], ["빈 글", ""]])(
    "모르는 낱말은 unknown: %s", async (_label, result) => {
      fakeBackend(() => finished(result, "/learn"));
      expect(locationOf(await call("callback", { query: CALLBACK_QUERY }))).toBe(`${RESULT_PAGE}unknown`);
    });

  it("기한이 차면 backend 로 보낸 요청이 끊기고 결과 쪽으로 — 쿠키를 놓지 않는다", async () => {
    const deadlines: { milliseconds: number; controller: AbortController }[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      const controller = new AbortController();
      deadlines.push({ milliseconds, controller });
      return controller.signal;
    });
    let reached!: () => void;
    const backendReached = new Promise<void>((resolve) => { reached = resolve; });
    fakeBackend((backendCall: BackendCall) => new Promise((_resolve, reject) => {
      backendCall.signal.addEventListener("abort", () => reject(backendCall.signal.reason));
      reached();
    }));
    const pending = call("callback", { query: CALLBACK_QUERY });
    await backendReached;
    const deadline = deadlines.find(({ milliseconds }) => milliseconds === 30_000);
    expect(deadline, `30초 기한이 없다 — ${deadlines.map(({ milliseconds }) => milliseconds)}`).toBeDefined();
    deadline!.controller.abort(new DOMException("timed out", "TimeoutError"));
    const response = await pending;
    expect(locationOf(response)).toBe(`${RESULT_PAGE}backend_unreachable`);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    ["깨진 JSON", () => new Response("{\"success\":true,", { status: 200 })],
    ["빈 몸", () => new Response("", { status: 200 })],
    ["503", () => backendRejection(503, "storage_unavailable")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("답을 읽지 못하면 backend_unreachable · 머리글은 같다: %s", async (_label, respond) => {
    fakeBackend(respond);
    const response = await call("callback", { query: CALLBACK_QUERY });
    expect(response.status).toBe(303);
    expect(locationOf(response)).toBe(`${RESULT_PAGE}backend_unreachable`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("backend 가 다른 곳으로 리다이렉트하면 브라우저를 그리로 보내지 않는다", async () => {
    const elsewhere = await listen((_request, response) => { response.end("<html></html>"); });
    const backendUrl = await listen((_request, response) => { response.writeHead(302, { location: `${elsewhere}/phishing` }).end(); });
    expect(locationOf(await call("callback", { backendUrl, query: CALLBACK_QUERY }))).toBe(`${RESULT_PAGE}backend_unreachable`);
  });
});

describe("로그인 상태(me)", () => {
  it.each([
    ["기능 꺼짐", 200, { success: true, data: { available: false, logged_in: false, login: null } }],
    ["로그인 뒤", 200, { success: true, data: { available: true, logged_in: true, login: "octocat" } }],
    ["옛 backend 의 404", 404, { timestamp: "2026-12-24T00:00:00Z", status: 404, error: "Not Found", path: "/api/account/me" }],
    ["옛 backend 의 500(없는 경로)", 500, { success: false, error: { code: "internal", detail: "NoResourceFoundException" } }],
    ["세션 조회의 장애", 503, { success: false, error: { code: "storage_unavailable" } }],
  ])("상태와 몸을 그대로 · 담아 두지 않는다: %s", async (_label, status, body) => {
    const { calls } = fakeBackend(() => backendResponse(status, body));
    const response = await call("me", { headers: { cookie: COOKIE } });
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("닿지 못하면 503 backend_unreachable", async () => {
    fakeBackend(() => { throw new TypeError("fetch failed"); });
    const response = await call("me");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("로그아웃", () => {
  it.each([["same-origin"], ["none"], [null]])("Sec-Fetch-Site %s — backend 로 옮기고 쿠키의 만료를 그대로 돌려준다", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { logged_out: true } }, [VISITOR_COOKIE_EXPIRED]));
    const response = await call("logout", { headers: { cookie: COOKIE, ...(site === null ? {} : { "sec-fetch-site": site }) } });
    expect(calls).toHaveLength(1);
    expect([calls[0].method, calls[0].url.pathname, calls[0].body]).toEqual(["POST", "/api/account/logout", "{}"]);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { logged_out: true } });
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([["cross-site"], ["same-site"]])("%s 의 거절은 cross_site_request 이고 쿠키를 건드리지 않는다", async (site) => {
    fakeBackend(() => backendResponse(200, { success: true, data: { logged_out: true } }, [VISITOR_COOKIE_EXPIRED]));
    const response = await call("logout", { headers: { "sec-fetch-site": site } });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("세션이 없던 브라우저(logged_out: false)의 쿠키는 지우지 않는다", async () => {
    fakeBackend(() => backendResponse(200, { success: true, data: { logged_out: false } }));
    const response = await call("logout");
    expect(await response.json()).toEqual({ success: true, data: { logged_out: false } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("JSON 이 아닌 Content-Type 은 바꾸지 않고 넘겨 backend 의 415 를 그대로 돌려준다", async () => {
    const { calls } = fakeBackend(() => backendRejection(415, "unsupported_media_type"));
    const response = await call("logout", { headers: { "content-type": "text/plain" } });
    expect(calls[0].headers.get("content-type")).toBe("text/plain");
    expect(response.status).toBe(415);
  });
});

describe("열린 메서드", () => {
  it.each([["login", "GET"], ["callback", "GET"], ["me", "GET"], ["logout", "POST"]] as const)("%s 는 %s 하나", async (name, method) => {
    const module = await loadRoute(name);
    expect((["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((candidate) => module[candidate] !== undefined)).toEqual([method]);
  });
});

describe("비밀이 새지 않는다 — 로그 · 콘솔 · 응답의 몸 · Location", () => {
  const everySecret = SECRETS.join(" ");
  // 콜백에는 오류의 글에 값이 든 때까지 본다. 나머지 셋은 공용 중계라 진짜 끊김(아래)과 몸에 값이 든 답으로 본다
  const thrown: [string, () => Response][] = [
    ["닿지 못함 — 오류의 글과 까닭에 값이 든다", () => { throw new TypeError(`fetch failed ${everySecret}`, { cause: new Error(`connect ${everySecret}`) }); }],
    ["시간 초과", () => { throw new DOMException(`timed out ${everySecret}`, "TimeoutError"); }],
  ];
  const answered: [string, () => Response][] = [
    ["500 의 몸에 값이 든다(HTML)", () => new Response(`<html>${everySecret}</html>`, { status: 500 })],
    ["502 의 빈 몸", () => new Response("", { status: 502 })],
    ["깨진 JSON 에 값이 든다", () => new Response(`{"success":true,"data":"${everySecret}`, { status: 200 })],
    ["결과의 낱말 자리에 값이 든다", () => finished(CODE, `/learn?state=${STATE}`)],
  ];

  function expectNoSecretWritten() {
    const text = written([logCalls, consoleCalls]);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
  }

  it.each([...thrown, ...answered])("콜백 — %s", async (_label, respond) => {
    fakeBackend(respond);
    const response = await call("callback", { query: CALLBACK_QUERY, headers: { cookie: COOKIE } });
    const sent = `${locationOf(response)} ${await response.text()}`;
    for (const secret of SECRETS) expect(sent).not.toContain(secret);
    expectNoSecretWritten();
  });

  it.each(answered)("시작 — %s", async (_label, respond) => {
    fakeBackend(respond);
    const response = await call("login", { headers: { cookie: COOKIE } });
    const sent = `${locationOf(response)} ${await response.text()}`;
    for (const secret of SECRETS) expect(sent).not.toContain(secret);
    expectNoSecretWritten();
  });

  // me · logout 은 공용 중계라 backend 의 몸을 그대로 돌려준다 — 우리가 적는 로그만 본다
  it.each(answered.flatMap(([label, respond]) => [["me", label, respond], ["logout", label, respond]] as const))(
    "%s 의 로그 — %s", async (name, _label, respond) => {
      fakeBackend(respond);
      await call(name, { headers: { cookie: COOKIE } });
      expectNoSecretWritten();
    });

  it.each(["login", "callback", "me", "logout"] as const)("%s — 진짜 연결이 거절되거나 도중에 끊겨도 로그에 없다", async (name) => {
    const cutting = await listen((request) => { request.socket.destroy(); });
    const closed = await listen(() => undefined);
    const closedServer = servers.pop()!;
    await new Promise((resolve) => closedServer.close(resolve));
    for (const backendUrl of [cutting, closed]) {
      const response = await call(name, { backendUrl, query: name === "callback" ? CALLBACK_QUERY : "", headers: { cookie: COOKIE } });
      const sent = `${locationOf(response)} ${await response.text()}`;
      for (const secret of SECRETS) expect(sent).not.toContain(secret);
    }
    expect(logCalls.length).toBeGreaterThanOrEqual(2);
    expectNoSecretWritten();
  });

  it("성공한 콜백의 Location 과 몸에도 없다", async () => {
    fakeBackend(() => finished("ok", "/learn", [`study_visitor=${SESSION_TOKEN}; Path=/; HttpOnly`, VISITOR_COOKIE_ISSUED]));
    const response = await call("callback", { query: CALLBACK_QUERY, headers: { cookie: COOKIE } });
    expect(locationOf(response)).toBe("/learn");
    const body = await response.text();
    for (const secret of SECRETS) expect(body).not.toContain(secret);
    expectNoSecretWritten();
  });
});

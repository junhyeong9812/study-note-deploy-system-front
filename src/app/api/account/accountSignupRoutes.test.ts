import { existsSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED, backendRejection, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/* 가입 신청과 탈퇴의 중계 — 새 결과 낱말 둘이 결과 쪽으로 가는 것 · 다른 사이트가 보낸 탈퇴를 막는 것 · 쿠키의 만료를 그대로 옮기는 것 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...values: unknown[]) => { logCalls.push(values); return Promise.resolve(); },
  formatLine: (id: string, message: string) => `${id}:front:${message}`,
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const WITHDRAW_ROUTE = join(HERE, "withdraw/route.ts");
const RESULT_PAGE = "/account/login-result?reason=";
const LOGIN_COOKIE_EXPIRED = "__Host-study_login=; Path=/; Secure; HttpOnly; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
const SESSION_TOKEN = "s1_5essi0n5ecretZxCv";
const COOKIE = `study_visitor=${SESSION_TOKEN}`;
const WITHDRAW_BODY = JSON.stringify({ confirm: "withdraw" });
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

const consoleCalls: unknown[][] = [];
const servers: Server[] = [];
beforeEach(() => {
  logCalls.length = 0;
  consoleCalls.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...values: unknown[]) => { consoleCalls.push(values); });
  }
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

async function callback(): Promise<Response> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  const { GET } = await import("./github/callback/route");
  return GET(new NextRequest("http://front.test/api/account/github/callback?code=code-value&state=state-value", { headers: { cookie: COOKIE } }));
}

/** 라우트가 아직 없을 때 묶음 전체가 아니라 사례마다 "라우트가 없다"로 실패하게 경로로 불러온다 */
async function withdrawModule(backendUrl = TEST_BACKEND_URL) {
  expect(existsSync(WITHDRAW_ROUTE), "탈퇴 라우트가 없다").toBe(true);
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", backendUrl);
  return import(/* @vite-ignore */ WITHDRAW_ROUTE);
}

async function withdraw({ headers = {}, body = WITHDRAW_BODY, backendUrl }: { headers?: Record<string, string>; body?: string; backendUrl?: string } = {}): Promise<Response> {
  const { POST } = await withdrawModule(backendUrl);
  return POST(new NextRequest("http://front.test/api/account/withdraw", {
    method: "POST", body, headers: { "content-type": "application/json", cookie: COOKIE, ...headers },
  }));
}

async function listen(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const withdrawn = () => backendResponse(200, { success: true, data: { withdrawn: true } }, [VISITOR_COOKIE_EXPIRED]);

describe("GitHub 에서 돌아온 뒤 — 가입 신청의 낱말", () => {
  it.each(["pending", "closed"])("%s 는 그대로 결과 쪽으로 · backend 가 준 쿠키만 옮긴다(방문자 쿠키를 놓지도 지우지도 않는다)", async (result) => {
    fakeBackend(() => backendResponse(200, { success: true, data: { result, return_to: "/learn" } }, [LOGIN_COOKIE_EXPIRED]));
    const response = await callback();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${RESULT_PAGE}${result}`);
    expect(response.headers.getSetCookie()).toEqual([LOGIN_COOKIE_EXPIRED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it.each([
    ["계정의 상태 approved", "approved"], ["계정의 상태 rejected", "rejected"], ["계정의 상태 suspended", "suspended"],
    ["대문자", "Pending"], ["뒤의 공백", "closed "], ["다른 인자를 덧댐", "pending&reason=ok"], ["배열", ["pending"]],
  ])("결과의 낱말이 아니면 unknown 이고 받은 글자를 주소에 싣지 않는다: %s", async (_label, result) => {
    fakeBackend(() => backendResponse(200, { success: true, data: { result, return_to: "/learn" } }));
    expect((await callback()).headers.get("location")).toBe(`${RESULT_PAGE}unknown`);
  });
});

describe("탈퇴의 중계", () => {
  it.each([["same-origin"], ["none"], [null]])("Sec-Fetch-Site %s — 몸과 쿠키를 그대로 backend 로 옮기고, 방문자 쿠키의 만료를 속성까지 그대로 돌려준다", async (site) => {
    const { calls } = fakeBackend(withdrawn);
    const response = await withdraw({ headers: site === null ? {} : { "sec-fetch-site": site } });
    expect(calls).toHaveLength(1);
    expect([calls[0].method, calls[0].url.href, calls[0].body]).toEqual(["POST", `${TEST_BACKEND_URL}/api/account/withdraw`, WITHDRAW_BODY]);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { withdrawn: true } });
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([["cross-site"], ["same-site"]])("다른 사이트의 화면(%s)이 보낸 것은 backend 에 닿지 않고 403 cross_site_request · 쿠키 그대로", async (site) => {
    const { calls } = fakeBackend(withdrawn);
    const response = await withdraw({ headers: { "sec-fetch-site": site } });
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    [400, "invalid_request"], [401, "login_required"], [404, "not_found"], [503, "storage_unavailable"],
  ])("backend 의 거절 %i %s 를 상태와 몸 그대로 돌려주고 쿠키를 건드리지 않는다", async (status, code) => {
    const { calls } = fakeBackend(() => backendRejection(status, code));
    const response = await withdraw();
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("확인의 몸을 대신 채우지 않는다 — 받은 몸 그대로 가서 backend 가 거절한다", async () => {
    const { calls } = fakeBackend(() => backendRejection(400, "invalid_request"));
    const response = await withdraw({ body: "{}" });
    expect(calls[0].body).toBe("{}");
    expect(response.status).toBe(400);
  });

  it("JSON 이 아닌 Content-Type 을 바꾸지 않고 넘겨 backend 의 415 를 그대로 돌려준다", async () => {
    const { calls } = fakeBackend(() => backendRejection(415, "unsupported_media_type"));
    const response = await withdraw({ headers: { "content-type": "text/plain" } });
    expect(calls[0].headers.get("content-type")).toBe("text/plain");
    expect(response.status).toBe(415);
  });

  it("연결이 도중에 끊기면 한 번만 보내고 503 backend_unreachable · 쿠키 그대로 · 쿠키의 값이 로그와 몸에 없다", async () => {
    let received = 0;
    const backendUrl = await listen((request) => { received += 1; request.socket.destroy(); });
    const response = await withdraw({ backendUrl });
    expect(received).toBe(1);
    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie()).toEqual([]);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(`${body} ${logCalls.flat().map(String).join(" ")} ${consoleCalls.flat().map(String).join(" ")}`).not.toContain(SESSION_TOKEN);
  });

  it("열린 메서드는 POST 하나", async () => {
    const module = await withdrawModule();
    expect(METHODS.filter((method) => module[method] !== undefined)).toEqual(["POST"]);
  });
});

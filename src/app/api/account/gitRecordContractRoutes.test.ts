import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/* 깃 저장의 중계 — 다섯 경로가 같은 이름의 backend 로 가고, 바꾸는 넷은 다른 사이트의 화면에서 오면 backend 에 닿지 않는다 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...values: unknown[]) => { logCalls.push(values); return Promise.resolve(); },
  formatLine: (id: string, message: string) => `${id}:front:${message}`,
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const PATH = "/api/account/git-record";
const SESSION_TOKEN = "s1_5essi0n5ecretZxCv";
const COOKIE = `study_visitor=${SESSION_TOKEN}`;
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
const POSTS: [string, string][] = [
  ["check", "{}"], ["link", '{"repository_id":4242,"public_confirmed":false}'], ["save", "{}"], ["unlink", '{"confirm":"unlink"}'],
];

beforeEach(() => { logCalls.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function routeModule(action: string) {
  const file = join(HERE, "git-record", action, "route.ts");
  expect(existsSync(file), `라우트가 없다: git-record/${action}`).toBe(true);
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import(/* @vite-ignore */ file);
}

async function read(): Promise<Response> {
  const { GET } = await routeModule("");
  return GET(new NextRequest(`http://front.test${PATH}`, { headers: { cookie: COOKIE } }));
}
async function post(action: string, body: string, headers: Record<string, string> = {}): Promise<Response> {
  const { POST } = await routeModule(action);
  return POST(new NextRequest(`http://front.test${PATH}/${action}`, {
    method: "POST", body, headers: { "content-type": "application/json", cookie: COOKIE, ...headers },
  }));
}

describe("상태의 중계", () => {
  it("쿠키를 실어 같은 경로로 한 번 묻고 답을 그대로 · 담아 두지 않게 돌려준다", async () => {
    const envelope = { success: true, data: { available: false, install_url: null, link: null } };
    const { calls } = fakeBackend(() => backendResponse(200, envelope));
    const response = await read();
    expect(calls.map((call) => [call.method, call.url.href, call.headers.get("cookie")])).toEqual([["GET", `${TEST_BACKEND_URL}${PATH}`, COOKIE]]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(envelope);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([[401, "login_required"], [503, "storage_unavailable"]])("거절 %i %s 를 그대로 돌려준다", async (status, code) => {
    fakeBackend(() => backendRejection(status, code));
    const response = await read();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("열린 메서드는 GET 하나", async () => {
    const module = await routeModule("");
    expect(METHODS.filter((method) => module[method] !== undefined)).toEqual(["GET"]);
  });
});

describe.each(POSTS)("%s 의 중계", (action, body) => {
  it.each([["same-origin"], ["none"], [null]])("Sec-Fetch-Site %s — 몸 · 쿠키 · Content-Type 을 그대로 옮기고 답을 그대로 돌려준다", async (site) => {
    const status = action === "save" ? 202 : 200;
    const envelope = { success: true, data: { marker: action } };
    const { calls } = fakeBackend(() => backendResponse(status, envelope));
    const response = await post(action, body, site === null ? {} : { "sec-fetch-site": site });
    expect(calls.map((call) => [call.method, call.url.href, call.body, call.headers.get("content-type"), call.headers.get("cookie")]))
      .toEqual([["POST", `${TEST_BACKEND_URL}${PATH}/${action}`, body, "application/json", COOKIE]]);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(envelope);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([["cross-site"], ["same-site"]])("다른 사이트의 화면(%s)이 보낸 것은 backend 에 닿지 않고 403 cross_site_request", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await post(action, body, { "sec-fetch-site": site });
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([
    [400, "invalid_request"], [401, "login_required"], [404, "git_record_unavailable"], [409, "link_changed"],
    [415, "unsupported_media_type"], [429, "too_many_requests"], [503, "github_unavailable"],
  ])("backend 의 거절 %i %s 를 한 번의 요청으로 그대로 돌려준다", async (status, code) => {
    const { calls } = fakeBackend(() => backendRejection(status, code));
    const response = await post(action, body);
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
  });

  it("틀린 몸과 Content-Type 을 고치지 않고 넘긴다 — 검사는 backend 의 일이다", async () => {
    const { calls } = fakeBackend(() => backendRejection(415, "unsupported_media_type"));
    await post(action, "not json", { "content-type": "text/plain" });
    expect([calls[0].body, calls[0].headers.get("content-type")]).toEqual(["not json", "text/plain"]);
  });

  it("backend 에 닿지 못하면 되풀이하지 않고 503 backend_unreachable · 쿠키의 값은 로그와 몸에 없다", async () => {
    const { calls } = fakeBackend(() => { throw new TypeError("fetch failed"); });
    const response = await post(action, body);
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(`${text} ${logCalls.flat().map(String).join(" ")}`).not.toContain(SESSION_TOKEN);
  });

  it("열린 메서드는 POST 하나", async () => {
    const module = await routeModule(action);
    expect(METHODS.filter((method) => module[method] !== undefined)).toEqual(["POST"]);
  });
});

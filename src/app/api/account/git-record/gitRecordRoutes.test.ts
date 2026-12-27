import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/* 깃 저장의 중계 다섯 — 같은 경로로 옮기고, 다른 사이트의 화면이 보낸 POST 는 backend 에 닿지 않는다 */

vi.mock("@/shared/lib/logger", () => ({ log: () => Promise.resolve() }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const POSTS: [string, string, number][] = [
  ["check", "{}", 55_000],
  ["link", '{"repository_id":7,"public_confirmed":false}', 55_000],
  ["save", '{"link_id":"11111111-1111-4111-8111-111111111111"}', 10_000],
  ["unlink", '{"confirm":"unlink"}', 10_000],
];
type Handler = (request: NextRequest) => Promise<Response>;

async function post(action: string, body: string, site: string | null = "same-origin") {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  const { POST } = await import(/* @vite-ignore */ `./${action}/route`) as { POST: Handler };
  return POST(new NextRequest(`http://front.test/api/account/git-record/${action}`, {
    method: "POST", body, headers: { "content-type": "application/json", cookie: "study_visitor=s1_token", ...(site === null ? {} : { "sec-fetch-site": site }) },
  }));
}

describe.each(POSTS)("POST %s", (action, body, timeoutMs) => {
  it.each([["cross-site"], ["same-site"]])("다른 사이트의 화면(%s)이 보낸 것은 옮기지 않고 403 cross_site_request", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await post(action, body, site);
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
  });

  it.each([["same-origin"], ["none"], [null]])("이 사이트의 화면(%s)이 보낸 것은 몸과 쿠키를 그대로 옮긴다", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(202, { success: true, data: { from: "backend" } }));
    const response = await post(action, body, site);
    expect(calls.map((call) => [call.method, call.url.href, call.body, call.headers.get("cookie"), call.headers.get("content-type")])).toEqual(
      [["POST", `${TEST_BACKEND_URL}/api/account/git-record/${action}`, body, "study_visitor=s1_token", "application/json"]]);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { from: "backend" } });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("GitHub 을 여러 번 부르는 확인과 연결은 길게 기다린다", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fakeBackend(() => backendRejection(409, "not_installed"));
    expect((await post(action, body)).status).toBe(409);
    expect(timeout.mock.calls).toEqual([[timeoutMs]]);
  });
});

describe("GET", () => {
  it("backend 의 답을 그대로 돌려준다", async () => {
    vi.resetModules();
    vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
    const { calls } = fakeBackend(() => backendRejection(401, "login_required"));
    const { GET } = await import("./route");
    const response = await GET(new NextRequest("http://front.test/api/account/git-record", { headers: { cookie: "study_visitor=s1_token" } }));
    expect(calls.map((call) => [call.method, call.url.pathname, call.headers.get("cookie")])).toEqual([["GET", "/api/account/git-record", "study_visitor=s1_token"]]);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

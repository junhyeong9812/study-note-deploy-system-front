import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { log } from "@/shared/lib/logger";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend,
} from "@/shared/api/fakeBackend.testing";

/* 의견 받기의 중계가 지킬 것 — 다른 사이트의 화면 · 번호의 꼴 · 기한 · 로그. 읽기(GET)의 공통 규칙은 `practiceRoutes.test.ts` 가 지킨다. */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn(() => Promise.resolve()) }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.mocked(log).mockClear(); });

const SUBMISSION_ID = "11111111-2222-4333-8444-555555555555";
const COOKIE = "study_owner=signed-owner-token";

async function loadRoute() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./route");
}
const contextOf = (id: string) => ({ params: Promise.resolve({ id }) });
const reviewRequest = (method: "GET" | "POST", headers: Record<string, string> = {}) =>
  new NextRequest(`http://front.test/api/practice/submissions/${SUBMISSION_ID}/review`, { method, headers: { cookie: COOKIE, ...headers } });

describe("의견 받기의 중계", () => {
  it("몸 없이 backend 의 같은 길로 — 쿠키는 그대로, 브라우저의 다른 머리글은 가지 않는다", async () => {
    const { POST } = await loadRoute();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { saved: true } }));
    const response = await POST(reviewRequest("POST", { ...BROWSER_ONLY_HEADERS, "sec-fetch-site": "same-origin" }), contextOf(SUBMISSION_ID));
    expect(calls.map((call) => [call.method, call.url.href, call.body])).toEqual([["POST", `${TEST_BACKEND_URL}/api/practice/submissions/${SUBMISSION_ID}/review`, ""]]);
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(await response.json()).toEqual({ success: true, data: { saved: true } });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each(["cross-site", "same-site"])("%s 화면이 보낸 POST 는 쿠키가 있어도 옮기지 않고 403", async (site) => {
    const { POST } = await loadRoute();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await POST(reviewRequest("POST", { "sec-fetch-site": site }), contextOf(SUBMISSION_ID));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
  });

  it.each(["GET", "POST"] as const)("%s — 꼴이 틀린 번호는 backend 를 부르지 않고 422", async (method) => {
    const route = await loadRoute();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    for (const id of ["..", "../../api/owner", "a/b", "x".repeat(65), "번호"]) {
      const response = await route[method](reviewRequest(method), contextOf(id));
      expect(response.status, id).toBe(422);
      expect(await response.json()).toEqual({ success: false, error: { code: "invalid_submission_id" } });
    }
    expect(calls).toHaveLength(0);
  });

  it("받기의 기한은 70초이고 조회는 공통 중계의 10초다", async () => {
    const { GET, POST } = await loadRoute();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await POST(reviewRequest("POST"), contextOf(SUBMISSION_ID));
    await GET(reviewRequest("GET"), contextOf(SUBMISSION_ID));
    expect(timeoutSpy.mock.calls).toEqual([[70_000], [10_000]]);
  });

  it.each([[409, "not_reviewable"], [422, "too_large_for_review"], [429, "claude_busy"], [502, "review_malformed"], [504, "claude_timeout"]])(
    "backend 의 거절 %d %s 는 상태와 낱말이 그대로 화면에 닿는다", async (status, code) => {
      const { POST } = await loadRoute();
      fakeBackend(() => backendRejection(status, code));
      const response = await POST(reviewRequest("POST"), contextOf(SUBMISSION_ID));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ success: false, error: { code } });
    });

  it("의견의 글은 로그에 남지 않는다", async () => {
    const { POST } = await loadRoute();
    const { log: loggedBy } = await import("@/shared/lib/logger");
    fakeBackend(() => backendResponse(200, { success: true, data: { review: { summary: "의견의 표지" }, saved: true } }));
    await POST(reviewRequest("POST"), contextOf(SUBMISSION_ID));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await POST(reviewRequest("POST"), contextOf(SUBMISSION_ID));
    const logged = JSON.stringify(vi.mocked(loggedBy).mock.calls);
    expect(logged).toContain("backend unreachable");
    expect(logged).not.toContain("의견의 표지");
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED, backendRejection, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/* 탈퇴의 중계 — 다른 사이트의 화면이 보낸 것은 backend 에 닿지 않고, backend 의 답과 쿠키는 그대로 돌아온다 */

vi.mock("@/shared/lib/logger", () => ({ log: () => Promise.resolve() }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const CONFIRMED = JSON.stringify({ confirm: "withdraw" });
async function withdraw(site: string | null = "same-origin") {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  const { POST } = await import("./route");
  return POST(new NextRequest("http://front.test/api/account/withdraw", {
    method: "POST", body: CONFIRMED,
    headers: { "content-type": "application/json", cookie: "study_visitor=s1_token", ...(site === null ? {} : { "sec-fetch-site": site }) },
  }));
}

describe("탈퇴의 중계", () => {
  it.each([["cross-site"], ["same-site"]])("다른 사이트의 화면(%s)이 보낸 것은 옮기지 않고 403 cross_site_request", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { withdrawn: true } }, [VISITOR_COOKIE_EXPIRED]));
    const response = await withdraw(site);
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([["same-origin"], ["none"], [null]])("이 사이트의 화면(%s)이 보낸 것은 몸 · 쿠키를 그대로 옮기고 쿠키의 만료를 돌려준다", async (site) => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { withdrawn: true } }, [VISITOR_COOKIE_EXPIRED]));
    const response = await withdraw(site);
    expect([calls[0].method, calls[0].url.pathname, calls[0].body]).toEqual(["POST", "/api/account/withdraw", CONFIRMED]);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("cookie")).toBe("study_visitor=s1_token");
    expect(await response.json()).toEqual({ success: true, data: { withdrawn: true } });
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([[400, "invalid_request"], [401, "login_required"], [404, "not_found"], [503, "storage_unavailable"]])(
    "backend 의 거절 %i %s 는 그대로", async (status, code) => {
      fakeBackend(() => backendRejection(status, code));
      const response = await withdraw();
      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
      expect(response.headers.getSetCookie()).toEqual([]);
    });
});

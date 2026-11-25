import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED, backendResponse, fakeBackend,
} from "@/shared/api/fakeBackend.testing";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

async function loadMyRecordsRoute(): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./route");
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const DELETED = { success: true, data: { quiz_records: "deleted", deleted_attempts: 4, chat_history: "none" } };

/** 브라우저가 보낸 것 같은 요청 — `fetchSite` 는 브라우저가 붙이는 Sec-Fetch-Site(없으면 브라우저가 아닌 도구) */
function myRecordsRequest(method: "GET" | "DELETE", fetchSite?: string): NextRequest {
  const headers: Record<string, string> = { cookie: VISITOR_AND_CHAT_COOKIE };
  if (fetchSite !== undefined) headers["sec-fetch-site"] = fetchSite;
  return new NextRequest("http://front.test/api/quiz/my-records", { method, headers });
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("내 기록 지우기 경로 — 출처 검사", () => {
  it.each(["cross-site", "same-site"])(
    "Sec-Fetch-Site 가 %s 인 DELETE 는 backend 에 보내지 않고 403 cross_site_request 로 거절한다(쿠키도 건드리지 않는다)",
    async (fetchSite) => {
      const { DELETE } = await loadMyRecordsRoute();
      const { calls } = fakeBackend(() => backendResponse(200, DELETED, [VISITOR_COOKIE_EXPIRED]));
      const response = await DELETE!(myRecordsRequest("DELETE", fetchSite));
      expect(calls).toHaveLength(0);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ success: false, error: { code: "cross_site_request" } });
      expect(response.headers.getSetCookie()).toEqual([]);
    },
  );

  it.each([
    ["same-origin", "same-origin"],
    ["없음(브라우저가 아닌 도구)", undefined],
  ])("Sec-Fetch-Site 가 %s 인 DELETE 는 backend 의 DELETE 로 옮기고 그 응답과 만료 쿠키를 돌려준다", async (_label, fetchSite) => {
    const { DELETE } = await loadMyRecordsRoute();
    const { calls } = fakeBackend(() => backendResponse(200, DELETED, [VISITOR_COOKIE_EXPIRED]));
    const response = await DELETE!(myRecordsRequest("DELETE", fetchSite));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("DELETE");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/quiz/my-records`);
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(DELETED);
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED]);
  });
});

describe("내 기록 지우기 경로 — 메서드", () => {
  it("GET 은 지우지 않는다 — backend 에도 GET(지워질 수)으로만 간다", async () => {
    const { GET } = await loadMyRecordsRoute();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { quiz_attempts: 4, chat_history: false } }));
    const response = await GET!(myRecordsRequest("GET", "same-origin"));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { quiz_attempts: 4, chat_history: false } });
  });

  it("POST · PUT · PATCH 로는 지울 수 없다 — 그 메서드를 열지 않는다", async () => {
    const routeModule = await loadMyRecordsRoute();
    expect(routeModule.POST).toBeUndefined();
    expect(routeModule.PUT).toBeUndefined();
    expect(routeModule.PATCH).toBeUndefined();
  });
});

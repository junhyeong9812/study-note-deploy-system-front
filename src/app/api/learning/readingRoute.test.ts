import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, VISITOR_COOKIE_ISSUED, backendRejection, backendResponse,
  fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";

/*
 * ⑩ S4 조각 2(T4) — 읽음 표시의 중계: front `POST /api/learning/reading` 은 backend 의 같은 경로로 넘긴다.
 * 퀴즈의 답 중계(`/api/quiz/answers` 의 POST)와 같은 관례 — 본문 · content-type 그대로 · cookie(방문자 = study_visitor) ·
 * 들어온 추적의 ID · 호출자 머리글만 · backend 의 Set-Cookie 를 그대로(첫 "읽음"에 방문자가 만들어진다) ·
 * 상태 코드와 봉투 그대로 · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`. 열린 메서드는 POST 하나.
 * 계약: 명세 끝의 "조각 2 의 계약"(T3 5항 · T4) · "조각 2 — 설계 선검증의 반영"(1 · 7 · 10항).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

async function loadReadingRoute(): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./reading/route");
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const READING_BODY = JSON.stringify({ topic: "history/java/java-8", read: true });
const SAVED_DATA = { topic: "history/java/java-8", read: true, marked_at: "2026-12-06T15:30:00+09:00" };
const NO_STORE = "private, no-store";

function browserRequest(body: string = READING_BODY): NextRequest {
  return new NextRequest("http://front.test/api/learning/reading", {
    method: "POST",
    headers: { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE, "content-type": "application/json" },
    body,
  });
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("읽음 표시의 중계 — front POST /api/learning/reading → backend POST /api/learning/reading", () => {
  it("메서드 · 경로 · 본문 · content-type · cookie 를 그대로 backend 로 보내고 다른 머리글은 넘기지 않는다", async () => {
    const { POST } = await loadReadingRoute();
    expect(POST, "reading 에 POST 가 없다").toBeTypeOf("function");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: SAVED_DATA }));

    const response = await POST!(browserRequest());

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/learning/reading`);
    expect(calls[0].body).toBe(READING_BODY);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: SAVED_DATA });
  });

  it("route 파일은 POST 하나만 연다", async () => {
    const routeModule = await loadReadingRoute();
    const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
    expect(opened).toEqual(["POST"]);
  });

  it("첫 '읽음'으로 방문자가 만들어진 응답의 방문자 쿠키(Set-Cookie)를 그대로 옮긴다", async () => {
    const { POST } = await loadReadingRoute();
    fakeBackend(() => backendResponse(200, { success: true, data: SAVED_DATA }, [VISITOR_COOKIE_ISSUED]));
    const response = await POST!(browserRequest());
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED]);
  });

  it("방문자가 없는 첫 read:false 의 답(marked_at null)도 봉투 그대로", async () => {
    const { POST } = await loadReadingRoute();
    const data = { topic: "history/java/java-8", read: false, marked_at: null };
    fakeBackend(() => backendResponse(200, { success: true, data }));
    const response = await POST!(browserRequest(JSON.stringify({ topic: "history/java/java-8", read: false })));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    [404, "not_found"], [409, "quiz_topic"], [422, "invalid_request"], [429, "daily_limit"], [429, "rate_limited"], [503, "content_unavailable"],
  ])("backend 의 거절 %i %s 를 상태 코드와 봉투 그대로 돌려준다", async (status, code) => {
    const { POST } = await loadReadingRoute();
    fakeBackend(() => backendRejection(status, code));
    const response = await POST!(browserRequest());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
  });

  it("backend 에 닿지 못하면 503 backend_unreachable", async () => {
    const { POST } = await loadReadingRoute();
    unreachableBackend();
    const response = await POST!(browserRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

describe("읽음 표시의 중계 — 모든 응답에 Cache-Control: private, no-store", () => {
  it("성공 응답 — backend 가 public 캐시를 허락해도", async () => {
    const { POST } = await loadReadingRoute();
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: SAVED_DATA });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    expect((await POST!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
  });

  it("backend 의 거절과 닿지 못한 503 에도", async () => {
    const { POST } = await loadReadingRoute();
    fakeBackend(() => backendRejection(409, "quiz_topic"));
    expect((await POST!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await POST!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
  });
});

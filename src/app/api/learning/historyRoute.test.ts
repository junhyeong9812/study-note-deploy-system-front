import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";

/*
 * ⑩ S4 조각 1b(T2c) — 공부 기록의 중계: front `GET /api/learning/history?days=` 는 backend 의 같은 경로로 넘긴다.
 * 기존 중계 둘(paths · path — learningRoutes.test.ts)과 같은 관례 — 질의 그대로 · cookie(study_visitor) · 들어온 추적의 ID ·
 * 호출자 머리글 · 상태 코드와 봉투 그대로 · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

async function loadHistoryRoute(): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./history/route");
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const HISTORY_PATH_AND_QUERY = "/api/learning/history?days=84";

/** 명세 "조각 1b 의 계약" T2b 의 `data` 꼴 */
const HISTORY_DATA = {
  progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
  current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
  days: [{
    date: "2026-12-06", answered: 6, correct: 4,
    topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 6, correct: 4 }],
    completed: [{ topic: "cs/os/09-semaphore", name: "09-semaphore" }],
  }],
};

function browserRequest(pathAndQuery = HISTORY_PATH_AND_QUERY): NextRequest {
  return new NextRequest(`http://front.test${pathAndQuery}`, {
    method: "GET", headers: { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE },
  });
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("공부 기록의 중계 — front /api/learning/history → backend /api/learning/history", () => {
  it("GET 은 경로 · 질의(days) · cookie 를 그대로 backend 로 보내고 다른 헤더는 넘기지 않는다", async () => {
    const { GET } = await loadHistoryRoute();
    expect(GET, "history 에 GET 이 없다").toBeTypeOf("function");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: HISTORY_DATA }));

    const response = await GET!(browserRequest());

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}${HISTORY_PATH_AND_QUERY}`);
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: HISTORY_DATA });
  });

  it("route 파일은 GET 하나만 연다", async () => {
    const routeModule = await loadHistoryRoute();
    const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
    expect(opened).toEqual(["GET"]);
  });

  it("days 가 범위 밖이면(422 invalid_request) 상태 코드와 봉투 그대로", async () => {
    const { GET } = await loadHistoryRoute();
    const { calls } = fakeBackend(() => backendRejection(422, "invalid_request"));
    const response = await GET!(browserRequest("/api/learning/history?days=85"));
    expect(calls[0].url.search).toBe("?days=85");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ success: false, error: { code: "invalid_request" } });
  });

  it("질의 문자열을 꾸며도 backend 의 주소 · 고정 경로 밖으로 나가지 못한다", async () => {
    const query = "?days=//evil.example/x&next=http://evil.example/";
    const { GET } = await loadHistoryRoute();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await GET!(new NextRequest(`http://front.test/api/learning/history${query}`));
    expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
    expect(calls[0].url.pathname).toBe("/api/learning/history");
    expect(calls[0].url.search).toBe(query);
  });

  it("backend 에 닿지 못하면 503 backend_unreachable", async () => {
    const { GET } = await loadHistoryRoute();
    unreachableBackend();
    const response = await GET!(browserRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

describe("공부 기록의 중계 — 모든 응답에 Cache-Control: private, no-store", () => {
  const NO_STORE = "private, no-store";

  it("성공 응답 — backend 가 public 캐시를 허락해도", async () => {
    const { GET } = await loadHistoryRoute();
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: HISTORY_DATA });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    expect((await GET!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
  });

  it("backend 거절과 닿지 못한 503 에도", async () => {
    const { GET } = await loadHistoryRoute();
    fakeBackend(() => backendRejection(422, "invalid_request"));
    expect((await GET!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await GET!(browserRequest())).headers.get("cache-control")).toBe(NO_STORE);
  });
});

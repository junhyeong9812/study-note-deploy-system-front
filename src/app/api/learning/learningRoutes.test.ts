import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";
import { learningPathsData, networkPathData } from "@/shared/api/fakeLearningBackend.testing";

/*
 * ⑩ S4 조각 1(T2) — 학습 경로의 중계 둘: front `GET /api/learning/paths` · `GET /api/learning/path?id=` 는 backend 의 같은 경로로 넘긴다.
 * 퀴즈 중계(`relayToBackend`)의 관례 그대로 — cookie 를 싣고(방문자 = study_visitor) · 들어온 추적의 ID · 호출자 머리글 ·
 * 상태 코드와 봉투 그대로 · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  paths: () => import("./paths/route"),
  path: () => import("./path/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";

interface LearningPath { route: string; pathAndQuery: string; data: unknown }

const LEARNING_PATHS: LearningPath[] = [
  { route: "paths", pathAndQuery: "/api/learning/paths", data: learningPathsData() },
  { route: "path", pathAndQuery: "/api/learning/path?id=cs/network", data: networkPathData() },
];
const LABELLED = LEARNING_PATHS.map((path) => [path.pathAndQuery, path] as const);

function browserRequest(path: LearningPath): NextRequest {
  return new NextRequest(`http://front.test${path.pathAndQuery}`, {
    method: "GET", headers: { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE },
  });
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("학습 경로의 중계 — front /api/learning/… → backend /api/learning/…", () => {
  it.each(LABELLED)("GET %s 는 경로 · 질의 · cookie 를 그대로 backend 로 보내고 다른 헤더는 넘기지 않는다", async (_label, path) => {
    const { GET } = await loadRoute(path.route);
    expect(GET, `${path.route} 에 GET 이 없다`).toBeTypeOf("function");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: path.data }));

    const response = await GET!(browserRequest(path));

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}${path.pathAndQuery}`);
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: path.data });
  });

  it("route 파일마다 GET 하나만 연다", async () => {
    for (const route of ["paths", "path"]) {
      const routeModule = await loadRoute(route);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect(opened, route).toEqual(["GET"]);
    }
  });

  it("경로 하나의 id 가 설정에 없으면(404 not_found) · 꼴이 틀리면(422 invalid_request) 상태 코드와 봉투 그대로", async () => {
    for (const [status, code] of [[404, "not_found"], [422, "invalid_request"]] as const) {
      const { GET } = await loadRoute("path");
      fakeBackend(() => backendRejection(status, code));
      const response = await GET!(new NextRequest("http://front.test/api/learning/path?id=cs/nowhere"));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ success: false, error: { code } });
    }
  });

  it("질의 문자열을 꾸며도 backend 의 주소 · 고정 경로 밖으로 나가지 못한다", async () => {
    const query = "?id=//evil.example/x&next=http://evil.example/";
    const { GET } = await loadRoute("path");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await GET!(new NextRequest(`http://front.test/api/learning/path${query}`));
    expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
    expect(calls[0].url.pathname).toBe("/api/learning/path");
    expect(calls[0].url.search).toBe(query);
  });

  it.each(LABELLED)("GET %s 에서 backend 에 닿지 못하면 503 backend_unreachable", async (_label, path) => {
    const { GET } = await loadRoute(path.route);
    unreachableBackend();
    const response = await GET!(browserRequest(path));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

describe("학습 경로의 중계 — 모든 응답에 Cache-Control: private, no-store", () => {
  const NO_STORE = "private, no-store";

  it.each(LABELLED)("GET %s 의 성공 응답 — backend 가 public 캐시를 허락해도", async (_label, path) => {
    const { GET } = await loadRoute(path.route);
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: path.data });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    const response = await GET!(browserRequest(path));
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it.each(LABELLED)("GET %s 의 backend 거절과 닿지 못한 503 에도", async (_label, path) => {
    const { GET } = await loadRoute(path.route);
    fakeBackend(() => backendRejection(422, "invalid_request"));
    expect((await GET!(browserRequest(path))).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await GET!(browserRequest(path))).headers.get("cache-control")).toBe(NO_STORE);
  });
});

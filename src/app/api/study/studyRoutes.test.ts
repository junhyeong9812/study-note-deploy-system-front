import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, VISITOR_COOKIE_ISSUED, backendRejection, backendResponse,
  fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";
import { STUDY_TOPIC, studyTopicAt, submittedStudyTopic } from "@/features/study/lib/studyFixtures.testing";

/*
 * 절 단위 학습 — 조각 3a(S3a)의 중계 셋: front `GET /api/study/topic` · `POST /api/study/predictions` · `POST /api/study/contrasts` 는
 * backend 의 같은 경로로 넘긴다. 기존 학습 중계(`relayToBackend` — `/api/learning/*` · `/api/quiz/answers`)의 관례 그대로:
 * 질의 · 본문 · content-type · cookie(방문자 = study_visitor) · 들어온 추적의 ID · 호출자 머리글만 · backend 의 Set-Cookie 를 하나씩(첫 예측이 방문자를 만든다) ·
 * 상태 코드와 봉투 그대로 · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable` · route 파일마다 메서드 하나.
 * 정본: 명세(study-note) "조각 3a 의 계약"과 "고침 1"(API 는 셋 · 응답 = 갱신된 topic 상태 · 캐시).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;
type Method = "GET" | "POST";

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  topic: () => import("./topic/route"),
  predictions: () => import("./predictions/route"),
  contrasts: () => import("./contrasts/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const NO_STORE = "private, no-store";

interface StudyRoute { route: string; method: Method; pathAndQuery: string; body?: string; data: unknown }

const PREDICTION_BODY = JSON.stringify({
  prediction_id: "0f8fad5b-d9cb-469f-a165-70867728950e", topic: STUDY_TOPIC, section_id: "b2b2b2b2", prediction: "권한을 나눠 둔다 — 열 글자 넘게",
});
const CONTRAST_BODY = JSON.stringify({
  contrast_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", topic: STUDY_TOPIC, section_id: "b2b2b2b2", verdict: "DIFFERENT", explanation: "권한만으로는 부족했다",
});

const STUDY_ROUTES: StudyRoute[] = [
  { route: "topic", method: "GET", pathAndQuery: `/api/study/topic?topic=${encodeURIComponent(STUDY_TOPIC)}`, data: studyTopicAt("start") },
  { route: "predictions", method: "POST", pathAndQuery: "/api/study/predictions", body: PREDICTION_BODY, data: submittedStudyTopic(studyTopicAt("predicted2")) },
  { route: "contrasts", method: "POST", pathAndQuery: "/api/study/contrasts", body: CONTRAST_BODY, data: submittedStudyTopic(studyTopicAt("contrasted2")) },
];
const LABELLED = STUDY_ROUTES.map((route) => [`${route.method} ${route.pathAndQuery.split("?")[0]}`, route] as const);
const POST_ROUTES = LABELLED.filter(([, route]) => route.method === "POST");

function browserRequest(route: StudyRoute, body: string | undefined = route.body): NextRequest {
  return new NextRequest(`http://front.test${route.pathAndQuery}`, {
    method: route.method,
    headers: {
      ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE,
      ...(route.method === "POST" ? { "content-type": "application/json" } : {}),
    },
    ...(route.method === "POST" ? { body } : {}),
  });
}

async function handlerOf(route: StudyRoute): Promise<RouteHandler> {
  const routeModule = await loadRoute(route.route);
  const handler = routeModule[route.method];
  expect(handler, `${route.route} 에 ${route.method} 가 없다`).toBeTypeOf("function");
  return handler!;
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("단계 학습의 중계 — front /api/study/… → backend /api/study/…", () => {
  it.each(LABELLED)("%s 는 메서드 · 경로 · 질의 · 본문 · content-type · cookie 를 그대로 backend 로 보내고 다른 머리글은 넘기지 않는다", async (_label, route) => {
    const handler = await handlerOf(route);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: route.data }));

    const response = await handler(browserRequest(route));

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe(route.method);
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}${route.pathAndQuery}`);
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    if (route.method === "POST") {
      expect(calls[0].body).toBe(route.body);
      expect(calls[0].headers.get("content-type")).toBe("application/json");
    }
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: route.data });
  });

  it("route 파일마다 메서드 하나만 연다 — topic 은 GET · predictions · contrasts 는 POST", async () => {
    for (const route of STUDY_ROUTES) {
      const routeModule = await loadRoute(route.route);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect(opened, route.route).toEqual([route.method]);
    }
  });

  it.each(POST_ROUTES)("%s — 첫 저장으로 방문자가 만들어진 응답의 방문자 쿠키(Set-Cookie)를 그대로 옮긴다", async (_label, route) => {
    const handler = await handlerOf(route);
    fakeBackend(() => backendResponse(200, { success: true, data: route.data }, [VISITOR_COOKIE_ISSUED]));
    const response = await handler(browserRequest(route));
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED]);
  });

  it.each(POST_ROUTES)("%s — 겹친 제출의 응답(지금 상태 + already: true)을 봉투 그대로", async (_label, route) => {
    const handler = await handlerOf(route);
    const data = { ...(route.data as object), already: true };
    fakeBackend(() => backendResponse(200, { success: true, data }));
    const response = await handler(browserRequest(route));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data });
  });

  const REJECTIONS: [number, string][] = [
    [404, "not_found"], [409, "not_current"], [409, "id_taken"], [422, "invalid_request"],
    [429, "daily_limit"], [429, "new_visitor_rate_limited"], [503, "storage_unavailable"], [503, "content_unavailable"],
  ];
  it.each(POST_ROUTES.flatMap(([label, route]) => REJECTIONS.map(([status, code]) => [label, status, code, route] as const)))(
    "%s — backend 의 거절 %i %s 를 상태 코드와 봉투 그대로 돌려준다",
    async (_label, status, code, route) => {
      const handler = await handlerOf(route);
      fakeBackend(() => backendRejection(status, code));
      const response = await handler(browserRequest(route));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ success: false, error: { code } });
    },
  );

  it("GET /api/study/topic — 꼴이 틀린 주제(422)를 상태 코드와 봉투 그대로", async () => {
    const route = STUDY_ROUTES[0];
    const handler = await handlerOf(route);
    fakeBackend(() => backendRejection(422, "invalid_request"));
    const response = await handler(new NextRequest("http://front.test/api/study/topic?topic=..%2Fsecret"));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ success: false, error: { code: "invalid_request" } });
  });

  it("GET /api/study/topic — 질의 문자열을 꾸며도 backend 의 주소 · 고정 경로 밖으로 나가지 못한다", async () => {
    const query = "?topic=//evil.example/x&next=http://evil.example/";
    const handler = await handlerOf(STUDY_ROUTES[0]);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await handler(new NextRequest(`http://front.test/api/study/topic${query}`));
    expect(calls, "backend 를 부르지 않았다").toHaveLength(1);
    expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
    expect(calls[0].url.pathname).toBe("/api/study/topic");
    expect(calls[0].url.search).toBe(query);
  });

  it.each(LABELLED)("%s 에서 backend 에 닿지 못하면 503 backend_unreachable", async (_label, route) => {
    const handler = await handlerOf(route);
    unreachableBackend();
    const response = await handler(browserRequest(route));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

describe("단계 학습의 중계 — 모든 응답에 Cache-Control: private, no-store", () => {
  it.each(LABELLED)("%s 의 성공 응답 — backend 가 public 캐시를 허락해도", async (_label, route) => {
    const handler = await handlerOf(route);
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: route.data });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    expect((await handler(browserRequest(route))).headers.get("cache-control")).toBe(NO_STORE);
  });

  it.each(LABELLED)("%s 의 backend 거절과 닿지 못한 503 에도", async (_label, route) => {
    const handler = await handlerOf(route);
    fakeBackend(() => backendRejection(409, "not_current"));
    expect((await handler(browserRequest(route))).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await handler(browserRequest(route))).headers.get("cache-control")).toBe(NO_STORE);
  });
});

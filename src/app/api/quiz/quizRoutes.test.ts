import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, CHAT_COOKIE_EXPIRED, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, VISITOR_COOKIE_EXPIRED,
  VISITOR_COOKIE_ISSUED, attemptNotFoundRejection, backendRejection, backendResponse, fakeBackend, unreachableBackend,
  visitorUnknownRejection,
} from "@/shared/api/fakeBackend.testing";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  questions: () => import("./questions/route"),
  answers: () => import("./answers/route"),
  grades: () => import("./grades/route"),
  review: () => import("./review/route"),
  "my-records": () => import("./my-records/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const ANSWER_BODY = JSON.stringify({
  attempt_id: "0f8fad5b-d9cb-469f-a165-70867728950e", topic: "cs/network/tcp-handshake", question_number: 3,
  answer: "SYN, SYN-ACK, ACK", content_sha: "a".repeat(40), question_hash: "b".repeat(64),
});
const GRADE_BODY = JSON.stringify({ attempt_id: "0f8fad5b-d9cb-469f-a165-70867728950e", grade: "CORRECT" });

interface QuizPath { route: string; method: "GET" | "POST" | "DELETE"; pathAndQuery: string; body?: string }

/** backend 의 퀴즈 경로 일곱(QuizController) — front 의 같은 경로로 연다 */
const QUIZ_PATHS: QuizPath[] = [
  { route: "questions", method: "GET", pathAndQuery: "/api/quiz/questions?topic=cs/network/tcp-handshake" },
  { route: "answers", method: "POST", pathAndQuery: "/api/quiz/answers", body: ANSWER_BODY },
  { route: "grades", method: "POST", pathAndQuery: "/api/quiz/grades", body: GRADE_BODY },
  { route: "answers", method: "GET", pathAndQuery: "/api/quiz/answers?topic=cs/network/tcp-handshake&number=3" },
  { route: "review", method: "GET", pathAndQuery: "/api/quiz/review" },
  { route: "my-records", method: "GET", pathAndQuery: "/api/quiz/my-records" },
  { route: "my-records", method: "DELETE", pathAndQuery: "/api/quiz/my-records" },
];

function browserRequest(path: QuizPath): NextRequest {
  const headers: Record<string, string> = { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE };
  if (path.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://front.test${path.pathAndQuery}`, { method: path.method, headers, body: path.body });
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("퀴즈 경로 일곱 — front /api/quiz/… → backend /api/quiz/…", () => {
  it.each(QUIZ_PATHS.map((path) => [`${path.method} ${path.pathAndQuery}`, path] as const))(
    "%s 는 메서드 · 경로 · 질의 · 본문 · cookie 를 그대로 backend 로 보내고 다른 헤더는 넘기지 않는다",
    async (_label, path) => {
      const handler = (await loadRoute(path.route))[path.method];
      expect(handler, `${path.route} 에 ${path.method} 가 없다`).toBeTypeOf("function");
      const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { ok: path.pathAndQuery } }));

      const response = await handler!(browserRequest(path));

      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe(path.method);
      expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}${path.pathAndQuery}`);
      expect(calls[0].body).toBe(path.body ?? "");
      expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
      expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);   // ⑬ T2: 들어온 추적의 ID(꼴이 맞음)를 잇는다
      expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true, data: { ok: path.pathAndQuery } });
    },
  );

  it("route 파일마다 backend 에 있는 메서드만 연다", async () => {
    const expected: Record<string, string[]> = {
      questions: ["GET"], answers: ["GET", "POST"], grades: ["POST"], review: ["GET"], "my-records": ["DELETE", "GET"],
    };
    for (const [route, methods] of Object.entries(expected)) {
      const routeModule = await loadRoute(route);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect([...opened].sort(), route).toEqual(methods);
    }
  });

  it.each([
    "?topic=@evil.example/cs/a",
    "?topic=//evil.example/x&number=1",
    "?topic=cs/a%23fragment&next=http://evil.example/",
    "?topic=..%2F..%2Fadmin&number=1%0d%0aHost:%20evil.example",
  ])("질의 문자열 %s 도 backend 의 주소 · 고정 경로 밖으로 나가지 못한다", async (query) => {
    for (const route of ["questions", "answers"]) {
      const { GET } = await loadRoute(route);
      const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
      await GET!(new NextRequest(`http://front.test/api/quiz/${route}${query}`));
      expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
      expect(calls[0].url.pathname).toBe(`/api/quiz/${route}`);
      expect(calls[0].url.search).toBe(query);
    }
  });

  it.each([
    [404, "not_found"], [409, "question_changed"], [409, "attempt_id_taken"], [422, "invalid_request"], [503, "content_unavailable"],
  ])("답 내기의 거절 %i %s 를 상태 코드와 봉투 그대로 돌려준다", async (status, code) => {
    const { POST } = await loadRoute("answers");
    fakeBackend(() => backendResponse(status, { success: false, error: { code } }));
    const response = await POST!(browserRequest(QUIZ_PATHS[1]));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
  });

  it("답이 저장된 응답의 방문자 쿠키를 그대로 옮긴다", async () => {
    const { POST } = await loadRoute("answers");
    fakeBackend(() => backendResponse(200, { success: true, data: { saved: true } }, [VISITOR_COOKIE_ISSUED]));
    const response = await POST!(browserRequest(QUIZ_PATHS[1]));
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_ISSUED]);
  });

  it("내 기록 지우기가 반만 됐을 때(503) 봉투의 data 와 만료 쿠키 둘을 그대로 옮긴다", async () => {
    const { DELETE } = await loadRoute("my-records");
    const envelope = {
      success: false, error: { code: "not_fully_deleted" },
      data: { quiz_records: "deleted", deleted_attempts: 3, chat_history: "failed" },
    };
    fakeBackend(() => backendResponse(503, envelope, [VISITOR_COOKIE_EXPIRED, CHAT_COOKIE_EXPIRED]));
    const response = await DELETE!(browserRequest(QUIZ_PATHS[6]));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(envelope);
    expect(response.headers.getSetCookie()).toEqual([VISITOR_COOKIE_EXPIRED, CHAT_COOKIE_EXPIRED]);
  });

  it.each(QUIZ_PATHS.map((path) => [`${path.method} ${path.pathAndQuery}`, path] as const))(
    "%s 에서 backend 에 닿지 못하면 503 backend_unreachable",
    async (_label, path) => {
      const handler = (await loadRoute(path.route))[path.method];
      unreachableBackend();
      const response = await handler!(browserRequest(path));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
    },
  );
});

describe("퀴즈 경로 — 채점의 거절을 그대로 옮긴다", () => {
  it.each([
    ["visitor_unknown", visitorUnknownRejection],
    ["attempt_not_found", attemptNotFoundRejection],
  ])("채점의 404 %s 를 상태 코드와 봉투 그대로 돌려주고 쿠키를 놓지 않는다", async (code, rejection) => {
    const { POST } = await loadRoute("grades");
    fakeBackend(rejection);
    const response = await POST!(browserRequest(QUIZ_PATHS[2]));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: { code } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe("퀴즈 경로 — 모든 응답에 Cache-Control: private, no-store", () => {
  const NO_STORE = "private, no-store";
  const LABELLED_PATHS = QUIZ_PATHS.map((path) => [`${path.method} ${path.pathAndQuery}`, path] as const);

  it.each(LABELLED_PATHS)("%s 의 성공 응답 — backend 가 public 캐시를 허락해도", async (_label, path) => {
    const handler = (await loadRoute(path.route))[path.method];
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: {} }, [VISITOR_COOKIE_ISSUED]);
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    const response = await handler!(browserRequest(path));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it.each(LABELLED_PATHS)("%s 의 backend 거절 봉투", async (_label, path) => {
    const handler = (await loadRoute(path.route))[path.method];
    fakeBackend(() => backendRejection(422, "invalid_request"));
    const response = await handler!(browserRequest(path));
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it.each(LABELLED_PATHS)("%s 에서 backend 에 닿지 못한 503", async (_label, path) => {
    const handler = (await loadRoute(path.route))[path.method];
    unreachableBackend();
    const response = await handler!(browserRequest(path));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it("front 가 스스로 답하는 403(다른 사이트의 내 기록 지우기)에도", async () => {
    const { DELETE } = await loadRoute("my-records");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const response = await DELETE!(new NextRequest("http://front.test/api/quiz/my-records", {
      method: "DELETE", headers: { cookie: VISITOR_AND_CHAT_COOKIE, "sec-fetch-site": "cross-site" },
    }));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });
});

describe("퀴즈 경로 — 본문 상한 64KB", () => {
  const BODY_LIMIT_BYTES = 64 * 1024;

  it.each([["answers", 1], ["grades", 2]] as const)("POST /api/quiz/%s 의 Content-Length 가 64KB 를 넘으면 backend 를 부르지 않고 413", async (route, pathIndex) => {
    const { POST } = await loadRoute(route);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const body = "a".repeat(BODY_LIMIT_BYTES + 1);
    const response = await POST!(new NextRequest(`http://front.test${QUIZ_PATHS[pathIndex].pathAndQuery}`, {
      method: "POST", body,
      headers: { cookie: VISITOR_AND_CHAT_COOKIE, "content-type": "application/json", "content-length": String(body.length) },
    }));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ success: false, error: { code: "request_body_too_large" } });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("딱 64KB 인 답 내기는 그대로 backend 로 간다", async () => {
    const { POST } = await loadRoute("answers");
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { saved: true } }));
    const body = "a".repeat(BODY_LIMIT_BYTES);
    const response = await POST!(new NextRequest("http://front.test/api/quiz/answers", {
      method: "POST", body,
      headers: { cookie: VISITOR_AND_CHAT_COOKIE, "content-type": "application/json", "content-length": String(body.length) },
    }));
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toBe(body);
    expect(response.status).toBe(200);
  });
});

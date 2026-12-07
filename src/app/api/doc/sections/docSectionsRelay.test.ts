import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";

/*
 * 절 단위 학습 프로세스 — 조각 1(S1): 정리 글의 절 중계 `GET /api/doc/sections?path=<md 경로>`.
 * 정본: 명세 `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md`(study-note)의 "조각 1 의 계약" — front 의 "기존 `GET /api/doc` 중계의 관례".
 * 고정하는 계약(기존 `/api/doc` 중계 · 그 테스트 `docRelay.test.ts` · `docTopicRelay.test.ts` · `requestIdRoutes.test.ts` · `callerServiceRoutes.test.ts` 와 같은 항목):
 * - GET 하나. backend `${BACKEND_URL}/api/doc/sections` 에 `path` 하나만 옮긴다 — `at` 은 옮기지 않는다(옛 판은 서버가 그리는 옛 판 보기만 연다 — `/api/doc` 중계의 H3).
 * - 머리글은 들어온 `X-Request-Id`(꼴이 맞으면 그대로 · 없거나 틀리면 새 값)와 `X-Caller-Service: front` 뿐 — 쿠키 · 브라우저만의 머리글은 넘기지 않는다.
 * - backend 의 답(성공 · 거절 · 옛 backend 의 Spring 404)은 상태와 본문 그대로, backend 는 한 번만 부른다.
 * - backend 에 닿지 못하면 503 `backend_unreachable`.
 * 중계의 안쪽 나눔은 보지 않는다 — 가짜 backend(fetch) 앞에서 `GET` 의 답과 backend 가 받은 요청만 본다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn(), formatLine: (id: string, message: string) => `${id}:front:${message}` }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

type Handler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", Handler>>;

/** 없는 모듈이면 테스트마다 실패한다(파일 통째가 아니라) — 구현 전에 무엇이 빨강인지 보이게 */
async function loadRoute(): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import(/* @vite-ignore */ "./route") as Promise<RouteModule>;
}

const SUMMARY_PATH = "cs/os/process/2-summary.md";
const SECTIONS_ENVELOPE = {
  success: true,
  data: {
    path: SUMMARY_PATH, at: "a".repeat(40),
    sections: [
      { id: "intro", title: "프로세스 정리", parent_title: null, level: 1, markdown: "# 프로세스 정리\n\n" },
      { id: "a1b2c3d4", title: "프로세스의 상태", parent_title: null, level: 2, markdown: "## 프로세스의 상태\n\n글\n" },
    ],
  },
};
const NEW_ID = /^req-[0-9a-f]{12}$/;

async function relay(query: string, headers: Record<string, string> = {}) {
  const route = await loadRoute();
  expect(route.GET, "GET 이 없다").toBeTypeOf("function");
  const response = await route.GET!(new NextRequest(`http://front.test/api/doc/sections${query}`, { headers }));
  return { response, status: response.status, body: await response.json() };
}
const pathQuery = (path: string) => `?path=${encodeURIComponent(path)}`;

describe("절 중계 — GET 하나", () => {
  it("GET 만 내보낸다", async () => {
    const route = await loadRoute();
    expect(route.GET).toBeTypeOf("function");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) expect(route[method], method).toBeUndefined();
  });
});

describe("절 중계 — backend 로 가는 요청", () => {
  it("backend 의 /api/doc/sections 를 GET 으로 한 번 부르고 path 를 그대로 옮긴다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
    await relay(pathQuery(SUMMARY_PATH));
    expect(calls).toHaveLength(1);
    expect(calls[0].url.origin).toBe(new URL(TEST_BACKEND_URL).origin);
    expect(calls[0].url.pathname).toBe("/api/doc/sections");
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.searchParams.get("path")).toBe(SUMMARY_PATH);
  });

  it("한글 · 빈칸 · & 가 든 path 도 글자 그대로 옮긴다", async () => {
    const odd = "cs/os/프로세스 와 & 스레드/2-summary.md";
    const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
    await relay(pathQuery(odd));
    expect(calls[0].url.searchParams.getAll("path")).toEqual([odd]);
  });

  it.each([["커밋 40자", "2".repeat(40)], ["짧은 SHA", "abc1234"], ["HEAD~1", "HEAD~1"]])(
    "at=%s 를 붙여도 backend 에는 path 만 간다(옛 판을 열지 않는다 — /api/doc 중계와 같다)",
    async (_label, at) => {
      const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
      await relay(`${pathQuery(SUMMARY_PATH)}&at=${encodeURIComponent(at)}`);
      expect(calls).toHaveLength(1);
      expect([...calls[0].url.searchParams.keys()]).toEqual(["path"]);
    },
  );

  it("들어온 X-Request-Id 를 싣고 호출자 머리글은 front 다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
    await relay(pathQuery(SUMMARY_PATH), { "x-request-id": "trace-sections-1" });
    expect(calls[0].headers.get("x-request-id")).toBe("trace-sections-1");
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
  });

  it("X-Request-Id 가 없거나 꼴이 틀리면 새 값이다", async () => {
    const cases: Record<string, string>[] = [{}, { "x-request-id": "bad:value" }];
    for (const headers of cases) {
      const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
      await relay(pathQuery(SUMMARY_PATH), headers);
      expect(calls[0].headers.get("x-request-id"), JSON.stringify(headers)).toMatch(NEW_ID);
    }
  });

  it("쿠키와 브라우저만의 머리글은 넘기지 않는다 — 들어온 X-Caller-Service 도 옮기지 않는다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
    await relay(pathQuery(SUMMARY_PATH), {
      ...BROWSER_ONLY_HEADERS, cookie: "study_visitor=abc; chat_session=def", "x-caller-service": "edge",
    });
    const headerNames = [...calls[0].headers.keys()];
    expect(headerNames.filter((name) => !["x-request-id", "x-caller-service"].includes(name))).toEqual([]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
  });
});

describe("절 중계 — backend 의 답을 그대로", () => {
  it("성공이면 200 과 봉투 그대로", async () => {
    fakeBackend(() => backendResponse(200, SECTIONS_ENVELOPE));
    const { status, body } = await relay(pathQuery(SUMMARY_PATH));
    expect(status).toBe(200);
    expect(body).toEqual(SECTIONS_ENVELOPE);
  });

  it.each([
    [403, "forbidden_path"],
    [404, "not_found"],
    [422, "invalid_path"],
    [500, "internal_error"],
    [503, "storage_unavailable"],
  ])("backend 가 %i %s 로 답하면 그 상태 · 봉투 그대로이고 backend 를 한 번만 부른다", async (statusCode, code) => {
    const { calls } = fakeBackend(() => backendRejection(statusCode, code));
    const { status, body } = await relay(pathQuery(SUMMARY_PATH));
    expect(status).toBe(statusCode);
    expect(body).toEqual({ success: false, error: { code } });
    expect(calls).toHaveLength(1);
  });

  it("옛 backend(경로가 없어 Spring 의 기본 404 몸)면 404 와 그 몸 그대로", async () => {
    const springNotFound = { timestamp: "2026-12-07T11:00:00.000+00:00", status: 404, error: "Not Found", path: "/api/doc/sections" };
    fakeBackend(() => backendResponse(404, springNotFound));
    const { status, body } = await relay(pathQuery(SUMMARY_PATH));
    expect(status).toBe(404);
    expect(body).toEqual(springNotFound);
  });

  it("backend 에 닿지 못하면 503 backend_unreachable", async () => {
    const { fetchMock } = unreachableBackend();
    const { status, body } = await relay(pathQuery(SUMMARY_PATH));
    expect(status).toBe(503);
    expect(body).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

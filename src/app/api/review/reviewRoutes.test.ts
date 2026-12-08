import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";
import { REVIEW_ATTEMPT_ID, REVIEW_TRUTHS, reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";

/*
 * 오늘의 복습(S4)의 중계 여섯: front `GET /api/review/today` · `POST /api/review/{answers,suggestions,confirmations,grades,give-ups}` 는
 * backend 의 같은 경로로 넘긴다 — 학습 중계(`relayToBackend` — /api/study/*)와 같은 관례: 질의 · 본문 · content-type · cookie · 추적의 ID · 호출자 머리글만 ·
 * 상태와 봉투 그대로 · 모든 응답 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable` · route 파일마다 메서드 하나.
 * 채점 제안(suggestions)은 Claude 를 부른다(backend 마감 60초) — 중계의 기한은 70초(3b 의 제안 중계와 같다).
 * 정본: 명세(study-note) "조각 4 의 계약 — 고침 1" 의 1 · 6 · 13.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;
type Method = "GET" | "POST";

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  today: () => import("./today/route"),
  answers: () => import("./answers/route"),
  suggestions: () => import("./suggestions/route"),
  confirmations: () => import("./confirmations/route"),
  grades: () => import("./grades/route"),
  "give-ups": () => import("./give-ups/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const NO_STORE = "private, no-store";
const truth = REVIEW_TRUTHS.elements;

const BODIES: Record<string, unknown> = {
  answers: { attempt_id: REVIEW_ATTEMPT_ID, topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0, answer: "예외가 나고 커널이 처리한다" },
  suggestions: { attempt_id: REVIEW_ATTEMPT_ID },
  confirmations: { attempt_id: REVIEW_ATTEMPT_ID, elements: [true, false] },
  grades: { attempt_id: REVIEW_ATTEMPT_ID, grade: "PARTIAL" },
  "give-ups": { attempt_id: REVIEW_ATTEMPT_ID, topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0 },
};
const METHODS: Record<string, Method> = { today: "GET", answers: "POST", suggestions: "POST", confirmations: "POST", grades: "POST", "give-ups": "POST" };
const NAMES = Object.keys(METHODS);
const ROUTES = NAMES.map((name) => [`${METHODS[name]} /api/review/${name}`, name] as const);
const DATA = reviewTodayData([reviewItemAt("elements", "ANSWER")]);

function browserRequest(name: string): NextRequest {
  const method = METHODS[name];
  return new NextRequest(`http://front.test/api/review/${name}`, {
    method,
    headers: { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE, ...(method === "POST" ? { "content-type": "application/json" } : {}) },
    ...(method === "POST" ? { body: JSON.stringify(BODIES[name]) } : {}),
  });
}

async function handlerOf(name: string): Promise<RouteHandler> {
  const routeModule = await loadRoute(name);
  const handler = routeModule[METHODS[name]];
  expect(handler, `${name} 에 ${METHODS[name]} 가 없다`).toBeTypeOf("function");
  return handler!;
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("오늘의 복습의 중계 — front /api/review/… → backend /api/review/…", () => {
  it.each(ROUTES)("%s 는 같은 메서드 · 본문 · content-type · cookie 로 backend 의 같은 경로에 보내고 다른 머리글은 넘기지 않는다", async (_label, name) => {
    const handler = await handlerOf(name);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: DATA }));
    const response = await handler(browserRequest(name));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe(METHODS[name]);
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/review/${name}`);
    if (METHODS[name] === "POST") {
      expect(calls[0].body).toBe(JSON.stringify(BODIES[name]));
      expect(calls[0].headers.get("content-type")).toBe("application/json");
    }
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((header) => !FORWARDED_HEADER_NAMES.includes(header))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: DATA });
  });

  it("route 파일마다 메서드 하나만 연다(today = GET · 나머지 = POST)", async () => {
    for (const name of NAMES) {
      const routeModule = await loadRoute(name);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect(opened, name).toEqual([METHODS[name]]);
    }
  });

  const REJECTIONS: [number, string][] = [
    [404, "not_found"], [409, "not_current"], [409, "id_taken"], [409, "question_changed"], [409, "not_in_today"],
    [409, "pending_attempt"], [409, "variant_changed"], [409, "content_changed"], [422, "invalid_request"], [429, "daily_limit"],
    [503, "storage_unavailable"], [503, "content_unavailable"],
  ];
  it.each(ROUTES.flatMap(([label, name]) => REJECTIONS.map(([status, code]) => [label, status, code, name] as const)))(
    "%s — backend 의 거절 %i %s 를 상태 코드와 봉투 그대로",
    async (_label, status, code, name) => {
      const handler = await handlerOf(name);
      fakeBackend(() => backendRejection(status, code));
      const response = await handler(browserRequest(name));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ success: false, error: { code } });
    },
  );

  it("POST /api/review/suggestions — 제안의 실패(503 과 error.manual: true)를 봉투 그대로", async () => {
    const handler = await handlerOf("suggestions");
    const envelope = { success: false, error: { code: "claude_busy", manual: true } };
    fakeBackend(() => backendResponse(503, envelope));
    const response = await handler(browserRequest("suggestions"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(envelope);
  });

  it.each(ROUTES)("%s 에서 backend 에 닿지 못하면 503 backend_unreachable", async (_label, name) => {
    const handler = await handlerOf(name);
    unreachableBackend();
    const response = await handler(browserRequest(name));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });

  it.each(ROUTES)("%s 의 성공 · 거절 · 닿지 못함 모두 cache-control: private, no-store", async (_label, name) => {
    const handler = await handlerOf(name);
    fakeBackend(() => {
      const response = backendResponse(200, { success: true, data: DATA });
      response.headers.set("cache-control", "public, max-age=600");
      return response;
    });
    expect((await handler(browserRequest(name))).headers.get("cache-control")).toBe(NO_STORE);
    fakeBackend(() => backendRejection(409, "not_in_today"));
    expect((await handler(browserRequest(name))).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await handler(browserRequest(name))).headers.get("cache-control")).toBe(NO_STORE);
  });
});

describe("마감 — backend 의 제안 60초 < front 중계 70초", () => {
  function controllableDeadlines() {
    const deadlines: { milliseconds: number; controller: AbortController }[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds: number) => {
      const controller = new AbortController();
      deadlines.push({ milliseconds, controller });
      return controller.signal;
    });
    return deadlines;
  }
  function silentBackend() {
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal) {
        signals.push(signal);
        signal.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true });
      }
    })));
    return signals;
  }

  it("POST /api/review/suggestions 의 backend 호출은 70초 기한에 끊긴다 — 그보다 짧은 기한은 걸려 있지 않다", async () => {
    const handler = await handlerOf("suggestions");
    const deadlines = controllableDeadlines();
    const signals = silentBackend();
    const pending = handler(browserRequest("suggestions"));
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(deadlines.map((deadline) => deadline.milliseconds)).toContain(70_000);
    for (const deadline of deadlines) expect(deadline.milliseconds, "70초보다 짧은 기한").toBeGreaterThanOrEqual(70_000);
    expect(signals[0].aborted).toBe(false);
    deadlines.find((deadline) => deadline.milliseconds === 70_000)!.controller.abort();
    const response = await pending;
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });

  it.each(NAMES.filter((name) => name !== "suggestions"))("%s 의 중계 기한은 공통 중계의 10초다(제안만 70초)", async (name) => {
    const handler = await handlerOf(name);
    const deadlines = controllableDeadlines();
    const signals = silentBackend();
    const pending = handler(browserRequest(name));
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(deadlines.map((deadline) => deadline.milliseconds)).toEqual([10_000]);
    deadlines[0].controller.abort();
    expect((await pending).status).toBe(503);
  });
});

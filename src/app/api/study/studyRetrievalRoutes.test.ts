import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend, unreachableBackend,
} from "@/shared/api/fakeBackend.testing";
import { STUDY_TOPIC } from "@/features/study/lib/studyFixtures.testing";
import { TEST_ATTEMPT_ID } from "@/features/study/lib/studyRetrievalFixtures.testing";

/*
 * 단계 학습 조각 3b(S3b — 인출 → 통합)의 중계 다섯: front `POST /api/study/{hints,answers,suggestions,confirmations,connections}` 는
 * backend 의 같은 경로로 넘긴다 — 3a 의 학습 중계(`relayToBackend`)와 같은 관례: 본문 · content-type · cookie · 추적의 ID · 호출자 머리글만 ·
 * 상태와 봉투 그대로 · 모든 응답 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable` · route 파일마다 POST 하나.
 * 정본: 명세(study-note) "조각 3b 의 계약"과 "고침 1"(10 — 포기는 answers 의 `give_up: true` 로 합친다 · give-ups 경로는 없다).
 * 채점 제안(suggestions)은 Claude 를 부른다(마감 60초) — 중계의 기한이 그보다 길어야 한다(TESTING-study-retrieve.md).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", RouteHandler>>;

const routeLoaders: Record<string, () => Promise<RouteModule>> = {
  hints: () => import("./hints/route"),
  answers: () => import("./answers/route"),
  suggestions: () => import("./suggestions/route"),
  confirmations: () => import("./confirmations/route"),
  connections: () => import("./connections/route"),
};

async function loadRoute(name: string): Promise<RouteModule> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return routeLoaders[name]();
}

const VISITOR_AND_CHAT_COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const NO_STORE = "private, no-store";

const BODIES: Record<string, unknown> = {
  hints: { hint_id: "0f8fad5b-d9cb-469f-a165-70867728950e", topic: STUDY_TOPIC, question: "Q1", draft: "CPU 가 확인하고 막는다 — 열 글자 넘게" },
  answers: { attempt_id: TEST_ATTEMPT_ID, topic: STUDY_TOPIC, question: "Q1", answer: "예외가 나고 커널이 처리한다" },
  suggestions: { attempt_id: TEST_ATTEMPT_ID },
  confirmations: { attempt_id: TEST_ATTEMPT_ID, elements: [true, false] },
  connections: { connection_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", topic: STUDY_TOPIC, texts: ["모드가 막고 정해진 길이 허락한다"] },
};
const ROUTES = Object.keys(BODIES).map((name) => [`POST /api/study/${name}`, name] as const);
const DATA = { topic: STUDY_TOPIC, available: true, unavailable_reason: null, sections: [], thinking_prompts: [], already: false };

function browserRequest(name: string): NextRequest {
  return new NextRequest(`http://front.test/api/study/${name}`, {
    method: "POST",
    headers: { ...BROWSER_ONLY_HEADERS, cookie: VISITOR_AND_CHAT_COOKIE, "content-type": "application/json" },
    body: JSON.stringify(BODIES[name]),
  });
}

async function handlerOf(name: string): Promise<RouteHandler> {
  const routeModule = await loadRoute(name);
  expect(routeModule.POST, `${name} 에 POST 가 없다`).toBeTypeOf("function");
  return routeModule.POST!;
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("단계 학습 3b 의 중계 — front /api/study/… → backend /api/study/…", () => {
  it.each(ROUTES)("%s 는 본문 · content-type · cookie 를 그대로 backend 의 같은 경로로 보내고 다른 머리글은 넘기지 않는다", async (_label, name) => {
    const handler = await handlerOf(name);
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: DATA }));
    const response = await handler(browserRequest(name));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/study/${name}`);
    expect(calls[0].body).toBe(JSON.stringify(BODIES[name]));
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect(calls[0].headers.get("cookie")).toBe(VISITOR_AND_CHAT_COOKIE);
    expect(calls[0].headers.get("x-request-id")).toBe(BROWSER_ONLY_HEADERS["x-request-id"]);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect([...calls[0].headers.keys()].filter((header) => !FORWARDED_HEADER_NAMES.includes(header))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: DATA });
  });

  it("route 파일마다 POST 하나만 연다", async () => {
    for (const [, name] of ROUTES) {
      const routeModule = await loadRoute(name);
      const opened = (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).filter((method) => typeof routeModule[method] === "function");
      expect(opened, name).toEqual(["POST"]);
    }
  });

  const REJECTIONS: [number, string][] = [
    [404, "not_found"], [409, "not_current"], [409, "id_taken"], [409, "in_progress"], [409, "content_changed"],
    [422, "invalid_request"], [429, "daily_limit"], [503, "storage_unavailable"],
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

  it("POST /api/study/suggestions — 제안의 실패(429 · 503 과 error.manual: true)를 봉투 그대로", async () => {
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
    fakeBackend(() => backendRejection(409, "not_current"));
    expect((await handler(browserRequest(name))).headers.get("cache-control")).toBe(NO_STORE);
    unreachableBackend();
    expect((await handler(browserRequest(name))).headers.get("cache-control")).toBe(NO_STORE);
  });
});

describe("고침 2 의 6 — 마감: backend 의 제안 60초 < front 중계 70초 < 러너 120초", () => {
  /** 걸린 기한마다 손으로 끝낼 수 있는 신호를 준다 — 어느 기한이 backend 호출을 끊는지 본다 */
  function controllableDeadlines() {
    const deadlines: { milliseconds: number; controller: AbortController }[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds: number) => {
      const controller = new AbortController();
      deadlines.push({ milliseconds, controller });
      return controller.signal;
    });
    return deadlines;
  }
  /** 기한이 끝날 때까지 답하지 않는 backend */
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
  afterEach(() => vi.restoreAllMocks());

  it("POST /api/study/suggestions 의 backend 호출은 70초 기한에 끊긴다 — 60초 · 10초 기한은 걸려 있지 않다", async () => {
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
});

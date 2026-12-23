import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { HISTORY_TREE, SUMMARY_PATH, summaryHistory } from "@/features/history/lib/historyFixtures.testing";

/*
 * ⑬ T4b — front(서버 쪽)가 우리 서비스(backend · alert · ci-cd 마스터)를 부르는 모든 호출에 `X-Caller-Service: front` 를 싣는다
 * (통신 규약 §2.2 · 명세 "T4b"). 받는 쪽 nginx 가 이 머리글로 접속 기록의 "부른 쪽"을 적는다 — 인증에 쓰지 않는다.
 * 고정하는 계약:
 * - 값은 코드의 상수 `front`(소문자) · 머리글은 정확히 하나(`headers.get` 이 쉼표로 잇지 않은 `front`).
 * - 들어온 `X-Caller-Service`(엣지 · 브라우저가 보낸 `edge` · `admin` · `backend` · 대문자 · 여러 값)를 옮겨 싣지 않는다 — 언제나 `front`.
 * - 설정(`SERVER_NAME` · `CALLER_SERVICE` 등 환경 변수)에서 읽지 않는다.
 * - 그 밖의 머리글(요청 ID · 비밀값 · 쿠키) · 본문 · 응답은 그대로.
 * 길: 쪽 넷이 쓰는 `backendGet` · doc · suggest · chat(스트림 중계) · chat/history · chat/escalate · owner · 퀴즈(공용 중계) ·
 *     로그인의 중계 넷(account/…) · deploy · deploy/<id> · sync · ops/alert-events · ops/alert-health · history/doc(글의 변경 이력 — 트리 + 이력, 두 호출 모두).
 */

vi.mock("@/shared/lib/logger", () => ({ log: () => Promise.resolve(), formatLine: (id: string, message: string) => `${id}:front:${message}` }));

const ALERT_URL = "http://alert.internal:16000";
const MASTER_URL = "http://master.internal:15000";
const TRACE = "trace-from-nginx_01";

type Handler = (request: NextRequest, context?: unknown) => Promise<Response>;
async function loadModule<T>(path: string, env: Record<string, string> = {}): Promise<T> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  vi.stubEnv("ALERT_URL", ALERT_URL);
  vi.stubEnv("DEPLOY_MASTER_URL", MASTER_URL);
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return import(/* @vite-ignore */ path) as Promise<T>;
}

/** 글의 변경 이력 중계는 backend 를 두 번 부른다 — 트리(열 수 있는 글인가) 다음에 그 글의 이력 */
const historyReply = (call: BackendCall) =>
  backendResponse(200, { success: true, data: call.url.pathname === "/api/tree" ? HISTORY_TREE : summaryHistory() });
/** `calls` · `reply` — 한 요청에 backend 를 여러 번 부르는 경로만 적는다(없으면 한 번 · 어떤 호출에든 같은 성공 봉투) */
interface RouteCase {
  label: string; module: string; method: string; url: string; body?: string; context?: unknown; upstream: string; secretHeader?: string;
  calls?: number; reply?: (call: BackendCall) => Response;
}
const ROUTES: RouteCase[] = [
  { label: "문서 원문", module: "./doc/route", method: "GET", url: "/api/doc?path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "정리 글의 절", module: "./doc/sections/route", method: "GET", url: "/api/doc/sections?path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "검색어 제안", module: "./suggest/route", method: "GET", url: "/api/suggest?q=abc", upstream: TEST_BACKEND_URL },
  { label: "채팅(스트림 중계)", module: "./chat/route", method: "POST", url: "/api/chat", body: "{\"doc_path\":\"cs/a.md\",\"question\":\"q\"}", upstream: TEST_BACKEND_URL },
  { label: "채팅 이력", module: "./chat/history/route", method: "GET", url: "/api/chat/history?doc_path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "Claude 단추", module: "./chat/escalate/route", method: "POST", url: "/api/chat/escalate", body: "{\"doc_path\":\"cs/a.md\",\"question\":\"q\"}", upstream: TEST_BACKEND_URL },
  { label: "주인 여부", module: "./owner/route", method: "GET", url: "/api/owner", upstream: TEST_BACKEND_URL },
  { label: "퀴즈 질문(공용 중계)", module: "./quiz/questions/route", method: "GET", url: "/api/quiz/questions?topic=cs/a", upstream: TEST_BACKEND_URL },
  { label: "퀴즈 답(공용 중계 · 본문)", module: "./quiz/answers/route", method: "POST", url: "/api/quiz/answers", body: "{\"attempt_id\":\"a\"}", upstream: TEST_BACKEND_URL },
  { label: "배포 접수", module: "./deploy/route", method: "POST", url: "/api/deploy", body: "{\"request_id\":\"gh-1-1\"}", upstream: MASTER_URL, secretHeader: "x-deploy-secret" },
  { label: "배포 상태", module: "./deploy/[requestId]/route", method: "GET", url: "/api/deploy/gh-1-1", context: { params: Promise.resolve({ requestId: "gh-1-1" }) }, upstream: MASTER_URL, secretHeader: "x-deploy-secret" },
  { label: "sync", module: "./sync/route", method: "POST", url: "/api/sync", body: "{\"request_id\":\"sync-1\"}", upstream: TEST_BACKEND_URL, secretHeader: "x-sync-secret" },
  { label: "알림 사건 접수", module: "./ops/alert-events/route", method: "POST", url: "/api/ops/alert-events", body: "{\"kind\":\"edge_down\"}", upstream: ALERT_URL, secretHeader: "x-alert-secret" },
  { label: "알림 헬스", module: "./ops/alert-health/route", method: "GET", url: "/api/ops/alert-health", upstream: ALERT_URL },
  { label: "글의 변경 이력(트리 + 이력)", module: "./history/doc/route", method: "GET", url: `/api/history/doc?path=${encodeURIComponent(SUMMARY_PATH)}`, upstream: TEST_BACKEND_URL, calls: 2, reply: historyReply },
  { label: "실습 문제(공용 중계)", module: "./practice/problem/route", method: "GET", url: "/api/practice/problem?path=cs/os/process/practice/01-fork", upstream: TEST_BACKEND_URL },
  { label: "실습 제출(긴 기한의 중계)", module: "./practice/submissions/route", method: "POST", url: "/api/practice/submissions", body: "{\"path\":\"cs/os/process/practice/01-fork\",\"files\":[]}", upstream: TEST_BACKEND_URL },
  { label: "로그인의 시작(공용 중계)", module: "./account/login/route", method: "GET", url: "/api/account/login?return_to=%2Flearn", upstream: TEST_BACKEND_URL },
  { label: "GitHub 에서 돌아온 뒤", module: "./account/github/callback/route", method: "GET", url: "/api/account/github/callback?code=c&state=s", upstream: TEST_BACKEND_URL },
  { label: "로그인 상태(공용 중계)", module: "./account/me/route", method: "GET", url: "/api/account/me", upstream: TEST_BACKEND_URL },
  { label: "로그아웃(공용 중계)", module: "./account/logout/route", method: "POST", url: "/api/account/logout", body: "{}", upstream: TEST_BACKEND_URL },
];
const SECRET = "secret-value-7q";
const COOKIE = "study_visitor=abc; chat_session=123e4567-e89b-12d3-a456-426614174000";

async function callRoute(route: RouteCase, headers: Record<string, string> = {}, env: Record<string, string> = {}) {
  const { calls } = fakeBackend(route.reply ?? (() => backendResponse(200, { success: true, data: { ok: true } })));
  const module = await loadModule<Record<string, Handler>>(route.module, env);
  const handler = module[route.method];
  expect(handler, `${route.module} 에 ${route.method} 가 없다`).toBeTypeOf("function");
  const bodyHeaders: Record<string, string> = route.body ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(route.body)) } : {};
  const secret: Record<string, string> = route.secretHeader ? { [route.secretHeader]: SECRET } : {};
  await handler(new NextRequest(`http://front.test${route.url}`, {
    method: route.method, body: route.body,
    headers: { ...bodyHeaders, ...secret, cookie: COOKIE, "x-request-id": TRACE, ...headers },
  }), route.context);
  return calls;
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("우리 서비스로 가는 서버 쪽 호출 — X-Caller-Service: front", () => {
  it.each(ROUTES.map((route) => [route.label, route] as const))("%s — 정확히 하나 · 값 front", async (_label, route) => {
    const calls = await callRoute(route);
    expect(calls).toHaveLength(route.calls ?? 1);
    for (const call of calls) {
      expect(call.url.origin, call.url.pathname).toBe(new URL(route.upstream).origin);
      expect(call.headers.get("x-caller-service"), call.url.pathname).toBe("front");
    }
  });

  it("쪽 넷이 쓰는 backendGet — 정확히 하나 · 값 front", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { ok: true } }));
    const { backendGet } = await loadModule<typeof import("@/shared/api/backend")>("@/shared/api/backend");
    await backendGet("/api/tree", TRACE);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
    expect(calls[0].headers.get("x-request-id")).toBe(TRACE);
  });
});

describe("들어온 X-Caller-Service 를 옮겨 싣지 않는다", () => {
  it.each([["edge"], ["admin"], ["backend"], ["FRONT"], ["front, edge"], ["outside"], ["anything-else"]])(
    "들어온 값이 %s 여도 모든 길에서 front",
    async (incoming) => {
      for (const route of ROUTES) {
        const calls = await callRoute(route, { "x-caller-service": incoming });
        expect(calls.map((call) => call.headers.get("x-caller-service")), route.label).toEqual(Array(route.calls ?? 1).fill("front"));
      }
    },
  );
});

describe("설정에서 읽지 않는다", () => {
  it("SERVER_NAME · CALLER_SERVICE 를 다른 값으로 두어도 front", async () => {
    const env = { SERVER_NAME: "admin", CALLER_SERVICE: "backend", CALLER_SERVICE_NAME: "observe" };
    for (const route of ROUTES) {
      const calls = await callRoute(route, {}, env);
      expect(calls.map((call) => call.headers.get("x-caller-service")), route.label).toEqual(Array(route.calls ?? 1).fill("front"));
    }
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    const { backendGet } = await loadModule<typeof import("@/shared/api/backend")>("@/shared/api/backend", env);
    await backendGet("/api/tree", TRACE);
    expect(calls[0].headers.get("x-caller-service")).toBe("front");
  });
});

describe("그 밖의 머리글 · 본문은 그대로", () => {
  it.each(ROUTES.map((route) => [route.label, route] as const))("%s — 요청 ID · 비밀값 · 본문이 그대로", async (_label, route) => {
    const calls = await callRoute(route);
    expect(calls.map((call) => call.headers.get("x-request-id"))).toEqual(Array(route.calls ?? 1).fill(TRACE));
    if (route.secretHeader) {
      const sentSecret = [...calls[0].headers.entries()].find(([name]) => name.endsWith("-secret"))?.[1];
      expect(sentSecret).toBe(SECRET);
    }
    if (route.body) expect(calls[0].body).toBe(route.body);
  });

  it("쿠키를 옮기는 길(채팅 셋 · 주인 · 퀴즈)은 쿠키도 그대로", async () => {
    for (const route of ROUTES.filter((candidate) => /채팅|Claude|주인|퀴즈/.test(candidate.label))) {
      const calls = await callRoute(route);
      expect(calls[0].headers.get("cookie"), route.label).toBe(COOKIE);
    }
  });
});

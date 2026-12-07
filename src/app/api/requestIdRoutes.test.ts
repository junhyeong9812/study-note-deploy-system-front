import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { HISTORY_TREE, SUMMARY_PATH, summaryHistory } from "@/features/history/lib/historyFixtures.testing";

/*
 * ⑬ T2 — front 의 route 핸들러가 backend · alert · master 를 부를 때 들어온 추적의 ID 를 싣는다(통신 규약 §1.2 · §1.4 #1~#4).
 * 고정하는 계약:
 * - 요청의 `X-Request-Id`(대소문자 무관)가 `^[A-Za-z0-9_-]{1,64}$` 이면 그 값을, 아니면 새 값(`req-<16진 12자>`)을 나가는 호출의 `X-Request-Id` 로.
 *   경로: doc · doc/sections · suggest · chat · chat/history · chat/escalate · owner · 퀴즈(공용 중계) · deploy · deploy/<id> · sync · ops/alert-events · ops/alert-health ·
 *   history/doc(글의 변경 이력 — backend 를 두 번 부른다: 트리 + 이력. **두 호출 모두 같은 값**).
 * - 중계(deploy · sync): 본문을 **바이트 그대로** 넘긴다. 본문의 `request_id`(일의 ID)를 머리글로 올리지 않는다.
 *   로그 한 줄 `log(<추적 ID>, "deploy relay job=<본문 request_id> -> <상태>")`(sync 는 `sync relay job=…`) —
 *   본문의 `request_id` 가 꼴에 맞을 때만 그대로, 아니면(꼴이 틀림 · 글자가 아님 · 칸 없음 · JSON 아님) `job=invalid`.
 *   실패하면 `log(<추적 ID>, "deploy relay job=<…> failed…", "error")`. 로그에 본문의 다른 내용 · 비밀값이 없다. 응답 · 상태는 지금 그대로.
 * - 배포 상태 조회(`deploy/<id>`): 머리글은 추적의 ID · 실패 로그는 `log(<추적 ID>, "deploy status relay job=<id> failed…", "error")`.
 * - alert 중계(사건 접수 · 헬스): 추적의 ID 를 싣고, 사건 접수의 로그도 그 값으로.
 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...args: unknown[]) => { logCalls.push(args); return Promise.resolve(); },
  formatLine: (requestId: string, message: string) => `${requestId}:front:${message}`,
}));

const TRACE = "trace-from-nginx_01";
const NEW_ID = /^req-[0-9a-f]{12}$/;
const ALERT_URL = "http://alert.internal:16000";
const MASTER_URL = "http://master.internal:15000";

type Handler = (request: NextRequest, context?: unknown) => Promise<Response>;
async function loadRoute(path: string): Promise<Record<string, Handler>> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  vi.stubEnv("ALERT_URL", ALERT_URL);
  vi.stubEnv("DEPLOY_MASTER_URL", MASTER_URL);
  return import(/* @vite-ignore */ path) as Promise<Record<string, Handler>>;
}

function request(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new NextRequest(`http://front.test${url}`, { method: init.method ?? "GET", headers: init.headers, body: init.body });
}

const VALID_BODY = "{\"doc_path\":\"cs/a.md\",\"question\":\"q\"}";
/** 글의 변경 이력 중계는 backend 를 두 번 부른다 — 트리(열 수 있는 글인가) 다음에 그 글의 이력 */
const historyReply = (call: BackendCall) =>
  backendResponse(200, { success: true, data: call.url.pathname === "/api/tree" ? HISTORY_TREE : summaryHistory() });
/** `calls` · `reply` — 한 요청에 backend 를 여러 번 부르는 경로만 적는다(없으면 한 번 · 어떤 호출에든 같은 성공 봉투) */
interface RouteCase {
  label: string; module: string; method: string; url: string; body?: string; context?: unknown; upstream: string;
  calls?: number; reply?: (call: BackendCall) => Response;
}
const ROUTES: RouteCase[] = [
  { label: "문서 원문", module: "./doc/route", method: "GET", url: "/api/doc?path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "정리 글의 절", module: "./doc/sections/route", method: "GET", url: "/api/doc/sections?path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "검색어 제안", module: "./suggest/route", method: "GET", url: "/api/suggest?q=abc", upstream: TEST_BACKEND_URL },
  { label: "채팅", module: "./chat/route", method: "POST", url: "/api/chat", body: VALID_BODY, upstream: TEST_BACKEND_URL },
  { label: "채팅 이력", module: "./chat/history/route", method: "GET", url: "/api/chat/history?doc_path=cs/a.md", upstream: TEST_BACKEND_URL },
  { label: "Claude 단추", module: "./chat/escalate/route", method: "POST", url: "/api/chat/escalate", body: VALID_BODY, upstream: TEST_BACKEND_URL },
  { label: "주인 여부", module: "./owner/route", method: "GET", url: "/api/owner", upstream: TEST_BACKEND_URL },
  { label: "퀴즈 질문(공용 중계)", module: "./quiz/questions/route", method: "GET", url: "/api/quiz/questions?topic=cs/a", upstream: TEST_BACKEND_URL },
  { label: "배포 접수", module: "./deploy/route", method: "POST", url: "/api/deploy", body: "{\"request_id\":\"gh-1-1\"}", upstream: MASTER_URL },
  { label: "배포 상태", module: "./deploy/[requestId]/route", method: "GET", url: "/api/deploy/gh-1-1", context: { params: Promise.resolve({ requestId: "gh-1-1" }) }, upstream: MASTER_URL },
  { label: "sync", module: "./sync/route", method: "POST", url: "/api/sync", body: "{\"request_id\":\"sync-1\"}", upstream: TEST_BACKEND_URL },
  { label: "알림 사건 접수", module: "./ops/alert-events/route", method: "POST", url: "/api/ops/alert-events", body: "{\"kind\":\"edge_down\"}", upstream: ALERT_URL },
  { label: "알림 헬스", module: "./ops/alert-health/route", method: "GET", url: "/api/ops/alert-health", upstream: ALERT_URL },
  { label: "글의 변경 이력(트리 + 이력)", module: "./history/doc/route", method: "GET", url: `/api/history/doc?path=${encodeURIComponent(SUMMARY_PATH)}`, upstream: TEST_BACKEND_URL, calls: 2, reply: historyReply },
  { label: "실습 문제(공용 중계)", module: "./practice/problem/route", method: "GET", url: "/api/practice/problem?path=cs/os/process/practice/01-fork", upstream: TEST_BACKEND_URL },
  { label: "실습 제출(긴 기한의 중계)", module: "./practice/submissions/route", method: "POST", url: "/api/practice/submissions", body: "{\"path\":\"cs/os/process/practice/01-fork\",\"files\":[]}", upstream: TEST_BACKEND_URL },
];

async function callRoute(route: RouteCase, headers: Record<string, string>) {
  const { calls } = fakeBackend(route.reply ?? (() => backendResponse(200, { success: true, data: { ok: true } })));
  const module = await loadRoute(route.module);
  const handler = module[route.method];
  expect(handler, `${route.module} 에 ${route.method} 가 없다`).toBeTypeOf("function");
  const contentType: Record<string, string> = route.body ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(route.body)) } : {};
  await handler(request(route.url, { method: route.method, headers: { ...contentType, ...headers }, body: route.body }), route.context);
  return calls;
}

beforeEach(() => { logCalls.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("route 핸들러 — 나가는 호출에 들어온 추적의 ID", () => {
  it.each(ROUTES.map((route) => [route.label, route] as const))("%s — 들어온 값을 그대로 싣는다", async (_label, route) => {
    const calls = await callRoute(route, { "x-request-id": TRACE });
    expect(calls).toHaveLength(route.calls ?? 1);
    for (const call of calls) {
      expect(call.url.origin, call.url.pathname).toBe(new URL(route.upstream).origin);
      expect(call.headers.get("x-request-id"), call.url.pathname).toBe(TRACE);
    }
  });

  it.each(ROUTES.map((route) => [route.label, route] as const))("%s — 머리글 이름이 대문자여도", async (_label, route) => {
    const calls = await callRoute(route, { "X-REQUEST-ID": TRACE });
    expect(calls.map((call) => call.headers.get("x-request-id"))).toEqual(Array(route.calls ?? 1).fill(TRACE));
  });

  it.each(ROUTES.map((route) => [route.label, route] as const))("%s — 없으면 새 값", async (_label, route) => {
    const calls = await callRoute(route, {});
    expect(calls).toHaveLength(route.calls ?? 1);
    expect(calls[0].headers.get("x-request-id")).toMatch(NEW_ID);
    expect(new Set(calls.map((call) => call.headers.get("x-request-id"))).size, "한 요청의 모든 호출에 같은 새 값").toBe(1);
  });

  it.each([
    ["쌍점", "bad:value"], ["65자", "A".repeat(65)], ["CR/LF 흉내", "a\\r\\nX-Injected: 1"], ["빈칸", "a b"],
  ])("꼴이 틀린 값(%s)은 싣지 않고 새 값 — 채팅 · 중계 · 알림 · 글의 변경 이력에서", async (_label, value) => {
    for (const route of ROUTES.filter((candidate) => ["채팅", "배포 접수", "알림 헬스", "글의 변경 이력(트리 + 이력)"].includes(candidate.label))) {
      const calls = await callRoute(route, { "x-request-id": value });
      expect(calls).toHaveLength(route.calls ?? 1);
      for (const call of calls) {
        expect(call.headers.get("x-request-id"), route.label).toMatch(NEW_ID);
        expect(call.headers.get("x-injected"), route.label).toBeNull();
      }
    }
  });
});

describe("배포 · sync 중계 — 일의 ID 와 추적의 ID", () => {
  const RELAYS = [
    { label: "배포", module: "./deploy/route", url: "/api/deploy", secretHeader: "x-deploy-secret", word: "deploy relay" },
    { label: "sync", module: "./sync/route", url: "/api/sync", secretHeader: "x-sync-secret", word: "sync relay" },
  ];
  const SECRET = "SECRET-MARK-7q";

  async function relay(target: typeof RELAYS[number], body: string, headers: Record<string, string> = { "x-request-id": TRACE }, reply = () => backendResponse(202, { success: true, data: { accepted: true } })) {
    const { calls } = fakeBackend(reply);
    const module = await loadRoute(target.module);
    const response = await module.POST(request(target.url, {
      method: "POST", body,
      headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)), [target.secretHeader]: SECRET, ...headers },
    }));
    return { calls, response };
  }

  it.each(RELAYS)("$label — 본문을 바이트 그대로 넘긴다(빈칸 · 칸의 차례 · 유니코드 그대로)", async (target) => {
    const body = "{ \"full\" : true,\n  \"request_id\":\"gh-77-1\" , \"note\":\"é \\u00e9\" }";
    const { calls } = await relay(target, body);
    expect(calls[0].body).toBe(body);
  });

  it.each(RELAYS)("$label — 본문의 request_id 를 머리글로 올리지 않는다 — 머리글은 추적의 ID, 없으면 새 값", async (target) => {
    const body = "{\"request_id\":\"gh-77-1\"}";
    const withTrace = await relay(target, body);
    expect(withTrace.calls[0].headers.get("x-request-id")).toBe(TRACE);
    const withoutTrace = await relay(target, body, {});
    expect(withoutTrace.calls[0].headers.get("x-request-id")).toMatch(NEW_ID);
    expect(withoutTrace.calls[0].headers.get("x-request-id")).not.toBe("gh-77-1");
  });

  it.each(RELAYS)("$label — 잇는 로그 한 줄: (추적 ID, \"<낱말> job=<본문 request_id> -> <상태>\") · 응답은 그대로", async (target) => {
    const { response } = await relay(target, "{\"request_id\":\"gh-77-1\",\"commit_sha\":\"BODYMARK\"}");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { accepted: true } });
    const lines = logCalls.filter((call) => String(call[1]).startsWith(target.word));
    expect(lines.map((call) => [call[0], call[1]])).toEqual([[TRACE, `${target.word} job=gh-77-1 -> 202`]]);
    const everything = logCalls.map((call) => call.map(String).join(" ")).join("\n");
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain("BODYMARK");
  });

  it.each([
    ["쌍점", "{\"request_id\":\"bad:id\"}"],
    ["65자", `{"request_id":"${"a".repeat(65)}"}`],
    ["줄바꿈", "{\"request_id\":\"a\\nb\"}"],
    ["빈칸", "{\"request_id\":\"a b\"}"],
    ["수", "{\"request_id\":123}"],
    ["칸 없음", "{\"commit_sha\":\"abc\"}"],
    ["JSON 아님", "request_id=gh-1"],
    ["빈 글자", "{\"request_id\":\"\"}"],
  ])("본문의 request_id 가 %s 이면 job=invalid — 그 글자를 로그에 적지 않는다", async (_label, body) => {
    for (const target of RELAYS) {
      logCalls.length = 0;
      await relay(target, body);
      const lines = logCalls.filter((call) => String(call[1]).startsWith(target.word));
      expect(lines.map((call) => [call[0], call[1]]), target.label).toEqual([[TRACE, `${target.word} job=invalid -> 202`]]);
    }
  });

  it.each(RELAYS)("$label — 받는 쪽에 닿지 못하면 (추적 ID, \"<낱말> job=<…> failed…\", error) · 응답은 지금 그대로 503", async (target) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError(`connect ECONNREFUSED ${SECRET}`)));
    const module = await loadRoute(target.module);
    const body = "{\"request_id\":\"gh-77-1\"}";
    const response = await module.POST(request(target.url, {
      method: "POST", body, headers: { "content-type": "application/json", "content-length": String(body.length), [target.secretHeader]: SECRET, "x-request-id": TRACE },
    }));
    expect(response.status).toBe(503);
    const failure = logCalls.find((call) => String(call[1]).startsWith(`${target.word} job=gh-77-1 failed`));
    expect(failure, JSON.stringify(logCalls)).toBeDefined();
    expect(failure![0]).toBe(TRACE);
    expect(failure![2]).toBe("error");
  });
});

describe("배포 상태 조회 · 알림 사건 접수 — 로그도 추적의 ID 로", () => {
  it("배포 상태 조회가 실패하면 (추적 ID, \"deploy status relay job=<id> failed…\", error)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connect ECONNREFUSED")));
    const module = await loadRoute("./deploy/[requestId]/route");
    await module.GET(request("/api/deploy/gh-1-1", { headers: { "x-request-id": TRACE, "x-deploy-secret": "s" } }), { params: Promise.resolve({ requestId: "gh-1-1" }) });
    const failure = logCalls.find((call) => String(call[1]).startsWith("deploy status relay job=gh-1-1 failed"));
    expect(failure, JSON.stringify(logCalls)).toBeDefined();
    expect(failure![0]).toBe(TRACE);
  });

  it("알림 사건 접수의 로그는 추적의 ID 로", async () => {
    fakeBackend(() => backendResponse(202, { success: true, data: {} }));
    const module = await loadRoute("./ops/alert-events/route");
    const body = "{\"kind\":\"edge_down\"}";
    await module.POST(request("/api/ops/alert-events", {
      method: "POST", body, headers: { "content-type": "application/json", "content-length": String(body.length), "x-alert-secret": "s", "x-request-id": TRACE },
    }));
    expect(logCalls.filter((call) => String(call[1]).startsWith("alert event relay")).map((call) => call[0])).toEqual([TRACE]);
  });
});

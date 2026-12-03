import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendResponse, fakeBackend, type BackendCall,
} from "@/shared/api/fakeBackend.testing";

/*
 * 방문자의 질문도 Claude 로(명세 2026-12-03 chat-visitor-escalation) — front 의 채팅 중계가 방문자 주소를 backend 에 넘긴다.
 * 정본: 명세 §2 불변식 8 · 9 · §4(다른 중계의 머리글 목록은 그대로).
 *
 * 이 파일이 고정하는 계약:
 * - `POST /api/chat` 이 backend 로 보내는 요청에 머리글 `X-Visitor-Address` 하나 — 값은 방문 기록(`/api/visit`)과 같은 규칙으로 뽑은 주소:
 *   `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시(`VISITS_TRUSTED_PROXIES`)를 건너뛴 첫 칸(받은 글자 그대로). 고른 칸이 주소 꼴이 아니면 없음.
 * - 브라우저가 보낸 `X-Visitor-Address` 는 버린다 — 뽑은 주소로 바뀌거나, 뽑지 못했으면 머리글이 없다.
 * - 뽑지 못하면(머리글 없음 · 꼴 틀림 · 전부 믿는 프록시 · 믿는 프록시 설정이 비거나 틀린 항목뿐) 머리글 없이 채팅은 그대로 중계된다.
 * - 방문 기록이 꺼져 있어도(`VISITS_REDIS_URL` 없음) 믿는 프록시 설정만 있으면 뽑는다.
 * - 다른 중계(`/api/chat/escalate` · `/api/chat/history` · `relayToBackend` 를 쓰는 경로)에는 싣지 않는다.
 * - 주소를 front 의 로그(`log` · console)에 남기지 않는다.
 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...args: unknown[]) => { logCalls.push(args); return Promise.resolve(); },
  formatLine: (requestId: string, message: string) => `${requestId}:front:${message}`,
}));

const HEADER = "x-visitor-address";
const EDGE = "198.51.100.10";
const VISITOR_ADDRESS = "203.0.113.7";
const FORGED = "6.6.6.6";
const BROWSER_CLAIMED = "192.0.2.222";
const CHAT_BODY = JSON.stringify({ doc_path: "cs/network/tcp-handshake/2-summary.md", question: "TCP 는?" });
const CHAT_STREAM = "event:start\ndata:{}\n\nevent:token\ndata:{\"text\":\"답\"}\n\nevent:done\ndata:{}\n\n";

type RouteHandler = (request: NextRequest) => Promise<Response>;

/** 설정을 정하고 경로를 새로 올린다 — 믿는 프록시는 모듈을 올릴 때 한 번 읽힌다 */
async function load<T>(importModule: () => Promise<T>, env: Record<string, string | undefined> = {}): Promise<T> {
  vi.resetModules();
  const values: Record<string, string | undefined> = {
    BACKEND_URL: TEST_BACKEND_URL, VISITS_REDIS_URL: "redis://visits-redis.test:6379", VISITS_TRUSTED_PROXIES: EDGE, ...env,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  return importModule();
}
const loadChat = async (env: Record<string, string | undefined> = {}) => (await load(() => import("./route"), env)).POST;

function chatRequest(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://front.test/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream", cookie: "chat_session=abc", ...headers },
    body: CHAT_BODY,
  });
}

/** 채팅을 한 번 중계하고 backend 가 받은 요청과 front 의 응답 */
async function relayChat(handler: RouteHandler, headers: Record<string, string>) {
  const { calls } = fakeBackend(() => new Response(CHAT_STREAM, { status: 200, headers: { "content-type": "text/event-stream" } }));
  const response = await handler(chatRequest(headers));
  expect(calls, "backend 를 한 번 불러야 한다").toHaveLength(1);
  return { call: calls[0], response };
}

beforeEach(() => { vi.unstubAllGlobals(); logCalls.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

// =====================================================================================
describe("채팅 중계 — 방문 기록과 같은 규칙으로 뽑은 주소를 X-Visitor-Address 하나로", () => {
  it.each([
    ["엣지 하나를 거친 방문", `${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["방문자가 왼쪽에 가짜 주소를 꾸밈", `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["꾸민 칸이 여럿", `${FORGED}, 7.7.7.7, ${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["믿는 프록시가 둘(둘 다 건너뜀)", `${FORGED}, ${VISITOR_ADDRESS}, 198.51.100.11, ${EDGE}`, `${EDGE}, 198.51.100.11`, VISITOR_ADDRESS],
    ["믿는 프록시가 CIDR(둘을 건너뜀)", `${FORGED}, ${VISITOR_ADDRESS}, 198.51.100.5, 198.51.100.77`, "198.51.100.0/24", VISITOR_ADDRESS],
    ["엣지를 거치지 않고 front 에 직접 닿아 왼쪽을 꾸밈(믿지 않는 연결 주소가 맨 오른쪽)", `${FORGED}, 192.0.2.50`, EDGE, "192.0.2.50"],
    ["엣지를 거치지 않은 직접 연결(맨 끝 = 방문자 자신)", "192.0.2.50", EDGE, "192.0.2.50"],
    ["칸 사이의 빈칸이 들쭉날쭉", ` ${FORGED} ,${VISITOR_ADDRESS} ,  ${EDGE} `, EDGE, VISITOR_ADDRESS],
    ["IPv6", `2001:db8::7, ${EDGE}`, EDGE, "2001:db8::7"],
    ["IPv6 엣지(다른 표기로 적힌 믿는 프록시)", `${FORGED}, 2001:db8:1::7, 2001:DB8::1`, "2001:db8:0:0:0:0:0:1", "2001:db8:1::7"],
    ["받은 글자 그대로(정규화하지 않는다)", `2001:0DB8::0007, ${EDGE}`, EDGE, "2001:0DB8::0007"],
    ["믿는 프록시 목록의 오타는 버리고 남은 엣지로 판정", `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}`, `edge-typo, ${EDGE}`, VISITOR_ADDRESS],
  ])("%s → 그 주소 하나", async (_label, forwardedFor, trusted, expected) => {
    const handler = await loadChat({ VISITS_TRUSTED_PROXIES: trusted });
    const { call } = await relayChat(handler, { "x-forwarded-for": forwardedFor });
    expect(call.headers.get(HEADER)).toBe(expected);
    expect(call.headers.get(HEADER)).not.toContain(",");
    expect(call.headers.get(HEADER)).not.toContain(FORGED);
  });

  it("주소를 실어도 채팅의 나머지는 그대로 — cookie · Accept · 본문 · 스트림", async () => {
    const handler = await loadChat();
    const { call, response } = await relayChat(handler, { "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` });
    expect(call.url.href).toBe(`${TEST_BACKEND_URL}/api/chat`);
    expect(call.headers.get("cookie")).toBe("chat_session=abc");
    expect(call.headers.get("accept")).toBe("text/event-stream");
    expect(call.body).toBe(CHAT_BODY);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(CHAT_STREAM);
  });

  it("X-Forwarded-For 가 아닌 머리글(X-Real-IP · Forwarded · CF-Connecting-IP)의 주소는 보지 않는다", async () => {
    const handler = await loadChat();
    const { call } = await relayChat(handler, {
      "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}`, "x-real-ip": FORGED, forwarded: `for=${FORGED}`, "cf-connecting-ip": FORGED,
    });
    expect(call.headers.get(HEADER)).toBe(VISITOR_ADDRESS);
  });
});

// =====================================================================================
describe("채팅 중계 — 브라우저가 보낸 X-Visitor-Address 는 버린다", () => {
  it("뽑은 주소가 있으면 브라우저의 값 대신 뽑은 주소 — 브라우저의 값은 어디에도 실리지 않는다", async () => {
    const handler = await loadChat();
    const { call } = await relayChat(handler, { "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}`, "X-Visitor-Address": BROWSER_CLAIMED });
    expect(call.headers.get(HEADER)).toBe(VISITOR_ADDRESS);
    expect([...call.headers.values()].join("\n")).not.toContain(BROWSER_CLAIMED);
  });

  it.each([
    ["X-Forwarded-For 없음", undefined],
    ["전부 믿는 프록시", EDGE],
    ["고른 칸이 주소 꼴이 아님", `unknown, ${EDGE}`],
  ])("뽑지 못하면(%s) 브라우저가 보낸 값이 있어도 머리글이 없다", async (_label, forwardedFor) => {
    const handler = await loadChat();
    const headers: Record<string, string> = { "x-visitor-address": BROWSER_CLAIMED };
    if (forwardedFor !== undefined) headers["x-forwarded-for"] = forwardedFor;
    const { call } = await relayChat(handler, headers);
    expect(call.headers.has(HEADER)).toBe(false);
    expect([...call.headers.values()].join("\n")).not.toContain(BROWSER_CLAIMED);
  });

  it("믿는 프록시 설정이 비어 있을 때 브라우저가 보낸 값도 넘기지 않는다", async () => {
    const handler = await loadChat({ VISITS_TRUSTED_PROXIES: undefined });
    const { call } = await relayChat(handler, { "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}`, "x-visitor-address": BROWSER_CLAIMED });
    expect(call.headers.has(HEADER)).toBe(false);
  });
});

// =====================================================================================
describe("채팅 중계 — 뽑지 못하면 머리글 없이 채팅은 그대로", () => {
  it.each([
    ["X-Forwarded-For 없음", undefined, EDGE],
    ["빈 X-Forwarded-For", "", EDGE],
    ["엣지 자신뿐(건너뛰고 나니 없음)", EDGE, EDGE],
    ["CIDR 안의 칸뿐", "198.51.100.5, 198.51.100.77", "198.51.100.0/24"],
    ["고른 칸이 주소 꼴이 아님", `unknown, ${EDGE}`, EDGE],
    ["포트가 붙음", `203.0.113.7:51234, ${EDGE}`, EDGE],
    ["대괄호 IPv6", `[2001:db8::7], ${EDGE}`, EDGE],
    ["존 ID", `fe80::1%eth0, ${EDGE}`, EDGE],
    ["범위 밖 IPv4", `203.0.113.256, ${EDGE}`, EDGE],
    ["빈 칸", `, ${EDGE}`, EDGE],
    ["믿는 프록시 설정이 없음(엣지 주소를 방문자로 세지 않는다)", `${VISITOR_ADDRESS}, ${EDGE}`, undefined],
    ["믿는 프록시 설정이 빈 글자", `${VISITOR_ADDRESS}, ${EDGE}`, ""],
    ["믿는 프록시 설정이 쉼표와 빈칸뿐", `${VISITOR_ADDRESS}, ${EDGE}`, " , ,"],
    ["믿는 프록시 설정이 틀린 항목뿐", `${VISITOR_ADDRESS}, ${EDGE}`, "edge-typo, 198.51.100.300, 0.0.0.0/0"],
    ["믿는 프록시 설정이 없고 직접 연결", "192.0.2.50", undefined],
  ])("%s → 머리글 없음 · 채팅은 그대로 중계", async (_label, forwardedFor, trusted) => {
    const handler = await loadChat({ VISITS_TRUSTED_PROXIES: trusted });
    const { call, response } = await relayChat(handler, forwardedFor === undefined ? {} : { "x-forwarded-for": forwardedFor });
    expect(call.headers.has(HEADER)).toBe(false);
    expect(call.body).toBe(CHAT_BODY);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(CHAT_STREAM);
  });
});

// =====================================================================================
describe("채팅의 주소 뽑기는 방문 기록의 켬/끔에 묶이지 않는다", () => {
  it.each([["VISITS_REDIS_URL 없음", undefined], ["VISITS_REDIS_URL 빈 글자", ""]])(
    "방문 기록이 꺼져 있어도(%s) 믿는 프록시 설정만 있으면 주소를 싣는다",
    async (_label, redisUrl) => {
      const handler = await loadChat({ VISITS_REDIS_URL: redisUrl });
      const { call } = await relayChat(handler, { "x-forwarded-for": `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}` });
      expect(call.headers.get(HEADER)).toBe(VISITOR_ADDRESS);
    },
  );
});

// =====================================================================================
describe("다른 중계에는 싣지 않는다 — 머리글 목록은 그대로", () => {
  // 주소를 뽑을 수 있는 설정 · 머리글을 모두 갖춘 요청 — 실을 수 있는데도 싣지 않는지 본다
  const ADDRESSABLE = { "x-forwarded-for": `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}`, "x-visitor-address": BROWSER_CLAIMED };
  const noVisitorAddress = (call: BackendCall) => {
    expect(call.headers.has(HEADER)).toBe(false);
    const everything = [...call.headers.values()].join("\n");
    expect(everything).not.toContain(VISITOR_ADDRESS);
    expect(everything).not.toContain(BROWSER_CLAIMED);
  };

  it("POST /api/chat/escalate(단추)", async () => {
    const { POST } = await load(() => import("./escalate/route"));
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { answer: "답", truncated: false } }));
    await POST(new NextRequest("http://front.test/api/chat/escalate", {
      method: "POST", headers: { "content-type": "application/json", cookie: "study_owner=x", ...ADDRESSABLE }, body: CHAT_BODY,
    }));
    expect(calls).toHaveLength(1);
    noVisitorAddress(calls[0]);
  });

  it("GET /api/chat/history(이력)", async () => {
    const { GET } = await load(() => import("./history/route"));
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { messages: [] } }));
    await GET(new NextRequest("http://front.test/api/chat/history?doc_path=a.md", { headers: { cookie: "chat_session=abc", ...ADDRESSABLE } }));
    expect(calls).toHaveLength(1);
    noVisitorAddress(calls[0]);
  });

  it("relayToBackend(퀴즈 등) — 보내는 머리글은 FORWARDED_HEADER_NAMES 안뿐", async () => {
    const { relayToBackend } = await load(() => import("@/shared/api/backendRelay"));
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await relayToBackend(new Request("http://front.test/api/quiz/answers", {
      method: "POST", headers: { ...BROWSER_ONLY_HEADERS, ...ADDRESSABLE, "content-type": "application/json", cookie: "study_visitor=abc" }, body: "{}",
    }), "/api/quiz/answers");
    expect(calls).toHaveLength(1);
    noVisitorAddress(calls[0]);
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
  });

  it("퀴즈 경로(relayToBackend 를 쓰는 route) 하나를 끝에서 끝으로", async () => {
    const { POST } = await load(() => import("@/app/api/quiz/answers/route"));
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await POST(new NextRequest("http://front.test/api/quiz/answers", {
      method: "POST", headers: { "content-type": "application/json", cookie: "study_visitor=abc", ...ADDRESSABLE }, body: "{}",
    }));
    expect(calls).toHaveLength(1);
    noVisitorAddress(calls[0]);
  });

  it("채팅 중계의 머리글도 이 하나만 더해진다 — 그 밖에 브라우저의 머리글(x-forwarded-* · x-real-ip …)은 넘기지 않는다", async () => {
    const handler = await loadChat();
    const { call } = await relayChat(handler, { ...BROWSER_ONLY_HEADERS, "x-forwarded-for": `${VISITOR_ADDRESS}, ${EDGE}` });
    expect(call.headers.get(HEADER)).toBe(VISITOR_ADDRESS);
    for (const name of ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "authorization", "origin", "referer", "user-agent"]) {
      expect(call.headers.has(name), name).toBe(false);
    }
  });
});

// =====================================================================================
describe("주소를 front 의 로그에 남기지 않는다", () => {
  it("싣는 경우 · 못 뽑는 경우 · 설정의 알림이 나는 경우 모두 — log · console 어디에도 주소가 없다", async () => {
    const consoleLines: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(" ")); });
    }
    for (const trusted of [EDGE, `edge-typo, ${EDGE}`, undefined]) {
      const handler = await loadChat({ VISITS_TRUSTED_PROXIES: trusted });
      await relayChat(handler, { "x-forwarded-for": `${FORGED}, ${VISITOR_ADDRESS}, ${EDGE}`, "x-visitor-address": BROWSER_CLAIMED });
      await relayChat(handler, { "x-forwarded-for": `unknown, ${EDGE}` });
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    const written = [...logCalls.map((call) => call.map(String).join(" ")), ...consoleLines].join("\n");
    for (const address of [VISITOR_ADDRESS, FORGED, BROWSER_CLAIMED]) expect(written).not.toContain(address);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import {
  defaultSet, fakeRedisState, liveString, recordedXadds, resetFakeRedis, type FakeRedis,
} from "@/features/visit/lib/fakeVisitRedis.testing";
import { parseObserveVisit } from "@/features/visit/lib/observeVisitParser.testing";

/*
 * `POST /api/visit` — 브라우저가 화면을 볼 때 부르는 공개 경로. front 서버가 Redis 스트림 `visits` 에 방문 한 줄을 넣는다.
 * 정본: 명세 visit-tracking §2 · §10.1(스트림 항목의 꼴 — 관측 서버의 파서가 이 꼴로 구현 · 리뷰됨).
 *
 * 이 파일이 고정하는 계약:
 * - 응답: 메서드 POST 하나. 어떤 경우든(기록 · 거절 · 버림 · Redis 실패) 204 · 빈 본문 · `cache-control` 에 no-store · Set-Cookie 없음 — 빠르게.
 *   기록은 응답을 기다리게 하지 않는다(Redis 가 멈춰도 응답은 300ms 안).
 * - 요청: 본문은 JSON `{ "path": string, "referrer_host"?: string }`(그 밖의 칸은 무시), 매체 종류 `text/plain`(인자 무관) · `application/json` 만,
 *   본문 4096 바이트까지(넘으면 버림 · 그 너머를 읽지 않음), 본문 읽기는 1초까지.
 * - 환경 변수: `VISITS_REDIS_URL`(없으면 기록하지 않음) · `VISITS_STREAM`(기본 `visits`) · `VISITS_TRUSTED_PROXIES`(쉼표로 가른 주소 — 엣지).
 *   믿는 프록시 목록의 항목은 주소 또는 CIDR(`198.51.100.0/24` · `2001:db8::/32` — 자릿수는 0 이 아니고 앞에 0 이 붙지 않는 수: `/0` · `/024` 는 틀린 항목). 글자가 아니라 주소로 비교한다
 *   (대소문자 · 0 을 줄이거나 풀어 쓴 IPv6 · `::ffff:` 로 싼 IPv4 는 같은 주소). 꼴이 틀린 항목은 버리고 뜬 뒤 첫 요청에서 한 번
 *   `log(…, "visit trusted proxies ignored: <수> invalid", "warning")`(값은 싣지 않는다 · 빈 항목은 세지 않는다).
 *   남은 것이 없으면 기록을 끈다 — Redis 클라이언트를 만들지 않고, 뜬 뒤 첫 요청에서 한 번 `log(…, "visit recording off: VISITS_TRUSTED_PROXIES is empty", "warning")`.
 *   `VISITS_REDIS_URL` 이 없어도 같다 — 첫 요청에서 한 번 `log(…, "visit recording off: VISITS_REDIS_URL is empty", "warning")`.
 *   줄의 차례: REDIS_URL 꺼짐 → 믿는 프록시 무시 → 믿는 프록시 꺼짐(해당하는 것만, 각각 프로세스에서 한 번).
 * - 항목: `XADD <stream> MAXLEN ~ 50000 * v 1 path … screen … [referrer_host …] device … visitor … ip …`.
 * - 주소: `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시(VISITS_TRUSTED_PROXIES)를 건너뛴 첫 칸. 없거나 주소 꼴이 아니면 버림.
 * - 구분값: sha256_hex(소금 + "|" + 주소 + "|" + 기기). 소금 = Redis 열쇠 `visits:salt:<서울 날짜 YYYY-MM-DD>` 의 값(16진 32자 이상),
 *   먼저 `GET` 하고, 없을 때만 `SET <열쇠> <소금> PX <다음 서울 자정까지 남은 ms> NX` 뒤 다시 `GET`(차례 GET → SET → GET).
 *   `EXAT` · `PXAT` 는 쓰지 않는다(Redis 6.2 미만에서 오류).
 * - 속도 제한: 주소마다 60초 창에 30번. 넘으면 조용히 버림.
 * - 출처: `Sec-Fetch-Site` 가 same-origin 이거나 없을 때만 기록.
 * - 실패: `log(requestId, "visit record failed: <salt_unavailable|stream_write_failed> n=<수>", "warning")` — 종류마다 따로.
 *   창이 닫혀 있을 때의 실패는 곧바로 `n=1` 을 내고 60초 창을 연다. 창 안의 실패는 모아 두었다가 창이 끝날 때(타이머 — `unref`)
 *   모인 것이 있으면 `n=<모인 수>` 한 줄을 내고 창을 다시 연다. 모인 것이 없으면 창을 닫는다(더 내지 않는다).
 * - Redis 클라이언트: `new Redis(VISITS_REDIS_URL, { commandTimeout ≤ 500, connectTimeout ≤ 500, maxRetriesPerRequest: 0, … })`, error 사건을 받는다.
 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...args: unknown[]) => { logCalls.push(args); return Promise.resolve(); },
  formatLine: (requestId: string, message: string) => `${requestId}:front:${message}`,
}));
// 요청 번호는 무작위 16진이라 찾는 글자("abc" 등)가 우연히 들 수 있다 — 고정해, 나간 글 전체에서 찾아도 우연이 결과를 바꾸지 않게 한다
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, newRequestId: () => "req-visittest001" };
});
vi.mock("ioredis", async () => {
  const fake = await import("@/features/visit/lib/fakeVisitRedis.testing");
  return { default: fake.FakeRedis, Redis: fake.FakeRedis };
});

// ---- 계약의 수치 ----
const STREAM = "visits";
const STREAM_MAXLEN = "50000";
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const BODY_LIMIT_BYTES = 4096;
const FAILURE_LOG_INTERVAL_MS = 60_000;
const QUICK_RESPONSE_MS = 300;

// ---- 요청의 재료 ----
const REDIS_URL = "redis://visits-redis.test:6379";
const EDGE = "198.51.100.10";
const VISITOR_ADDRESS = "203.0.113.7";
const NOW = "2026-11-26T03:00:00.000Z";                       // 서울 11-26 12:00
const TODAY_SALT_KEY = "visits:salt:2026-11-26";
const NEXT_SEOUL_MIDNIGHT_MS = Date.parse("2026-11-26T15:00:00.000Z");
const UA_MARK = "UAMARK7Q";
const DESKTOP_UA = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 ${UA_MARK}`;
const COOKIE_MARK = "COOKIEMARK7Q";
const SEARCH_MARK = "검색어MARK7Q";

interface VisitRequestOptions {
  body?: string | ReadableStream<Uint8Array> | null;
  json?: unknown;
  contentType?: string | null;
  forwardedFor?: string | null;
  userAgent?: string | null;
  fetchSite?: string | null;
  cookie?: string | null;
  extraHeaders?: Record<string, string>;
}

function visitRequest(options: VisitRequestOptions = {}): NextRequest {
  const headers = new Headers();
  const set = (name: string, value: string | null | undefined, fallback: string | null) => {
    const chosen = value === undefined ? fallback : value;
    if (chosen !== null) headers.set(name, chosen);
  };
  set("content-type", options.contentType, "text/plain;charset=UTF-8");
  set("x-forwarded-for", options.forwardedFor, `${VISITOR_ADDRESS}, ${EDGE}`);
  set("user-agent", options.userAgent, DESKTOP_UA);
  set("sec-fetch-site", options.fetchSite, "same-origin");
  set("cookie", options.cookie, `study_visitor=${COOKIE_MARK}; chat_session=${COOKIE_MARK}`);
  for (const [name, value] of Object.entries(options.extraHeaders ?? {})) headers.set(name, value);
  const body = options.body !== undefined
    ? options.body
    : JSON.stringify(options.json !== undefined ? options.json : { path: "/wiki/운영체제/프로세스", referrer_host: "www.google.com" });
  // 글자 본문은 Request 가 매체 종류(text/plain)를 저절로 붙인다 — 바이트로 넘겨 머리글은 위에서 정한 것만 가게 한다
  const init: NonNullable<ConstructorParameters<typeof NextRequest>[1]> & { duplex?: "half" } = { method: "POST", headers, body: typeof body === "string" ? new TextEncoder().encode(body) : body };
  if (body instanceof ReadableStream) init.duplex = "half";
  return new NextRequest("http://front.test/api/visit", init);
}

type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS", (request: NextRequest) => Promise<Response>>>;

async function loadVisitRoute(env: Record<string, string | undefined> = {}): Promise<RouteModule> {
  vi.resetModules();
  const values: Record<string, string | undefined> = { VISITS_REDIS_URL: REDIS_URL, VISITS_TRUSTED_PROXIES: EDGE, VISITS_STREAM: undefined, ...env };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  return import("./route");
}

async function post(route: RouteModule, request: NextRequest = visitRequest()): Promise<Response> {
  expect(route.POST, "POST 가 없다").toBeTypeOf("function");
  return route.POST!(request);
}

/** 응답의 꼴 — 모든 경우에 같아야 하는 것 */
async function responseShape(response: Response) {
  return {
    status: response.status,
    body: await response.text(),
    noStore: (response.headers.get("cache-control") ?? "").includes("no-store"),
    setCookies: response.headers.getSetCookie(),
  };
}
const QUIET_ACCEPT = { status: 204, body: "", noStore: true, setCookies: [] as string[] };

/** 기록은 응답 뒤에 끝날 수 있다 — XADD 가 n 번 올 때까지 기다린다 */
async function waitForXadds(count: number) {
  await vi.waitFor(() => expect(recordedXadds()).toHaveLength(count), { timeout: 2000, interval: 5 });
  return recordedXadds();
}
/** 아무것도 오지 않아야 할 때 — 응답 뒤의 일이 끝날 틈을 준다 */
async function settle(ms = 60) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256Hex(text: string) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
function expectedVisitor(saltKey: string, address: string, device: string) {
  const salt = liveString(saltKey)?.value;
  expect(salt, `소금 ${saltKey} 이 Redis 에 없다`).toBeDefined();
  return sha256Hex(`${salt}|${address}|${device}`);
}

// ---- 밖으로 나간 글을 모두 모은다(로그 · 콘솔) ----
let consoleOutput: string[] = [];
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
function everythingWritten(): string {
  return [...consoleOutput, ...logCalls.map((call) => call.map((part) => String(part)).join(" "))].join("\n");
}

beforeEach(() => {
  resetFakeRedis();
  logCalls.length = 0;
  consoleOutput = [];
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { consoleOutput.push(args.map((part) => (part instanceof Error ? `${part.message} ${part.stack}` : String(part))).join(" ")); });
  }
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(async () => {
  vi.unstubAllGlobals();   // 가짜 setTimeout 을 감싼 것을 먼저 떼고(떼면 감쌀 때의 가짜로 돌아간다) 그다음 진짜 시계로
  vi.useRealTimers();
  await settle(20);
  process.off("unhandledRejection", onUnhandled);
  expect(unhandled, "처리되지 않은 거절이 있다").toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// =====================================================================================
describe("방문 한 줄 — 스트림 항목의 꼴(명세 §10.1)", () => {
  it("데스크톱 방문 하나가 `XADD visits MAXLEN ~ 50000 *` 로 칸 일곱(v · path · screen · referrer_host · device · visitor · ip)을 싣는다", async () => {
    const route = await loadVisitRoute();
    const response = await post(route);
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    const [entry] = await waitForXadds(1);
    expect(entry.stream).toBe(STREAM);
    expect(entry.trimArgs).toEqual(["MAXLEN", "~", STREAM_MAXLEN]);
    expect(entry.id).toBe("*");
    expect(entry.duplicateFields).toEqual([]);
    expect(entry.fields).toEqual({
      v: "1",
      path: "/wiki/운영체제/프로세스",
      screen: "wiki",
      referrer_host: "www.google.com",
      device: "desktop",
      visitor: expectedVisitor(TODAY_SALT_KEY, VISITOR_ADDRESS, "desktop"),
      ip: VISITOR_ADDRESS,
    });
  });

  it("들어온 곳이 없으면 referrer_host 칸을 싣지 않는다(직접)", async () => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path: "/" } }));
    const [entry] = await waitForXadds(1);
    expect(Object.keys(entry.fields).sort()).toEqual(["device", "ip", "path", "screen", "v", "visitor"]);
  });

  it("스트림 이름은 VISITS_STREAM 으로 바꿀 수 있다(관측 서버의 같은 이름 설정과 짝)", async () => {
    const route = await loadVisitRoute({ VISITS_STREAM: "visits-staging" });
    await post(route);
    const [entry] = await waitForXadds(1);
    expect(entry.stream).toBe("visits-staging");
  });

  it.each([
    ["/", "home"], ["/search", "search"], ["/tree", "tree"], ["/wiki/a", "wiki"], ["/wiki/운영체제/프로세스", "wiki"],
  ])("화면 종류는 서버가 경로에서 정한다 — %s → %s", async (path, screen) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path, screen: "admin" } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.screen).toBe(screen);
  });

  it("본문이 보낸 그 밖의 칸(ip · device · visitor · screen · v · user_agent · cookie)은 무시한다 — 서버가 정한 값만 싣는다", async () => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({
      json: { path: "/tree", ip: "6.6.6.6", device: "bot", visitor: "0".repeat(64), screen: "admin", v: "2", user_agent: "forged", cookie: COOKIE_MARK },
    }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.ip).toBe(VISITOR_ADDRESS);
    expect(entry.fields.device).toBe("desktop");
    expect(entry.fields.screen).toBe("tree");
    expect(entry.fields.v).toBe("1");
    expect(entry.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, VISITOR_ADDRESS, "desktop"));
    expect(Object.keys(entry.fields)).not.toContain("user_agent");
    expect(entry.args.join(" ")).not.toContain("6.6.6.6");
    expect(entry.args.join(" ")).not.toContain(COOKIE_MARK);
  });
});

// =====================================================================================
describe("남기지 않는 것 — 쿼리 · User-Agent 원문 · 쿠키", () => {
  it.each([
    [`/search?q=${SEARCH_MARK}`, "/search"],
    [`/wiki/a#${SEARCH_MARK}`, "/wiki/a"],
    [`/wiki/a;jsessionid=${SEARCH_MARK}`, "/wiki/a"],
    [`/wiki/a?x=%ZZ${SEARCH_MARK}`, "/wiki/a"],
  ])("경로 %s 의 `?` · `#` · `;` 뒤는 서버가 잘라 버린다 → %s", async (path, stored) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.path).toBe(stored);
    expect(entry.args.join(" ")).not.toContain("MARK7Q");
    expect(everythingWritten()).not.toContain("MARK7Q");
  });

  it("User-Agent 원문은 어디에도 싣지 않는다 — 갈래(desktop)만", async () => {
    const route = await loadVisitRoute();
    await post(route);
    const [entry] = await waitForXadds(1);
    expect(entry.fields.device).toBe("desktop");
    expect(entry.args.join(" ")).not.toContain(UA_MARK);
    expect(entry.args.join(" ")).not.toContain("Mozilla");
    expect(everythingWritten()).not.toContain(UA_MARK);
  });

  it("쿠키를 읽지 않는다 — cookie 머리글도 request.cookies 도 건드리지 않고, 쿠키 값은 어디에도 없다", async () => {
    const route = await loadVisitRoute();
    const request = visitRequest();
    const getHeader = vi.spyOn(request.headers, "get");
    let cookiesTouched = false;
    Object.defineProperty(request, "cookies", { get() { cookiesTouched = true; return undefined; } });
    const response = await post(route, request);
    const [entry] = await waitForXadds(1);
    expect(getHeader.mock.calls.map(([name]) => String(name).toLowerCase())).not.toContain("cookie");
    expect(cookiesTouched, "request.cookies 를 읽었다").toBe(false);
    expect(entry.args.join(" ")).not.toContain(COOKIE_MARK);
    expect(everythingWritten()).not.toContain(COOKIE_MARK);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

// =====================================================================================
describe("경로 — 사이트의 경로 꼴만 · 관측 서버가 버릴 것은 front 가 먼저 버린다", () => {
  const hangul506 = "가".repeat(506);
  it.each([
    ["/", "/"],
    ["/search", "/search"],
    ["/tree", "/tree"],
    ["/wiki/a/b", "/wiki/a/b"],
    ["/wiki/운영체제/프로세스", "/wiki/운영체제/프로세스"],
    ["/wiki/%EC%9A%B4%EC%98%81%EC%B2%B4%EC%A0%9C", "/wiki/운영체제"],                  // 퍼센트 꼴은 풀어서 싣는다
    ["/wiki/01-N으로 표현", "/wiki/01-N으로%20표현"],                                // 빈칸은 %20 으로(관측 서버는 빈칸을 버린다)
    ["/wiki/01-N%EC%9C%BC%EB%A1%9C%20%ED%91%9C%ED%98%84", "/wiki/01-N으로%20표현"],  // 같은 글은 같은 꼴
    ["/wiki/a b%20c", "/wiki/a%20b%20c"],
    ["/wiki/%25", "/wiki/%25"],                                                    // 풀린 % 는 %25 로(되풀 수 있게)
    ["/wiki/a%2520b", "/wiki/a%2520b"],
    ["/wiki/😀", "/wiki/😀"],
    [`/wiki/${hangul506}`, `/wiki/${hangul506}`],                                  // 512 자(UTF-16)
    [`/wiki/${"가".repeat(503)} `, `/wiki/${"가".repeat(503)}%20`],                 // %20 을 붙인 뒤 512
    [`/wiki/${"😀".repeat(253)}`, `/wiki/${"😀".repeat(253)}`],                     // 보충 평면 글자는 하나가 2 — 512
    ["/wiki/100%25", "/wiki/100%25"],                                              // 풀면 "100%" — 구분자가 아니다
    ["/wiki/100%25ab", "/wiki/100%25ab"],
    ["/wiki/%253", "/wiki/%253"],                                                  // 풀면 "%3" — 두 자리가 아니다
    ["/wiki/%253G", "/wiki/%253G"],                                                // 풀면 "%3G" — 16진이 아니다
    ["/wiki/%25%33", "/wiki/%253"],
    ["/wiki/a%252Fb", "/wiki/a%252Fb"],                                            // 풀면 "%2F" — 막는 구분자는 ? # ; 셋
  ])("받는다: %j → %j", async (path, stored) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.path).toBe(stored);
  });

  it.each([
    ["빈 글자", ""],
    ["빗금으로 시작하지 않음", "wiki/a"],
    ["물음표만", "?q=x"],
    ["빗금 둘로 시작(다른 호스트)", "//evil.example/x"],
    ["풀면 빗금 둘로 시작", "/%2Fwiki/a"],
    ["빈 마디", "/wiki//a"],
    ["끝의 빗금", "/wiki/a/"],
    ["점 마디", "/wiki/./a"],
    ["점점 마디", "/wiki/../etc"],
    ["절대 주소", "http://evil.example/wiki/a"],
    ["경로 안의 주소 꼴", "/http://evil.example"],
    ["널 문자", "/wiki/a\u0000b"],
    ["퍼센트로 쓴 널 문자", "/wiki/a%00b"],
    ["글 방향 뒤집기(Cf)", "/wiki/a‮b"],
    ["퍼센트로 쓴 글 방향 뒤집기", "/wiki/a%E2%80%AEb"],
    ["폭 없는 빈칸(Cf)", "/wiki/a​b"],
    ["탭", "/wiki/a\tb"],
    ["퍼센트로 쓴 탭", "/wiki/a%09b"],
    ["퍼센트로 쓴 줄바꿈", "/wiki/a%0Ab"],
    ["줄 바꿈 없는 빈칸(NBSP)", "/wiki/a b"],
    ["전각 빈칸", "/wiki/a　b"],
    ["역빗금", "/wiki/a\\b"],
    ["퍼센트로 쓴 역빗금", "/wiki/a%5Cb"],
    ["깨진 퍼센트", "/wiki/%ZZ"],
    ["풀면 물음표", "/wiki/a%3Fb"],
    ["풀면 샵", "/wiki/a%23b"],
    ["풀면 쌍반점", "/wiki/a%3Bb"],
    ["두 번 인코딩한 물음표와 검색어", "/wiki/%253Fq%253Dx"],
    ["두 번 인코딩한 샵", "/wiki/a%2523b"],
    ["두 번 인코딩한 쌍반점", "/wiki/a%253Bb"],
    ["두 번 인코딩한 물음표(소문자)", "/wiki/a%253fb"],
    ["두 번 인코딩한 쌍반점(소문자)", "/wiki/a%253bb"],
    ["끝에 두 번 인코딩한 샵", "/wiki/a%2523"],
    ["자리 수를 인코딩해 풀면 %3F", "/wiki/%25%33F"],
    ["자리 수를 인코딩해 풀면 %23", "/wiki/a%25%32%33b"],
    ["API 경로", "/api/visit"],
    ["정적 파일", "/_next/static/chunks/main.js"],
    ["어드민", "/admin"],
    ["마디 없는 wiki", "/wiki"],
    ["search 아래", "/search/x"],
    ["tree 아래", "/tree/x"],
    ["파비콘", "/favicon.ico"],
    ["대문자", "/WIKI/a"],
    ["513 자", `/wiki/${"가".repeat(507)}`],
    ["%20 을 붙인 뒤 513 자", `/wiki/${"가".repeat(504)} `],
    ["보충 평면 글자로 513", `/wiki/${"😀".repeat(253)}a`],
  ])("버린다(기록 없음 · 같은 204): %s", async (_label, path) => {
    const route = await loadVisitRoute();
    const response = await post(route, visitRequest({ json: { path } }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  it.each([
    ["path 가 글자가 아님", { path: 5 }],
    ["path 가 없음", { referrer_host: "www.google.com" }],
    ["배열", ["/"]],
    ["null", null],
    ["글자", "/"],
  ])("본문의 꼴이 틀리면 버린다: %s", async (_label, json) => {
    const route = await loadVisitRoute();
    const response = await post(route, visitRequest({ json }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  it("JSON 이 아니면 버린다", async () => {
    const route = await loadVisitRoute();
    const response = await post(route, visitRequest({ body: "path=/wiki/a" }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });
});

// =====================================================================================
describe("들어온 곳 — 소문자 호스트 이름만", () => {
  it.each([
    ["www.google.com", "www.google.com"],
    ["WWW.Google.COM", "www.google.com"],
    ["localhost", "localhost"],
    ["xn--3e0b707e.kr", "xn--3e0b707e.kr"],
    [`${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`, `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`],
  ])("호스트 이름은 싣는다: %s → %s", async (referrerHost, stored) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path: "/", referrer_host: referrerHost } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.referrer_host).toBe(stored);
  });

  it.each([
    ["빈 글자", ""],
    ["경로와 쿼리가 붙음", `www.google.com/search?q=${SEARCH_MARK}`],
    ["스킴이 붙음", "https://www.google.com"],
    ["포트가 붙음", "example.com:8080"],
    ["대괄호 IPv6", "[::1]"],
    ["한글 도메인(퓨니코드 아님)", "한국.kr"],
    ["254 자", `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`],
    ["제어 문자", "www.google.com\u0000"],
    ["글자가 아님", 123],
  ])("호스트 이름 꼴이 아니면 그 칸만 빼고 방문은 싣는다: %s", async (_label, referrerHost) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ json: { path: "/", referrer_host: referrerHost } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields).not.toHaveProperty("referrer_host");
    expect(entry.args.join(" ")).not.toContain("MARK7Q");
  });
});

// =====================================================================================
describe("기기 갈래 — User-Agent 를 셋으로 줄인다 · 봇도 남긴다", () => {
  it.each([
    ["윈도 크롬", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "desktop"],
    ["맥 사파리", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", "desktop"],
    ["아이폰", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", "mobile"],
    ["안드로이드 크롬", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", "mobile"],
    ["구글봇", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "bot"],
    ["모바일 구글봇(봇이 모바일보다 먼저)", "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "bot"],
    ["빙봇", "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", "bot"],
    ["헤드리스 크롬", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36", "bot"],
    ["curl", "curl/8.5.0", "bot"],
    ["파이썬", "python-requests/2.32.3", "bot"],
    ["빈 글자", "", "bot"],
  ])("%s → %s", async (_label, userAgent, device) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ userAgent }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.device).toBe(device);
    expect(entry.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, VISITOR_ADDRESS, device));
  });

  it("User-Agent 머리글이 없으면 봇으로 남긴다", async () => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ userAgent: null }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.device).toBe("bot");
  });
});

// =====================================================================================
describe("주소 — X-Forwarded-For 를 오른쪽부터, 믿는 프록시(엣지)를 건너뛴 첫 칸", () => {
  it.each([
    ["엣지를 거친 방문", `${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["방문자가 앞칸을 꾸밈", `6.6.6.6, ${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["꾸민 칸이 여럿", `6.6.6.6, 7.7.7.7, ${VISITOR_ADDRESS}, ${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["엣지를 건너뛴 직접 연결이 앞칸을 꾸밈(엣지가 아닌 연결 주소가 방문자)", "6.6.6.6, 192.0.2.50", EDGE, "192.0.2.50"],
    ["믿는 프록시가 둘", `6.6.6.6, ${VISITOR_ADDRESS}, 198.51.100.11, ${EDGE}`, `${EDGE}, 198.51.100.11`, VISITOR_ADDRESS],
    ["칸 사이의 빈칸이 들쭉날쭉", ` 6.6.6.6 ,${VISITOR_ADDRESS} ,  ${EDGE} `, EDGE, VISITOR_ADDRESS],
    ["엣지를 거치지 않고 front 의 포트로 직접 온 요청(맨 끝 = 방문자 자신)", "192.0.2.50", EDGE, "192.0.2.50"],
    ["믿는 프록시 목록의 오타는 버리고 남은 엣지로 판정", `6.6.6.6, ${VISITOR_ADDRESS}, ${EDGE}`, `edge-typo, ${EDGE}, 198.51.100.300`, VISITOR_ADDRESS],
    ["IPv6", `2001:db8::7, ${EDGE}`, EDGE, "2001:db8::7"],
    ["IPv4 를 담은 IPv6", `::ffff:203.0.113.7, ${EDGE}`, EDGE, "::ffff:203.0.113.7"],
  ])("%s → 방문자 주소", async (_label, forwardedFor, trusted, address) => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: trusted });
    await post(route, visitRequest({ forwardedFor }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.ip).toBe(address);
    expect(entry.args.join(" ")).not.toContain("6.6.6.6");
    expect(entry.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, address, "desktop"));
  });

  it("X-Real-IP 등 다른 머리글의 주소는 보지 않는다", async () => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ extraHeaders: { "x-real-ip": "6.6.6.6", forwarded: "for=6.6.6.6", "cf-connecting-ip": "6.6.6.6" } }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.ip).toBe(VISITOR_ADDRESS);
  });

  it.each([
    ["머리글 없음", null, EDGE],
    ["빈 머리글", "", EDGE],
    ["엣지 자신뿐(건너뛰고 나니 없음)", EDGE, EDGE],
    ["고른 칸이 주소 꼴이 아님", `unknown, ${EDGE}`, EDGE],
    ["포트가 붙음", `203.0.113.7:51234, ${EDGE}`, EDGE],
    ["대괄호 IPv6", `[2001:db8::7], ${EDGE}`, EDGE],
    ["존 ID", `fe80::1%eth0, ${EDGE}`, EDGE],
    ["범위 밖 IPv4", `203.0.113.256, ${EDGE}`, EDGE],
    ["빈 칸", `, ${EDGE}`, EDGE],
  ])("주소를 못 읽으면 기록하지 않는다(같은 204): %s", async (_label, forwardedFor, trusted) => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: trusted });
    const response = await post(route, visitRequest({ forwardedFor }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });
});

// =====================================================================================
describe("믿는 프록시 — 글자가 아니라 주소로 비교 · CIDR", () => {
  const V6_EDGE = "2001:db8::1";
  it.each([
    ["IPv6 대문자", `${VISITOR_ADDRESS}, 2001:DB8::1`, V6_EDGE, VISITOR_ADDRESS],
    ["IPv6 0 을 풀어 씀", `${VISITOR_ADDRESS}, 2001:db8:0:0:0:0:0:1`, V6_EDGE, VISITOR_ADDRESS],
    ["IPv6 앞자리 0", `${VISITOR_ADDRESS}, 2001:0db8::0001`, V6_EDGE, VISITOR_ADDRESS],
    ["IPv6 모두 풀어 쓴 대문자", `${VISITOR_ADDRESS}, 2001:0DB8:0000:0000:0000:0000:0000:0001`, V6_EDGE, VISITOR_ADDRESS],
    ["IPv6 다른 곳을 줄임", `${VISITOR_ADDRESS}, 2001:db8:0:0::0:1`, V6_EDGE, VISITOR_ADDRESS],
    ["목록이 대문자 · 칸이 소문자", `${VISITOR_ADDRESS}, 2001:db8::1`, "2001:DB8:0:0:0:0:0:1", VISITOR_ADDRESS],
    ["IPv4 를 ::ffff: 로 싼 칸", `${VISITOR_ADDRESS}, ::ffff:${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["::FFFF: 대문자", `${VISITOR_ADDRESS}, ::FFFF:${EDGE}`, EDGE, VISITOR_ADDRESS],
    ["::ffff: 16진 꼴(c633:640a = 198.51.100.10)", `${VISITOR_ADDRESS}, ::ffff:c633:640a`, EDGE, VISITOR_ADDRESS],
    ["목록이 ::ffff: 꼴 · 칸이 IPv4", `${VISITOR_ADDRESS}, ${EDGE}`, `::ffff:${EDGE}`, VISITOR_ADDRESS],
    ["IPv4 CIDR 안", `${VISITOR_ADDRESS}, 198.51.100.77`, "198.51.100.0/24", VISITOR_ADDRESS],
    ["IPv4 CIDR 안의 둘을 건너뜀", `6.6.6.6, ${VISITOR_ADDRESS}, 198.51.100.5, 198.51.100.77`, "198.51.100.0/24", VISITOR_ADDRESS],
    ["IPv4 CIDR 밖은 방문자", `${VISITOR_ADDRESS}, 198.51.101.1`, "198.51.100.0/24", "198.51.101.1"],
    ["IPv4 CIDR 안 · ::ffff: 꼴", `${VISITOR_ADDRESS}, ::ffff:198.51.100.200`, "198.51.100.0/24", VISITOR_ADDRESS],
    ["IPv6 CIDR 안", `${VISITOR_ADDRESS}, 2001:db8:ffff::9`, "2001:db8::/32", VISITOR_ADDRESS],
    ["IPv6 CIDR 밖은 방문자", `${VISITOR_ADDRESS}, 2001:db9::1`, "2001:db8::/32", "2001:db9::1"],
    ["IPv4 /32 — 그 주소", `${VISITOR_ADDRESS}, ${EDGE}`, `${EDGE}/32`, VISITOR_ADDRESS],
    ["IPv4 /32 — 이웃 주소는 방문자", `${VISITOR_ADDRESS}, 198.51.100.11`, `${EDGE}/32`, "198.51.100.11"],
    ["IPv6 /128 — 그 주소(다른 표기)", `${VISITOR_ADDRESS}, 2001:DB8::1`, "2001:db8::1/128", VISITOR_ADDRESS],
    ["IPv6 /128 — 이웃 주소는 방문자", `${VISITOR_ADDRESS}, 2001:db8::2`, "2001:db8::1/128", "2001:db8::2"],
    ["주소와 CIDR 을 섞은 목록", `${VISITOR_ADDRESS}, 2001:db8:1::5, 172.18.0.1`, "172.16.0.0/12, 2001:db8::/32", VISITOR_ADDRESS],
    ["싣는 주소는 받은 글자 그대로(정규화하지 않는다)", `2001:0DB8::0007, ${EDGE}`, EDGE, "2001:0DB8::0007"],
    ["자릿수 /8 을 받는다", `${VISITOR_ADDRESS}, 198.51.100.77`, "198.0.0.0/8", VISITOR_ADDRESS],
    ["자릿수 /1 을 받는다(대역 밖의 방문자는 그대로)", `10.1.2.3, ${EDGE}`, "128.0.0.0/1", "10.1.2.3"],
  ])("%s", async (_label, forwardedFor, trusted, address) => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: trusted });
    await post(route, visitRequest({ forwardedFor }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.ip).toBe(address);
    expect(entry.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, address, "desktop"));
  });

  it("CIDR 안의 칸뿐이면(건너뛰고 나니 없음) 기록하지 않는다", async () => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: "198.51.100.0/24" });
    await post(route, visitRequest({ forwardedFor: "198.51.100.5, 198.51.100.77" }));
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  const IGNORED = (count: number) => `visit trusted proxies ignored: ${count} invalid`;
  it.each([
    ["오타 · 틀린 자릿수", `edge-typo, 198.51.100.0/33, ${EDGE}`, 2],
    ["IPv6 /129 · 글자 자릿수 · 빈 자릿수 · 주소 없는 자릿수", `2001:db8::/129, 198.51.100.0/abc, 198.51.100.0/, /24, ${EDGE}`, 4],
    ["대괄호 · 범위 밖 IPv4", `[2001:db8::1], 198.51.100.300, ${EDGE}`, 2],
    ["자릿수 0 · 앞에 0 이 붙은 자릿수", `192.0.2.1/024, 198.51.100.0/00, 198.51.100.0/032, 2001:db8::/0, 0.0.0.0/0, ${EDGE}`, 5],
  ])("꼴이 틀린 항목(%s)은 버리고 수만 한 번 알린다 — 남은 엣지로 기록은 계속", async (_label, trusted, count) => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: trusted });
    await settle();
    expect(logCalls, "모듈을 올릴 때 찍었다(첫 요청에서 한 번)").toEqual([]);
    for (const visitor of ["203.0.113.7", "203.0.113.8", "203.0.113.9"]) await post(route, visitRequest({ forwardedFor: `6.6.6.6, ${visitor}, ${EDGE}` }));
    const entries = await waitForXadds(3);
    expect(entries.map((entry) => entry.fields.ip)).toEqual(["203.0.113.7", "203.0.113.8", "203.0.113.9"]);
    await settle();
    expect(logCalls.map((call) => [call[1], call[2]])).toEqual([[IGNORED(count), "warning"]]);
    for (const secret of ["edge-typo", "/33", "/129", "abc", "198.51.100.300", EDGE]) expect(everythingWritten()).not.toContain(secret);
  });

  it("0.0.0.0/0 만 있는 목록은 틀린 항목 하나 — 무시 한 줄과 꺼짐 한 줄, 기록 0(모든 칸을 믿어 방문을 조용히 버리지 않는다)", async () => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: "0.0.0.0/0" });
    for (const forwardedFor of [`${VISITOR_ADDRESS}, ${EDGE}`, "192.0.2.50"]) await post(route, visitRequest({ forwardedFor }));
    await settle();
    expect(fakeRedisState().instances).toEqual([]);
    expect(recordedXadds()).toEqual([]);
    expect(logCalls.map((call) => call[1])).toEqual([IGNORED(1), "visit recording off: VISITS_TRUSTED_PROXIES is empty"]);
  });

  it("::/0 과 진짜 엣지가 함께면 무시 한 줄 — 엣지로 정상 기록(전체 대역이 방문자를 삼키지 않는다)", async () => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: `::/0, ${EDGE}` });
    await post(route, visitRequest({ forwardedFor: `6.6.6.6, 2001:db8::7, ${EDGE}` }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.ip).toBe("2001:db8::7");
    await settle();
    expect(logCalls.map((call) => call[1])).toEqual([IGNORED(1)]);
  });

  it("빈 항목(쉼표 사이의 빈칸)은 틀린 항목으로 세지 않는다 — 알리지 않는다", async () => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: ` , ${EDGE}, ` });
    await post(route);
    await waitForXadds(1);
    await settle();
    expect(logCalls).toEqual([]);
  });
});

// =====================================================================================
describe("믿는 프록시가 비면 기록을 끈다 — 엣지의 주소 하나로 조용히 세지 않는다", () => {
  const OFF_LINE = "visit recording off: VISITS_TRUSTED_PROXIES is empty";
  it.each([
    ["없음", undefined],
    ["빈 글자", ""],
    ["쉼표와 빈칸뿐", " , ,"],
    ["주소 꼴이 아닌 값뿐(오타 · 틀린 CIDR)", "edge-typo, 198.51.100.300, [198.51.100.10], 198.51.100.0/33"],
  ])("%s → Redis 를 만들지도 부르지도 않고 같은 204, 꺼짐 로그는 뜬 뒤 첫 요청에서 한 번", async (label, trusted) => {
    const route = await loadVisitRoute({ VISITS_TRUSTED_PROXIES: trusted });
    await settle();
    expect(logCalls, "모듈을 올릴 때 찍었다(첫 요청에서 한 번)").toEqual([]);
    for (const forwardedFor of [`${VISITOR_ADDRESS}, ${EDGE}`, `203.0.113.8, ${EDGE}`, "192.0.2.50"]) {
      const response = await post(route, visitRequest({ forwardedFor }));
      expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    }
    await settle();
    expect(fakeRedisState().instances, "Redis 클라이언트를 만들었다").toEqual([]);
    expect(fakeRedisState().commands).toEqual([]);
    const expected = label.startsWith("주소 꼴이 아닌")
      ? [["visit trusted proxies ignored: 4 invalid", "warning"], [OFF_LINE, "warning"]]
      : [[OFF_LINE, "warning"]];
    expect(logCalls.map((call) => [call[1], call[2]])).toEqual(expected);
    expect(everythingWritten()).not.toContain(VISITOR_ADDRESS);
    expect(everythingWritten()).not.toContain("edge-typo");
  });
});

// =====================================================================================
describe("그날의 구분값 — 소금은 Redis 에 서울 날짜마다 하나", () => {
  it("소금은 `visits:salt:<서울 날짜>` 에 16진 32자 이상으로 있고, 다음 서울 자정에 만료된다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    const salt = liveString(TODAY_SALT_KEY);
    expect(salt?.value).toMatch(/^[0-9a-f]{32,}$/);
    expect(salt?.expiresAtMs, "만료가 없다").not.toBeNull();
    expect(Math.abs(salt!.expiresAtMs! - NEXT_SEOUL_MIDNIGHT_MS)).toBeLessThanOrEqual(1000);
    const sets = fakeRedisState().commands.filter((command) => command.name === "set").map((command) => command.args.map((arg) => arg.toUpperCase()));
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((args) => args.includes("NX")), "소금을 SET NX 없이 썼다(다른 자리의 소금을 덮을 수 있다)").toBe(true);
    expect(sets.every((args) => args.includes("PX")), "소금의 만료를 PX(남은 밀리초)로 주지 않았다").toBe(true);
    expect(sets.some((args) => args.includes("PXAT") || args.includes("EXAT")), "PXAT · EXAT 는 Redis 6.2 미만에서 오류다").toBe(false);
  });

  it("소금이 없으면 GET → SET(PX · NX) → GET 차례로 만든다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    const saltCommands = fakeRedisState().commands.filter((command) => command.name !== "xadd").map((command) => `${command.name} ${command.args[0]}`);
    expect(saltCommands).toEqual([`get ${TODAY_SALT_KEY}`, `set ${TODAY_SALT_KEY}`, `get ${TODAY_SALT_KEY}`]);
  });

  it("소금이 이미 있으면 SET 을 부르지 않는다 — GET 만 하고 그 소금으로 싣는다", async () => {
    const presetSalt = "ab".repeat(32);
    fakeRedisState().strings.set(TODAY_SALT_KEY, { value: presetSalt, expiresAtMs: NEXT_SEOUL_MIDNIGHT_MS });
    const route = await loadVisitRoute();
    await post(route);
    const [entry] = await waitForXadds(1);
    expect(entry.fields.visitor).toBe(sha256Hex(`${presetSalt}|${VISITOR_ADDRESS}|desktop`));
    expect(fakeRedisState().commands.filter((command) => command.name !== "xadd").map((command) => command.name)).toEqual(["get"]);
  });

  it("SET 이 거절돼도(메모리 초과) 소금이 이미 있으면 기록된다 — salt_unavailable 로 세지 않는다", async () => {
    const presetSalt = "cd".repeat(32);
    fakeRedisState().strings.set(TODAY_SALT_KEY, { value: presetSalt, expiresAtMs: NEXT_SEOUL_MIDNIGHT_MS });
    fakeRedisState().overrides.set = () => Promise.reject(new Error("OOM command not allowed when used memory > 'maxmemory'"));
    const route = await loadVisitRoute();
    await post(route);
    const [entry] = await waitForXadds(1);
    expect(entry.fields.visitor).toBe(sha256Hex(`${presetSalt}|${VISITOR_ADDRESS}|desktop`));
    await settle();
    expect(logCalls).toEqual([]);
  });

  it("다시 뜬 front(모듈을 새로 올림)도 같은 날이면 같은 구분값이다 — 소금은 한 번만 만든다", async () => {
    const first = await loadVisitRoute();
    await post(first);
    await waitForXadds(1);
    const second = await loadVisitRoute();
    await post(second);
    const [one, two] = await waitForXadds(2);
    expect(two.fields.visitor).toBe(one.fields.visitor);
    expect([...fakeRedisState().strings.keys()].filter((key) => key.startsWith("visits:salt:"))).toEqual([TODAY_SALT_KEY]);
  });

  it("두 자리가 동시에 첫 방문을 받아 소금을 함께 만들어도 한 값으로 모인다", async () => {
    const blue = await loadVisitRoute();
    const green = await loadVisitRoute();
    fakeRedisState().overrides.set = (args) => new Promise((resolve) => setTimeout(() => resolve(defaultSet(args)), 15));
    await Promise.all([post(blue), post(green)]);
    const [one, two] = await waitForXadds(2);
    expect(two.fields.visitor).toBe(one.fields.visitor);
    expect(one.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, VISITOR_ADDRESS, "desktop"));
  });

  it("주소나 기기가 다르면 구분값이 다르다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await post(route, visitRequest({ forwardedFor: `203.0.113.8, ${EDGE}` }));
    await post(route, visitRequest({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148" }));
    const entries = await waitForXadds(3);
    expect(new Set(entries.map((entry) => entry.fields.visitor)).size).toBe(3);
  });

  it("서울 날짜가 바뀌면(UTC 15:00) 새 소금 · 다른 구분값 — 그 직전까지는 같은 날", async () => {
    const route = await loadVisitRoute();
    await post(route);
    vi.setSystemTime(new Date("2026-11-26T14:59:59.999Z"));
    await post(route);
    vi.setSystemTime(new Date("2026-11-26T15:00:00.000Z"));
    await post(route);
    const [morning, lastMoment, nextDay] = await waitForXadds(3);
    expect(lastMoment.fields.visitor).toBe(morning.fields.visitor);
    expect(nextDay.fields.visitor).not.toBe(morning.fields.visitor);
    const nextSalt = liveString("visits:salt:2026-11-27");
    expect(nextSalt, "다음 날의 소금이 없다").not.toBeNull();
    expect(nextDay.fields.visitor).toBe(sha256Hex(`${nextSalt!.value}|${VISITOR_ADDRESS}|desktop`));
    expect(Math.abs(nextSalt!.expiresAtMs! - Date.parse("2026-11-27T15:00:00.000Z"))).toBeLessThanOrEqual(1000);
  });

  it("소금을 얻지 못하면(SET 실패) 방문을 버린다 — 응답은 같고, 종류만 한 줄", async () => {
    const route = await loadVisitRoute();
    fakeRedisState().overrides.set = () => Promise.reject(new Error(`READONLY ${VISITOR_ADDRESS} ${UA_MARK}`));
    const response = await post(route);
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await vi.waitFor(() => expect(logCalls).toHaveLength(1), { timeout: 2000, interval: 5 });
    expect(recordedXadds()).toEqual([]);
    expect(logCalls[0][1]).toBe("visit record failed: salt_unavailable n=1");
    expect(logCalls[0][2]).toBe("warning");
  });

  it("소금을 SET 했는데 GET 이 실패해도 방문을 버리거나 지금 만든 소금으로 싣는다 — 어느 쪽이든 Redis 의 소금과 다른 구분값을 싣지 않는다", async () => {
    const route = await loadVisitRoute();
    fakeRedisState().overrides.get = () => Promise.reject(new Error("connection lost"));
    await post(route);
    await settle(100);
    for (const entry of recordedXadds()) expect(entry.fields.visitor).toBe(expectedVisitor(TODAY_SALT_KEY, VISITOR_ADDRESS, "desktop"));
  });
});

// =====================================================================================
describe("공개 경로의 방어 — 메서드 · 매체 종류 · 본문 크기 · 출처 · 속도", () => {
  it("POST 만 연다", async () => {
    const route = await loadVisitRoute();
    for (const method of ["GET", "PUT", "PATCH", "DELETE"] as const) expect(route[method], method).toBeUndefined();
  });

  it.each([
    ["text/plain;charset=UTF-8"], ["text/plain"], ["application/json"], ["application/json; charset=utf-8"],
  ])("매체 종류 %s 는 받는다", async (contentType) => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ contentType }));
    await waitForXadds(1);
  });

  it.each([
    ["application/x-www-form-urlencoded"], ["multipart/form-data; boundary=x"], ["text/html"], [null],
  ])("매체 종류 %s 는 버린다", async (contentType) => {
    const route = await loadVisitRoute();
    const response = await post(route, visitRequest({ contentType }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  it("본문 4096 바이트는 받고 4097 바이트는 버린다", async () => {
    const route = await loadVisitRoute();
    const head = JSON.stringify({ path: "/tree" });
    await post(route, visitRequest({ body: head + " ".repeat(BODY_LIMIT_BYTES - head.length) }));
    await waitForXadds(1);
    const response = await post(route, visitRequest({ body: head + " ".repeat(BODY_LIMIT_BYTES + 1 - head.length) }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toHaveLength(1);
  });

  it("끝없이 큰 본문(길이 머리글 없음)은 상한 근처에서 읽기를 멈추고 버린다 — 만든 본문은 1MB 에서 끝", async () => {
    const route = await loadVisitRoute();
    const chunk = new TextEncoder().encode(`{"path":"/tree","x":"${"a".repeat(1000)}`);
    let produced = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (produced >= 1024 * 1024) { controller.close(); return; }
        produced += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const started = performance.now();
    const response = await post(route, visitRequest({ body }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(produced, "상한을 넘긴 뒤에도 본문을 계속 읽었다").toBeLessThanOrEqual(64 * 1024);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  it("본문이 오다 멈추면 1초 안팎에 버리고 답한다(2초를 넘기지 않는다)", async () => {
    const route = await loadVisitRoute();
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"path":"/tree"')); },   // 닫지 않는다
    });
    const started = performance.now();
    const response = await post(route, visitRequest({ body }));
    const elapsed = performance.now() - started;
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    expect(elapsed).toBeLessThan(2000);
    await settle();
    expect(recordedXadds()).toEqual([]);
  }, 5000);

  it.each([["cross-site"], ["same-site"], ["none"]])("Sec-Fetch-Site 가 %s 이면 버린다(같은 204)", async (fetchSite) => {
    const route = await loadVisitRoute();
    const response = await post(route, visitRequest({ fetchSite }));
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toEqual([]);
  });

  it("Sec-Fetch-Site 가 없으면(브라우저가 아닌 도구) 기록한다", async () => {
    const route = await loadVisitRoute();
    await post(route, visitRequest({ fetchSite: null, userAgent: "curl/8.5.0" }));
    const [entry] = await waitForXadds(1);
    expect(entry.fields.device).toBe("bot");
  });

  it("한 주소에서 60초 창에 30번까지 기록하고 31번째는 조용히 버린다 — 다른 주소는 그대로, 창이 지나면 다시 기록", async () => {
    const route = await loadVisitRoute();
    for (let index = 0; index < RATE_LIMIT; index += 1) await post(route);
    await waitForXadds(RATE_LIMIT);
    const limited = await post(route);
    expect(await responseShape(limited)).toEqual(QUIET_ACCEPT);
    await settle();
    expect(recordedXadds()).toHaveLength(RATE_LIMIT);
    await post(route, visitRequest({ forwardedFor: `203.0.113.8, ${EDGE}` }));
    await waitForXadds(RATE_LIMIT + 1);
    vi.setSystemTime(new Date(Date.parse(NOW) + RATE_WINDOW_MS));
    await post(route);
    await waitForXadds(RATE_LIMIT + 2);
    expect(logCalls, "속도 제한은 실패가 아니다 — 로그를 남기지 않는다").toEqual([]);
  });

  it("엣지 주소로 속도를 세지 않는다 — 엣지를 거친 서로 다른 방문자 31명은 모두 기록", async () => {
    const route = await loadVisitRoute();
    for (let index = 1; index <= RATE_LIMIT + 1; index += 1) await post(route, visitRequest({ forwardedFor: `192.0.2.${index}, ${EDGE}` }));
    await waitForXadds(RATE_LIMIT + 1);
  });
});

// =====================================================================================
describe("실패는 화면을 막지 않는다 — 같은 응답 · 빠르게 · 예외 없음 · 종류만 세어 드러낸다", () => {
  it("모든 경우의 응답이 같은 꼴이다(기록 · 버림 · 출처 거절 · 속도 제한 · Redis 실패 · 설정 없음)", async () => {
    const route = await loadVisitRoute();
    const shapes = [
      await responseShape(await post(route)),
      await responseShape(await post(route, visitRequest({ json: { path: "/admin" } }))),
      await responseShape(await post(route, visitRequest({ fetchSite: "cross-site" }))),
      await responseShape(await post(route, visitRequest({ contentType: "text/html" }))),
      await responseShape(await post(route, visitRequest({ forwardedFor: null }))),
    ];
    for (let index = 0; index < RATE_LIMIT; index += 1) await post(route, visitRequest({ forwardedFor: `203.0.113.9, ${EDGE}` }));
    shapes.push(await responseShape(await post(route, visitRequest({ forwardedFor: `203.0.113.9, ${EDGE}` }))));
    fakeRedisState().overrides.xadd = () => Promise.reject(new Error("OOM command not allowed when used memory > 'maxmemory'"));
    shapes.push(await responseShape(await post(route, visitRequest({ forwardedFor: `203.0.113.10, ${EDGE}` }))));
    const unconfigured = await loadVisitRoute({ VISITS_REDIS_URL: undefined });
    shapes.push(await responseShape(await post(unconfigured)));
    for (const shape of shapes) expect(shape).toEqual(QUIET_ACCEPT);
  });

  it("Redis 가 멈춰 답하지 않아도 응답은 300ms 안에 온다", async () => {
    const route = await loadVisitRoute();
    fakeRedisState().overrides.set = () => new Promise(() => undefined);
    fakeRedisState().overrides.get = () => new Promise(() => undefined);
    fakeRedisState().overrides.xadd = () => new Promise(() => undefined);
    const started = performance.now();
    const response = await post(route);
    expect(performance.now() - started).toBeLessThan(QUICK_RESPONSE_MS);
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
  });

  it("소금은 이미 있고 XADD 만 멈춰도 응답은 300ms 안에 온다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    fakeRedisState().overrides.xadd = () => new Promise(() => undefined);
    const started = performance.now();
    const response = await post(route, visitRequest({ forwardedFor: `203.0.113.8, ${EDGE}` }));
    expect(performance.now() - started).toBeLessThan(QUICK_RESPONSE_MS);
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
  });

  it("XADD 가 동기로 던져도 경로 밖으로 예외가 나가지 않는다", async () => {
    const route = await loadVisitRoute();
    fakeRedisState().overrides.xadd = () => { throw new Error(`sync ${VISITOR_ADDRESS}`); };
    const response = await post(route);
    expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    await vi.waitFor(() => expect(logCalls).toHaveLength(1), { timeout: 2000, interval: 5 });
    expect(logCalls[0][1]).toBe("visit record failed: stream_write_failed n=1");
  });

  it("XADD 실패의 오류 글(주소 · User-Agent · 경로 · 소금이 든)은 어디에도 찍히지 않는다 — 종류만 한 줄", async () => {
    const route = await loadVisitRoute();
    fakeRedisState().overrides.xadd = (args) => Promise.reject(new Error(`ERR failed XADD ${args.join(" ")} ${UA_MARK}`));
    await post(route, visitRequest({ json: { path: `/search?q=${SEARCH_MARK}` } }));
    await vi.waitFor(() => expect(logCalls).toHaveLength(1), { timeout: 2000, interval: 5 });
    await settle();
    const salt = liveString(TODAY_SALT_KEY)?.value;
    expect(salt).toBeDefined();
    expect(logCalls[0][1]).toBe("visit record failed: stream_write_failed n=1");
    expect(logCalls[0][2]).toBe("warning");
    const written = everythingWritten();
    for (const secret of [VISITOR_ADDRESS, UA_MARK, "MARK7Q", salt!, "/search", COOKIE_MARK, "ERR failed"]) {
      expect(written, `밖으로 나간 글에 ${secret}`).not.toContain(secret);
    }
  });

  /** 이 묶음은 setTimeout 까지 가짜로 — 창이 끝나는 타이머를 시계로 민다. settle() 대신 flush() */
  function fakeAllTimers() {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(NOW));
    const created: { delay: number; handle: { hasRef?: () => boolean } }[] = [];
    const fakeSetTimeout = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", ((callback: () => void, delay?: number, ...rest: unknown[]) => {
      const handle = fakeSetTimeout(callback, delay, ...rest) as unknown as { hasRef?: () => boolean };
      created.push({ delay: delay ?? 0, handle });
      return handle;
    }) as unknown as typeof setTimeout);
    return created;
  }
  const flush = () => vi.advanceTimersByTimeAsync(1);
  const failureLines = () => logCalls.map((call) => call[1]);

  it("창 안의 실패는 창이 끝날 때 한 줄로 나온다 — 그 뒤 실패가 없으면 더 나오지 않는다(타이머는 프로세스를 붙잡지 않는다)", async () => {
    const created = fakeAllTimers();
    const route = await loadVisitRoute();
    fakeRedisState().overrides.xadd = () => Promise.reject(new Error("LOADING"));
    await post(route);
    await waitForXadds(1);
    await flush();
    expect(failureLines()).toEqual(["visit record failed: stream_write_failed n=1"]);
    for (let index = 0; index < 5; index += 1) await post(route, visitRequest({ forwardedFor: `198.18.0.${index}, ${EDGE}` }));
    await waitForXadds(6);
    await flush();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(failureLines(), "창이 끝나기 전에 냈다").toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_100);
    expect(failureLines()).toEqual(["visit record failed: stream_write_failed n=1", "visit record failed: stream_write_failed n=5"]);
    await vi.advanceTimersByTimeAsync(5 * FAILURE_LOG_INTERVAL_MS);
    expect(failureLines(), "실패가 없는데 줄이 더 나왔다").toHaveLength(2);
    const windowTimers = created.filter((timer) => timer.delay > 1000);
    expect(windowTimers.length, "창을 닫는 타이머가 없다").toBeGreaterThan(0);
    for (const timer of windowTimers) if (typeof timer.handle.hasRef === "function") expect(timer.handle.hasRef(), "타이머가 프로세스를 붙잡는다(unref 없음)").toBe(false);
  });

  it("창이 닫힌 뒤의 실패는 다시 곧바로 n=1 이다", async () => {
    fakeAllTimers();
    const route = await loadVisitRoute();
    fakeRedisState().overrides.xadd = () => Promise.reject(new Error("LOADING"));
    await post(route);
    await waitForXadds(1);
    await vi.advanceTimersByTimeAsync(3 * FAILURE_LOG_INTERVAL_MS);
    await post(route, visitRequest({ forwardedFor: `198.18.1.1, ${EDGE}` }));
    await waitForXadds(2);
    await flush();
    expect(failureLines()).toEqual(["visit record failed: stream_write_failed n=1", "visit record failed: stream_write_failed n=1"]);
  });

  it("실패가 쏟아져도 60초에 한 줄 — 창이 끝날 때마다 그 창의 수를 내고, 이어지는 창도 같다", async () => {
    fakeAllTimers();
    const route = await loadVisitRoute();
    fakeRedisState().overrides.xadd = () => Promise.reject(new Error("LOADING"));
    for (let index = 0; index < 100; index += 1) await post(route, visitRequest({ forwardedFor: `198.18.0.${index}, ${EDGE}` }));
    await waitForXadds(100);
    await flush();
    expect(failureLines()).toEqual(["visit record failed: stream_write_failed n=1"]);
    await vi.advanceTimersByTimeAsync(FAILURE_LOG_INTERVAL_MS + 100);
    expect(failureLines()).toEqual(["visit record failed: stream_write_failed n=1", "visit record failed: stream_write_failed n=99"]);
    for (let index = 0; index < 3; index += 1) await post(route, visitRequest({ forwardedFor: `198.18.2.${index}, ${EDGE}` }));
    await waitForXadds(103);
    await flush();
    expect(failureLines(), "이어지는 창 안에서 곧바로 냈다").toHaveLength(2);
    await vi.advanceTimersByTimeAsync(FAILURE_LOG_INTERVAL_MS + 100);
    expect(failureLines().slice(2)).toEqual(["visit record failed: stream_write_failed n=3"]);
  });

  it("종류마다 따로 센다 — 소금 실패의 창 안에서도 스트림 실패는 곧바로 n=1", async () => {
    fakeAllTimers();
    const route = await loadVisitRoute();
    fakeRedisState().overrides.get = () => Promise.reject(new Error("LOADING"));
    await post(route);
    await vi.waitFor(() => expect(logCalls).toHaveLength(1), { timeout: 2000, interval: 5 });
    fakeRedisState().overrides.get = undefined;
    fakeRedisState().overrides.xadd = () => Promise.reject(new Error("LOADING"));
    await post(route, visitRequest({ forwardedFor: `203.0.113.8, ${EDGE}` }));
    await waitForXadds(1);
    await flush();
    expect(failureLines()).toEqual(["visit record failed: salt_unavailable n=1", "visit record failed: stream_write_failed n=1"]);
  });

  it("Redis 클라이언트의 error 사건이 와도 던지지 않고, 그 글을 찍지 않는다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    const [client] = fakeRedisState().instances as FakeRedis[];
    expect(() => client.emit("error", new Error(`connect ECONNREFUSED ${VISITOR_ADDRESS}:6379`))).not.toThrow();
    await settle();
    expect(everythingWritten()).not.toContain(VISITOR_ADDRESS);
  });

  it("Redis 클라이언트는 VISITS_REDIS_URL 로 짧은 시간 제한 · 다시 시도 없음으로 만든다", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    const instances = fakeRedisState().instances as FakeRedis[];
    expect(instances).toHaveLength(1);
    expect(instances[0].url).toBe(REDIS_URL);
    const { commandTimeout, connectTimeout, maxRetriesPerRequest } = instances[0].options;
    expect(commandTimeout).toBeGreaterThan(0);
    expect(commandTimeout).toBeLessThanOrEqual(500);
    expect(connectTimeout).toBeGreaterThan(0);
    expect(connectTimeout).toBeLessThanOrEqual(500);
    expect(maxRetriesPerRequest).toBe(0);
    await post(route, visitRequest({ forwardedFor: `203.0.113.8, ${EDGE}` }));
    await waitForXadds(2);
    expect(fakeRedisState().instances, "방문마다 클라이언트를 새로 만든다").toHaveLength(1);
  });

  it.each([["없음", undefined], ["빈 글자", ""]])("VISITS_REDIS_URL 이 %s 이면 Redis 를 만들지 않고 기록하지 않는다 — 뜬 뒤 첫 요청에서 한 번 알린다", async (_label, redisUrl) => {
    const route = await loadVisitRoute({ VISITS_REDIS_URL: redisUrl });
    await settle();
    expect(logCalls, "모듈을 올릴 때 찍었다(첫 요청에서 한 번)").toEqual([]);
    for (let index = 0; index < 3; index += 1) {
      const response = await post(route, visitRequest({ forwardedFor: `203.0.113.${index}, ${EDGE}` }));
      expect(await responseShape(response)).toEqual(QUIET_ACCEPT);
    }
    await settle();
    expect(fakeRedisState().instances).toEqual([]);
    expect(logCalls.map((call) => [call[1], call[2]])).toEqual([["visit recording off: VISITS_REDIS_URL is empty", "warning"]]);
  });

  it("VISITS_REDIS_URL 과 믿는 프록시가 둘 다 비면 두 줄(REDIS_URL 먼저) — 각각 한 번", async () => {
    const route = await loadVisitRoute({ VISITS_REDIS_URL: undefined, VISITS_TRUSTED_PROXIES: undefined });
    for (let index = 0; index < 3; index += 1) await post(route);
    await settle();
    expect(fakeRedisState().instances).toEqual([]);
    expect(logCalls.map((call) => call[1])).toEqual([
      "visit recording off: VISITS_REDIS_URL is empty",
      "visit recording off: VISITS_TRUSTED_PROXIES is empty",
    ]);
  });

  it("정상 기록에는 로그를 남기지 않는다(방문마다 주소가 지나가는 줄을 만들지 않는다)", async () => {
    const route = await loadVisitRoute();
    await post(route);
    await waitForXadds(1);
    await settle();
    expect(logCalls).toEqual([]);
    expect(consoleOutput).toEqual([]);
  });
});

// =====================================================================================
describe("관측 서버의 파서와 대조 — front 가 만드는 항목은 하나도 버려지지 않고 잘리지도 않는다", () => {
  const hostileBodies: unknown[] = [
    { path: "/" }, { path: "/search?q=x" }, { path: "/wiki/a;b" }, { path: "/wiki/a#b" }, { path: "/wiki/01-N으로 표현" },
    { path: "/wiki/%25%20%2520" }, { path: "/wiki/😀" }, { path: `/wiki/${"가".repeat(506)}` }, { path: `/wiki/${"가".repeat(503)} ` },
    { path: "/wiki/a‮b" }, { path: "/wiki/a%E2%80%8Bb" }, { path: "/wiki/a%C2%A0b" }, { path: "/wiki/a%E3%80%80b" },
    { path: "/wiki/a%1Fb" }, { path: "/wiki/a%7Fb" }, { path: "/wiki/a%C2%85b" }, { path: "//x" }, { path: "/wiki/%2F%2Fx" },
    { path: "/tree", referrer_host: "Example.COM" }, { path: "/tree", referrer_host: "a..b" }, { path: "/tree", referrer_host: "-a.com" },
    { path: "/tree", referrer_host: "a_b.com" }, { path: "/tree", referrer_host: "a.com." }, { path: "/tree", referrer_host: "1.2.3.4" },
  ];
  const addresses = [`${VISITOR_ADDRESS}, ${EDGE}`, `2001:DB8::7, ${EDGE}`, `::ffff:203.0.113.7, ${EDGE}`, `1:2:3:4:5:6:7:8, ${EDGE}`, `::, ${EDGE}`, `1:2:3:4:5:6:7::, ${EDGE}`, `1::2::3, ${EDGE}`, `01.2.3.4, ${EDGE}`];
  const agents = [DESKTOP_UA, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148", "Googlebot/2.1", ""];

  it("본문 · 주소 · User-Agent 를 엇갈려 보낸 모든 경우 — 실린 항목은 모두 파서가 받고, 파서가 잘라 낸 것이 없다", async () => {
    const route = await loadVisitRoute();
    let sent = 0;
    for (const json of hostileBodies) {
      for (const forwardedFor of addresses) {
        for (const userAgent of agents) {
          vi.setSystemTime(new Date(Date.parse(NOW) + sent * RATE_WINDOW_MS));   // 속도 제한에 걸리지 않게 창을 넘긴다
          await post(route, visitRequest({ json, forwardedFor, userAgent }));
          sent += 1;
        }
      }
    }
    await settle(200);
    const entries = recordedXadds();
    expect(entries.length, "하나도 싣지 않았다 — 대조가 비었다").toBeGreaterThan(50);
    const rejected = entries.flatMap((entry) => {
      const verdict = parseObserveVisit(entry.fields);
      if (verdict.kind === "dropped") return [`${JSON.stringify(entry.fields)} → ${verdict.reason}`];
      if (verdict.queryStripped) return [`${JSON.stringify(entry.fields)} → 파서가 경로를 잘라 냄`];
      if (entry.duplicateFields.length > 0) return [`${JSON.stringify(entry.fields)} → 같은 칸 두 번`];
      return [];
    });
    expect(rejected).toEqual([]);
  }, 20_000);
});

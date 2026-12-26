/** 테스트 전용 — 가짜 backend(fetch 를 갈아 끼움). 프록시가 backend 로 보낸 요청을 받은 그대로 적어 둔다.
 * fetch 를 (주소, 설정)으로 부르든 Request 하나로 부르든 같은 꼴로 읽는다. */
import { vi } from "vitest";

export const TEST_BACKEND_URL = "http://backend.internal:8090";

export interface BackendCall {
  url: URL; method: string; headers: Headers; body: string; signal: AbortSignal; credentials: RequestCredentials;
}

/** backend 가 내리는 응답 — 봉투 본문과 Set-Cookie 줄들(하나씩 붙인다) */
export function backendResponse(status: number, body: unknown, setCookies: string[] = []): Response {
  const headers = new Headers({ "content-type": "application/json" });
  for (const line of setCookies) headers.append("set-cookie", line);
  return new Response(JSON.stringify(body), { status, headers });
}

/** backend 의 거절 봉투 — 상태 코드와 코드(QuizController 의 statusOf 그대로) */
export function backendRejection(status: number, code: string): Response {
  return backendResponse(status, { success: false, error: { code } });
}

/** 채점의 거절 — 쿠키가 없거나 기록이 지워진 방문자(backend 가 그 방문자를 모름) */
export const visitorUnknownRejection = () => backendRejection(404, "visitor_unknown");
/** 채점의 거절 — 이 방문자에게 그 시도 번호가 없음(기록을 지운 뒤 등) */
export const attemptNotFoundRejection = () => backendRejection(404, "attempt_not_found");

/** fetch 를 갈아 끼워 받은 요청을 적는다 — `baseUrl` 이 있으면 상대 주소(`/api/…`)를 그 출처로 읽는다 */
function stubFetch(respond: (call: BackendCall) => Response | Promise<Response>, baseUrl?: string) {
  const calls: BackendCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const resolved = typeof input === "string" && baseUrl !== undefined ? new URL(input, baseUrl) : input;
    const request = new Request(resolved, init);
    const call: BackendCall = {
      url: new URL(request.url), method: request.method, headers: request.headers,
      body: await request.text(), signal: request.signal, credentials: request.credentials,
    };
    calls.push(call);
    return respond(call);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

export function fakeBackend(respond: (call: BackendCall) => Response | Promise<Response>) {
  return stubFetch(respond);
}

/** 화면 테스트에서 브라우저의 출처 — 화면이 부르는 상대 주소를 이 출처로 읽는다 */
export const TEST_FRONT_ORIGIN = "http://front.test";

/** 가짜 front 경로 — 브라우저의 화면이 부르는 front 의 `/api/…`(상대 주소)를 받은 그대로 적어 둔다 */
export function fakeFrontRoutes(respond: (call: BackendCall) => Response | Promise<Response>) {
  return stubFetch(respond, TEST_FRONT_ORIGIN);
}

/** 로그인 상태(`GET /api/account/me`)의 답 — 고르지 않으면 로그인 기능이 꺼진 배포 */
export function accountReply(account: { available: boolean; logged_in: boolean; login: string | null; applications_open?: unknown } = { available: false, logged_in: false, login: null }): Response {
  return backendResponse(200, { success: true, data: account });
}

/** backend 에 닿지 못함(연결 거절) */
export function unreachableBackend() {
  const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed: connect ECONNREFUSED"));
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock };
}

/** Spring ResponseCookie 의 꼴 그대로 — Expires 의 값에 쉼표가 있다 */
export const VISITOR_COOKIE_ISSUED =
  "study_visitor=Q2xhdWRlVGVzdFRva2VuVmFsdWVGb3JTdHVkeVZpc2l0b3I; Path=/; Max-Age=31536000; Expires=Thu, 25 Nov 2027 03:00:00 GMT; Secure; HttpOnly; SameSite=Lax";
export const VISITOR_COOKIE_EXPIRED =
  "study_visitor=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; HttpOnly; SameSite=Lax";
export const CHAT_COOKIE_ISSUED =
  "chat_session=123e4567-e89b-12d3-a456-426614174000; Path=/; Max-Age=2592000; Expires=Sat, 25 Dec 2026 03:00:00 GMT; Secure; HttpOnly; SameSite=Lax";
export const CHAT_COOKIE_EXPIRED =
  "chat_session=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; HttpOnly; SameSite=Lax";

/** 브라우저(또는 엣지)가 붙여 보내는 헤더 — `x-request-id` 말고는 backend 로 넘기지 않는다.
 *  `x-request-id` 는 꼴이 맞으면 그대로 잇는다(앞에 nginx 가 있어 바깥의 값은 거기서 버려진다 — 통신 규약 §1.2 · §1.3) */
export const BROWSER_ONLY_HEADERS: Record<string, string> = {
  host: "study.example",
  authorization: "Bearer browser-supplied",
  "x-forwarded-for": "203.0.113.7",
  "x-forwarded-host": "evil.example",
  "x-forwarded-proto": "http",
  "x-real-ip": "203.0.113.7",
  origin: "https://study.example",
  referer: "https://study.example/wiki/cs/network",
  "user-agent": "Mozilla/5.0 test",
  "accept-language": "ko-KR",
  "x-request-id": "browser-chosen-id",
};

/** backend 로 넘겨도 되는 헤더의 이름 — ⑬ T4b: front 자신의 이름(`x-caller-service: front`)도 싣는다 */
export const FORWARDED_HEADER_NAMES = ["content-type", "cookie", "x-request-id", "x-caller-service"];

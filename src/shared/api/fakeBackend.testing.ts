/** 테스트 전용 — 가짜 backend(fetch 를 갈아 끼움). 프록시가 backend 로 보낸 요청을 받은 그대로 적어 둔다.
 * fetch 를 (주소, 설정)으로 부르든 Request 하나로 부르든 같은 꼴로 읽는다. */
import { vi } from "vitest";

export const TEST_BACKEND_URL = "http://backend.internal:8090";

export interface BackendCall { url: URL; method: string; headers: Headers; body: string; signal: AbortSignal }

/** backend 가 내리는 응답 — 봉투 본문과 Set-Cookie 줄들(하나씩 붙인다) */
export function backendResponse(status: number, body: unknown, setCookies: string[] = []): Response {
  const headers = new Headers({ "content-type": "application/json" });
  for (const line of setCookies) headers.append("set-cookie", line);
  return new Response(JSON.stringify(body), { status, headers });
}

export function fakeBackend(respond: (call: BackendCall) => Response | Promise<Response>) {
  const calls: BackendCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const call: BackendCall = {
      url: new URL(request.url), method: request.method, headers: request.headers,
      body: await request.text(), signal: request.signal,
    };
    calls.push(call);
    return respond(call);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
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

/** 브라우저(또는 엣지)가 붙여 보내는 헤더 가운데 backend 로 넘기지 않는 것 */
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

/** backend 로 넘겨도 되는 헤더의 이름 */
export const FORWARDED_HEADER_NAMES = ["content-type", "cookie", "x-request-id"];

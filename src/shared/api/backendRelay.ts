/** backend 프록시(Route Handler 용) — 방문자에 매인 호출이 브라우저 → front `/api/…` → backend 로 가는 문. */
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { log } from "@/shared/lib/logger";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
const BACKEND_TIMEOUT_MS = 10_000;
/** 중계가 받는 요청 본문의 상한 — 답 하나(4,000자)의 봉투보다 넉넉하다 */
const REQUEST_BODY_LIMIT_BYTES = 64 * 1024;

/** 공통 중계의 상한 · 기한을 바꿔야 하는 길(실습의 제출 — 몸 4MiB · 채점 90초)이 고르는 값. 고르지 않으면 64KB · 10초 */
interface RelayLimits { requestBodyLimitBytes: number; timeoutMs: number }
const DEFAULT_RELAY_LIMITS: RelayLimits = { requestBodyLimitBytes: REQUEST_BODY_LIMIT_BYTES, timeoutMs: BACKEND_TIMEOUT_MS };
/** 방문자마다 다른 응답 — 브라우저도 중간 캐시도 담아 두지 않는다 */
const NO_STORE = "private, no-store";

/** backend 의 응답 `source` 에 있는 Set-Cookie 를 `target` 에 하나씩 옮긴다(둘이면 둘 — 합치지 않는다) */
export function copySetCookies(source: Headers, target: Headers): void {
  for (const setCookie of source.getSetCookie()) target.append("set-cookie", setCookie);
}

/** 중계 route 가 스스로 답하는 거절 — `{ success: false, error: { code } }` 봉투에 캐시 금지 머리글 */
export function relayRejection(status: number, code: string): Response {
  return Response.json({ success: false, error: { code } }, { status, headers: { "cache-control": NO_STORE } });
}

type RequestBodyRead = { kind: "read"; body: Uint8Array<ArrayBuffer> } | { kind: "too_large" } | { kind: "timed_out" };

/** 요청 본문을 상한까지만 읽는다 — 넘으면 거기서 끊고, `signal` 이 끝나면(기한) 기다리던 조각을 버리고 끊는다 */
async function readRequestBody(body: ReadableStream<Uint8Array>, signal: AbortSignal, limitBytes: number): Promise<RequestBodyRead> {
  const reader = body.getReader();
  const timedOut = new Promise<"timed_out">((resolve) => {
    if (signal.aborted) resolve("timed_out");
    signal.addEventListener("abort", () => resolve("timed_out"), { once: true });
  });
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  for (;;) {
    const chunk = await Promise.race([reader.read(), timedOut]);
    if (chunk === "timed_out") {
      reader.cancel().catch(() => undefined);
      return { kind: "timed_out" };
    }
    if (chunk.done) break;
    receivedBytes += chunk.value.byteLength;
    if (receivedBytes > limitBytes) {
      reader.cancel().catch(() => undefined);
      return { kind: "too_large" };
    }
    chunks.push(chunk.value);
  }
  const wholeBody = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    wholeBody.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: "read", body: wholeBody };
}

/**
 * 글 하나를 묻는 backend 의 고정 경로 `backendPath` 를 `?path=<path>` 로 GET — 문서 원문(`/api/doc`) · 정리 글의 절(`/api/doc/sections`) 중계가 함께 쓴다.
 * `path` 하나만 옮긴다(`at` 등 다른 질의는 옮기지 않는다 — 옛 판은 서버가 그리는 옛 판 보기만 연다). 머리글은 추적의 ID 와 `X-Caller-Service: front` 뿐(쿠키 없음).
 * 답의 상태 · 본문(JSON) 그대로. 닿지 못하거나 본문이 JSON 이 아니면 던진다 — 부르는 쪽이 503 `backend_unreachable` 로 답한다.
 */
export async function fetchAnswerByPath(backendPath: string, path: string, requestId: string) {
  const response = await fetch(
    `${BACKEND_URL}${backendPath}?path=${encodeURIComponent(path)}`,
    { headers: { "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE }, signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS) },
  );
  return { status: response.status, body: await response.json() };
}

/**
 * 요청을 backend 의 고정 경로 `backendPath` 로 옮긴다 — 메서드 · 질의 문자열 · 본문은 그대로,
 * 헤더는 `cookie` · `content-type` 과 `X-Request-Id`(들어온 추적의 ID — 꼴이 틀리면 새 값) · `X-Caller-Service: front` 만. 응답의 상태 코드 · 본문(봉투)과 Set-Cookie(하나씩)를 그대로 돌려준다.
 * 모든 응답에 `Cache-Control: private, no-store`(backend 가 준 값은 버린다).
 * 본문이 상한(기본 64KB)을 넘으면 backend 를 부르지 않고 413 `request_body_too_large`, 본문이 기한 안에 다 오지 않으면 408 `request_body_timeout`.
 * 기한(기본 10초)은 본문 읽기와 backend 호출을 함께 잰다. backend 에 닿지 못하면(거절 · 시간 초과) 503 `backend_unreachable`.
 * `limits` 는 상한 · 기한만 바꾼다 — 머리글 · 봉투 · no-store · 로그는 어느 길이든 같다.
 */
export async function relayToBackend(request: Request, backendPath: string, limits: RelayLimits = DEFAULT_RELAY_LIMITS): Promise<Response> {
  if (Number(request.headers.get("content-length")) > limits.requestBodyLimitBytes) {
    return relayRejection(413, "request_body_too_large");
  }
  const requestId = incomingRequestId(request.headers);
  const headers = new Headers({ "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE });
  for (const name of ["cookie", "content-type"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // 질의 문자열은 글자 그대로 붙인다 — 주소의 앞(BACKEND_URL + 고정 경로)은 요청이 바꿀 수 없다
  const backendAddress = `${BACKEND_URL}${backendPath}${new URL(request.url).search}`;
  const deadline = AbortSignal.timeout(limits.timeoutMs);
  try {
    let body: Uint8Array<ArrayBuffer> | undefined;
    if (request.body !== null) {
      const read = await readRequestBody(request.body, deadline, limits.requestBodyLimitBytes);
      if (read.kind === "too_large") return relayRejection(413, "request_body_too_large");
      if (read.kind === "timed_out") return relayRejection(408, "request_body_timeout");
      body = read.body;
    }
    const upstream = await fetch(backendAddress, {
      method: request.method, headers, body, cache: "no-store", signal: deadline,
    });
    const responseHeaders = new Headers({ "cache-control": NO_STORE });
    const contentType = upstream.headers.get("content-type");
    if (contentType !== null) responseHeaders.set("content-type", contentType);
    copySetCookies(upstream.headers, responseHeaders);
    // 본문까지 받은 뒤 돌려준다 — 본문을 받다 끊긴 것도 닿지 못한 것으로 답하게
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    await log(requestId, `backend unreachable ${backendPath}: ${String(error).slice(0, 120)}`, "error");
    return relayRejection(503, "backend_unreachable");
  }
}

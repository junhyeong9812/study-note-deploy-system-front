/** backend 프록시(Route Handler 용) — 방문자에 매인 호출이 브라우저 → front `/api/…` → backend 로 가는 문. */
import { newRequestId } from "@/shared/api/backend";
import { log } from "@/shared/lib/logger";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
const BACKEND_TIMEOUT_MS = 10_000;

/** backend 의 응답 `source` 에 있는 Set-Cookie 를 `target` 에 하나씩 옮긴다(둘이면 둘 — 합치지 않는다) */
export function copySetCookies(source: Headers, target: Headers): void {
  for (const setCookie of source.getSetCookie()) target.append("set-cookie", setCookie);
}

/**
 * 요청을 backend 의 고정 경로 `backendPath` 로 옮긴다 — 메서드 · 질의 문자열 · 본문은 그대로,
 * 헤더는 `cookie` · `content-type` 과 front 가 새로 낸 `X-Request-Id` 만. 응답의 상태 코드 · 본문(봉투)과 Set-Cookie(하나씩)를 그대로 돌려준다.
 * backend 에 닿지 못하면(거절 · 시간 초과 10초) 503 `{ success: false, error: { code: "backend_unreachable" } }`.
 */
export async function relayToBackend(request: Request, backendPath: string): Promise<Response> {
  const requestId = newRequestId();
  const headers = new Headers({ "X-Request-Id": requestId });
  for (const name of ["cookie", "content-type"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // 질의 문자열은 글자 그대로 붙인다 — 주소의 앞(BACKEND_URL + 고정 경로)은 요청이 바꿀 수 없다
  const backendAddress = `${BACKEND_URL}${backendPath}${new URL(request.url).search}`;
  try {
    const upstream = await fetch(backendAddress, {
      method: request.method,
      headers,
      body: request.body === null ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });
    const responseHeaders = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType !== null) responseHeaders.set("content-type", contentType);
    copySetCookies(upstream.headers, responseHeaders);
    // 본문까지 받은 뒤 돌려준다 — 본문을 받다 끊긴 것도 닿지 못한 것으로 답하게
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    await log(requestId, `backend unreachable ${backendPath}: ${String(error).slice(0, 120)}`, "error");
    return Response.json({ success: false, error: { code: "backend_unreachable" } }, { status: 503 });
  }
}

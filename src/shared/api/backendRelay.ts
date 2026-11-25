/** backend 프록시(Route Handler 용) — 방문자에 매인 호출이 브라우저 → front `/api/…` → backend 로 가는 문.
 * 04a 테스트가 정한 계약의 뼈대다. 몸통은 구현 조각이 채운다. */

/** backend 의 응답 `source` 에 있는 Set-Cookie 를 `target` 에 하나씩 옮긴다(둘이면 둘 — 합치지 않는다) */
export function copySetCookies(source: Headers, target: Headers): void {
  void source; void target;
  throw new Error("구현 전: copySetCookies");
}

/**
 * 요청을 backend 의 고정 경로 `backendPath` 로 옮긴다 — 메서드 · 질의 문자열 · 본문은 그대로,
 * 헤더는 `cookie` · `content-type` 과 front 가 새로 낸 `X-Request-Id` 만. 응답의 상태 코드 · 본문(봉투)과 Set-Cookie(하나씩)를 그대로 돌려준다.
 * backend 에 닿지 못하면(거절 · 시간 초과 10초) 503 `{ success: false, error: { code: "backend_unreachable" } }`.
 */
export async function relayToBackend(request: Request, backendPath: string): Promise<Response> {
  void request; void backendPath;
  throw new Error("구현 전: relayToBackend");
}

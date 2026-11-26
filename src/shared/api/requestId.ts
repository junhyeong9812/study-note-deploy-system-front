/** 추적의 ID(`X-Request-Id`)를 읽는 한 곳 — 뼈대(테스트 설계 단계). 계약은 `requestId.test.ts` */

/** 요청의 머리글에서 추적의 ID — 꼴(`^[A-Za-z0-9_-]{1,64}$`)에 맞으면 그 값, 없거나 틀리면 새로 만든다 */
export function incomingRequestId(_headers: Headers): string {
  throw new Error("not implemented");
}

/** 서버 컴포넌트에서 — `next/headers` 의 `headers()` 로 같은 규칙. 요청 밖(headers() 가 던짐)이면 새로 만든다 */
export async function serverRequestId(): Promise<string> {
  throw new Error("not implemented");
}

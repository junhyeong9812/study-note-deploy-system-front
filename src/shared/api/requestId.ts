/** 추적의 ID(`X-Request-Id`)를 읽는 한 곳 — 서버 전용(route 핸들러 · 서버 컴포넌트). 클라이언트 컴포넌트에서 가져오지 않는다.
 *  nginx 가 넘긴 값을 믿되(바깥의 값은 nginx 가 버리고 새로 만든다) 꼴은 다시 본다. 통신 규약 §1.2. */
import { headers } from "next/headers";
import { newRequestId } from "@/shared/api/backend";

/** 규약의 꼴 — 로그 한 줄의 구분자 `:` 가 들어갈 수 없다 */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** 요청의 머리글에서 추적의 ID — 꼴(`^[A-Za-z0-9_-]{1,64}$`)에 맞으면 그 값, 없거나 틀리면 새로 만든다 */
export function incomingRequestId(requestHeaders: Headers): string {
  const incoming = requestHeaders.get("x-request-id");
  return incoming !== null && REQUEST_ID_PATTERN.test(incoming) ? incoming : newRequestId();
}

/** 서버 컴포넌트에서 — `next/headers` 의 `headers()` 로 같은 규칙. 요청 밖(headers() 가 던짐)이면 새로 만든다 */
export async function serverRequestId(): Promise<string> {
  try {
    return incomingRequestId(await headers());
  } catch {
    return newRequestId();
  }
}

/** 본문의 `request_id`(일의 ID) — 잇는 로그의 `job=` 에 적는 값. 꼴에 맞을 때만 그대로, 아니면 `invalid`(바깥이 고른 글자를 로그에 싣지 않는다) */
export function jobIdOf(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    const jobId = typeof parsed === "object" && parsed !== null ? (parsed as { request_id?: unknown }).request_id : undefined;
    return typeof jobId === "string" && REQUEST_ID_PATTERN.test(jobId) ? jobId : "invalid";
  } catch {
    return "invalid";
  }
}

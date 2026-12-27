import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";

/** 다른 사이트(같은 상위 도메인의 다른 이름 포함)의 화면이 보낸 요청 — 로그아웃 · 탈퇴와 같은 방어 */
const OTHER_SITE_FETCH = ["cross-site", "same-site"];
/** 저장소의 확인은 backend 가 GitHub 을 세 번(한 번에 10초까지) 부른다 — 공통 중계의 10초로는 연결된 뒤에 끊길 수 있다 */
export const GITHUB_CHECK_RELAY_LIMITS = { requestBodyLimitBytes: 64 * 1024, timeoutMs: 55_000 };

/** 깃 저장의 POST 넷이 함께 쓰는 중계 — 다른 사이트의 화면이 보낸 것은 옮기지 않고 403 */
export async function relayGitRecordPost(request: Request, backendPath: string, limits?: typeof GITHUB_CHECK_RELAY_LIMITS): Promise<Response> {
  if (OTHER_SITE_FETCH.includes(request.headers.get("sec-fetch-site") ?? "")) {
    return relayRejection(403, "cross_site_request");
  }
  return relayToBackend(request, backendPath, limits);
}

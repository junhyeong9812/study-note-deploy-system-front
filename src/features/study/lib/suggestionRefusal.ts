/** 채점 제안을 받지 못한 까닭 — 단계 학습과 오늘의 복습이 함께 쓴다. 브라우저에서만 부른다 */
import { isLoggedOut, refreshAccount, type Account } from "@/shared/lib/account";

/** 로그인한 채 보던 화면의 세션이 끝났다 — backend 의 낱말이 아니라 `suggestionRefusalOf` 가 가른 것 */
const SESSION_ENDED = "session_ended";

const FAILED_NOTICE = "Claude 의 제안을 받지 못했습니다 — 요소마다 직접 골라 확정해 주세요.";
/** 까닭의 낱말 → 알림. 없는 낱말은 `FAILED_NOTICE`. 로그인하러 가는 길은 확정 칸에 따로 선다 */
const REFUSAL_NOTICES: Record<string, string> = {
  login_required: "요소마다 직접 골라 확정해 주세요.",
  [SESSION_ENDED]: "로그인이 풀려 이 답을 이어 갈 수 없습니다. 다시 로그인한 뒤 확정해 주세요.",
  daily_limit: "오늘 받을 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  daily_limit_all: "오늘 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  limit_reached: "지금 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  busy: "지금 Claude 가 다른 답을 살피는 중이라 제안을 받지 못했습니다. 스스로 채점하거나, 잠시 뒤 이 화면을 다시 열어 주세요.",
};

export const suggestionRefusalNotice = (refusal: string): string =>
  Object.hasOwn(REFUSAL_NOTICES, refusal) ? REFUSAL_NOTICES[refusal] : FAILED_NOTICE;

/** 로그인하면 풀리는 까닭인가 */
export const needsLogin = (refusal: string): boolean => refusal === "login_required" || refusal === SESSION_ENDED;

/** 거절의 응답 → 까닭의 낱말. `account` 는 청할 때 알던 로그인 상태.
 *  살아 있지 않은 세션은 backend 가 모르는 방문자로 보아 403 이 아니라 409 `not_current` 로 답한다 — 로그인 상태를 다시 물어 가른다 */
export async function suggestionRefusalOf(status: number, envelope: unknown, account: Account | null | undefined): Promise<string> {
  const code = (envelope as { error?: { code?: unknown } } | null)?.error?.code;
  if (code === "login_required") {
    void refreshAccount();   // 머리띠가 로그인했다고 보이고 있을 수 있다
    return code;
  }
  if (status === 409 && code === "not_current" && isLoggedOut(await refreshAccount())) {
    return account?.kind === "member" ? SESSION_ENDED : "login_required";
  }
  return typeof code === "string" ? code : "";
}

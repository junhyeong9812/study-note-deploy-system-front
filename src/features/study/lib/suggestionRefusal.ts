/** 채점 제안을 받지 못한 까닭 — 단계 학습과 오늘의 복습이 함께 쓴다. 브라우저에서만 부른다 */
import { isLoggedOut, latestKnownAccount, refreshAccount, type Account } from "@/shared/lib/account";

/** 로그인하지 않았다 — backend 의 낱말. 화면이 이미 알아 청하지 않은 때에도 쓴다 */
export const LOGIN_REQUIRED = "login_required";
/** 로그인한 채 보던 화면의 세션이 끝났다 — backend 의 낱말이 아니라 `suggestionRefusalOf` 가 가른 것 */
const SESSION_ENDED = "session_ended";
/** 로그인해 있지 않고 이 답이 지금 확정할 것이 아니다 — 세션이 끝났는지, 로그인하지 않은 방문자가 다른 탭에서 확정했는지 모른다 */
const ANSWER_UNAVAILABLE = "answer_unavailable";

const FAILED_NOTICE = "Claude 의 제안을 받지 못했습니다 — 요소마다 직접 골라 확정해 주세요.";
/** 까닭의 낱말 → 확정 칸에 보일 글. 없는 낱말은 `FAILED_NOTICE` · 빈 글은 로그인 안내(`LoginForClaude`)가 까닭을 말한다 */
const REFUSAL_NOTICES: Record<string, string> = {
  [LOGIN_REQUIRED]: "",
  [SESSION_ENDED]: "로그인이 풀려 이 답을 이어 갈 수 없습니다. 다시 로그인한 뒤 확정해 주세요.",
  [ANSWER_UNAVAILABLE]: "이 화면에서는 이 답을 이어 갈 수 없습니다. 로그인하고 쓰던 답이면 다시 로그인한 뒤 확정해 주세요.",
  daily_limit: "오늘 받을 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  daily_limit_all: "오늘 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  limit_reached: "지금 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.",
  busy: "지금 Claude 가 다른 답을 살피는 중이라 제안을 받지 못했습니다. 스스로 채점하거나, 잠시 뒤 이 화면을 다시 열어 주세요.",
};

export const suggestionRefusalNotice = (refusal: string): string =>
  Object.hasOwn(REFUSAL_NOTICES, refusal) ? REFUSAL_NOTICES[refusal] : FAILED_NOTICE;

/** 뒤에 로그인한 것을 알면 한 번 더 청할 까닭인가 — 세션이 끝난 것(`SESSION_ENDED`)은 저절로 다시 청하지 않는다 */
export const mayAskAfterLogin = (refusal: string | null): boolean => refusal === LOGIN_REQUIRED || refusal === ANSWER_UNAVAILABLE;

/** 로그인하면 풀리는 까닭인가 */
export const needsLogin = (refusal: string): boolean => refusal === SESSION_ENDED || mayAskAfterLogin(refusal);

/** 거절의 응답 → 까닭의 낱말. `account` 는 청할 때 알던 로그인 상태.
 *  세션이 청하기 전에 끝났으면 backend 가 모르는 방문자로 보아 409 `not_current`, 기다리는 사이 끝났으면 403 으로 답한다 — 로그인 상태를 다시 물어 가른다.
 *  풀렸다고 말하는 것은 로그인해 있던 것을 알았고 지금은 아닌 것을 확인한 때뿐이다 */
export async function suggestionRefusalOf(status: number, envelope: unknown, account: Account | null | undefined): Promise<string> {
  const code = (envelope as { error?: { code?: unknown } } | null)?.error?.code;
  const loginRequired = code === LOGIN_REQUIRED;
  if (loginRequired || (status === 409 && code === "not_current")) {
    const wasMember = account?.kind === "member" || latestKnownAccount()?.kind === "member";   // 청한 뒤에 머리띠가 알았을 수 있다
    const current = await refreshAccount();   // 머리띠가 로그인했다고 보이고 있을 수 있고, 그 사이 로그인했을 수도 있다
    if (isLoggedOut(current)) {
      if (wasMember) return SESSION_ENDED;
      return loginRequired || current?.kind === "off" ? LOGIN_REQUIRED : ANSWER_UNAVAILABLE;
    }
  }
  return typeof code === "string" ? code : "";
}

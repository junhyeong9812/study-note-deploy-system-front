/** 깃 저장의 낱말마다 고정 문구 — GitHub 의 글이나 모르는 낱말은 화면에 그리지 않는다 */
import type { GitRecordLink } from "./gitRecord";

const SAVE_AGAIN = "잠시 뒤 '지금 저장'을 다시 눌러 주세요.";

/** 저장하지 못한 까닭과 할 일 */
const SAVE_FAILURE_TEXTS = new Map<string, string>([
  ["github_unavailable", `GitHub 에서 답을 받지 못해 저장하지 못했습니다. ${SAVE_AGAIN}`],
  ["rate_limited", "GitHub 이 정한 요청 수를 넘어 저장하지 못했습니다. 한 시간쯤 뒤 '지금 저장'을 다시 눌러 주세요."],
  ["content_unavailable", `사이트가 노트를 읽지 못해 저장하지 못했습니다. ${SAVE_AGAIN}`],
  ["storage_unavailable", `사이트가 학습 기록을 읽거나 쓰지 못해 저장하지 못했습니다. ${SAVE_AGAIN}`],
  ["internal", `사이트 쪽 문제로 저장하지 못했습니다. ${SAVE_AGAIN}`],
  ["branch_moved", `저장하는 동안 저장소에 다른 커밋이 올라와 저장하지 못했습니다. ${SAVE_AGAIN}`],
  ["app_misconfigured", "사이트 쪽의 GitHub 설정이 잘못되어 저장하지 못했습니다. 사이트에서 고칠 때까지는 저장되지 않습니다."],
  ["rejected", "GitHub 이 저장을 거절했습니다. 저장소의 설정을 확인한 뒤 '지금 저장'을 다시 눌러 주세요."],
  ["timed_out", `시간이 너무 오래 걸려 저장을 끝내지 못했습니다. ${SAVE_AGAIN}`],
  ["interrupted", `저장하는 도중에 끊겨 끝났는지 확인하지 못했습니다. ${SAVE_AGAIN}`],
  ["installation_gone", "GitHub 에서 이 사이트의 App 설치가 지워졌거나 멈춰 있습니다. App 을 다시 설치하거나 멈춤을 푼 뒤 다시 연결해 주세요."],
  ["repository_gone", "저장소가 지워졌거나, 보관되었거나, App 이 쓸 수 있는 저장소에서 빠졌습니다. 저장소를 다시 고른 뒤 연결해 주세요."],
  ["permission_missing", "이 사이트의 App 에 파일을 쓸 권한이 없습니다. GitHub 에서 권한을 허락한 뒤 다시 연결해 주세요."],
  ["became_public", "비공개로 연결한 저장소가 공개로 바뀌어 더 올리지 않습니다. 이미 올린 답과 그 이력은 누구나 볼 수 있습니다. 저장소를 비공개로 되돌린 뒤 '지금 저장'을 누르거나, 공개로 두려면 다시 연결해 주세요."],
  ["branch_protected", "저장소의 기본 브랜치에 바로 쓸 수 없게 되어 있습니다(브랜치 보호나 서명 규칙). 규칙을 바꾼 뒤 '지금 저장'을 눌러 주세요."],
  ["path_conflict", "저장소의 study-record 자리에 이름이 겹치는 다른 것이 있어 쓰지 못했습니다. 그것을 옮기거나 지운 뒤 '지금 저장'을 눌러 주세요."],
  ["too_large", "올릴 기록이 한 번에 올릴 수 있는 크기를 넘었습니다. 사이트의 기록은 그대로입니다. 아래 '저장하는 정보와 지우는 법'에 있는 이슈로 알려 주세요."],
  ["tree_too_large", "저장소에 파일이 너무 많아 바뀐 것을 견줄 수 없습니다. 연결을 끊고, 기록만 담을 새 저장소를 만들어 연결해 주세요."],
]);
export const saveFailureText = (reason: string) => SAVE_FAILURE_TEXTS.get(reason) ?? "저장하지 못했습니다.";

/** 다시 연결해야 풀리는 까닭 */
export const RELINK_REASONS = ["became_public", "installation_gone", "repository_gone", "permission_missing"];

const CHECK_AGAIN = "'연결 확인'을 다시 눌러 주세요.";
const TOO_MANY_REPOSITORIES = `저장소를 하나만 고르도록 GitHub 에서 바꾼 뒤 ${CHECK_AGAIN}`;
/** 확인 · 연결 · 저장 · 끊기를 하지 않은 까닭 */
const REFUSAL_TEXTS = new Map<string, string>([
  ["account_mismatch", "로그인한 GitHub 계정의 저장소인지 확인하지 못했습니다. GitHub 이름을 바꿨다면 로그아웃한 뒤 다시 로그인해 주세요. 조직이나 다른 사람의 저장소는 연결할 수 없습니다."],
  ["not_installed", `아직 GitHub 에서 저장소를 고르지 않았습니다. 'GitHub 에서 저장소 고르기'를 마친 뒤 ${CHECK_AGAIN}`],
  ["installation_suspended", `GitHub 에서 이 사이트의 App 이 멈춰 있습니다. GitHub 설정에서 멈춤을 푼 뒤 ${CHECK_AGAIN}`],
  ["permission_missing", `이 사이트의 App 에 파일을 쓸 권한이 없습니다. GitHub 에서 권한을 허락한 뒤 ${CHECK_AGAIN}`],
  ["all_repositories", `모든 저장소가 골라져 있습니다. ${TOO_MANY_REPOSITORIES}`],
  ["no_repository", `고른 저장소가 없습니다. GitHub 에서 저장소를 하나 고른 뒤 ${CHECK_AGAIN}`],
  ["too_many_repositories", `저장소가 둘 이상 골라져 있습니다. ${TOO_MANY_REPOSITORIES}`],
  ["repository_archived", `보관되었거나 쓸 수 없게 된 저장소입니다. 다른 저장소를 고른 뒤 ${CHECK_AGAIN}`],
  ["repository_changed", `그 사이 GitHub 에서 고른 저장소가 바뀌어 연결하지 않았습니다. ${CHECK_AGAIN}`],
  ["repository_public", `그 사이 저장소가 공개로 바뀌어 연결하지 않았습니다. ${CHECK_AGAIN}`],
  ["link_changed", "그 사이 다른 창에서 연결이 바뀌어 처리하지 않았습니다. 지금의 상태를 확인해 주세요."],
  ["storage_unavailable", "사이트의 데이터베이스에 문제가 있어 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요."],
  ["github_unavailable", "GitHub 에서 답을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요."],
  ["git_record_misconfigured", "사이트 쪽의 GitHub 설정이 잘못되어 지금은 연결할 수 없습니다."],
  ["too_many_requests", "너무 자주 눌렀습니다. 1분쯤 뒤 다시 시도해 주세요."],
  ["not_linked", "연결된 저장소가 없어 저장하지 않았습니다."],
  ["saving", "이미 저장하는 중입니다."],
  ["too_soon", "저장은 5분에 한 번 할 수 있습니다. 잠시 뒤 다시 눌러 주세요."],
  ["busy", "지금 다른 저장이 많아 시작하지 못했습니다. 잠시 뒤 다시 눌러 주세요."],
]);
export const refusalText = (code: string) => REFUSAL_TEXTS.get(code) ?? "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
export const saveRefusalText = (code: string) => REFUSAL_TEXTS.get(code) ?? "저장하지 못했습니다.";

/** 409 `saving` 뒤 다시 읽으니 저장 중이 아닐 때 — 그 저장은 이미 끝났다 */
export const OTHER_SAVE_FINISHED_TEXT = "다른 저장이 먼저 시작되어 이번에는 저장하지 않았습니다.";

/** 화면이 옛것이라는 뜻의 거절 — 상태를 다시 읽는다 */
export const STALE_SCREEN_REFUSALS = ["not_linked", "saving", "too_soon", "link_changed"];

const KOREAN_TIME = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });
/** "2026-12-26 05:00" — 저장소의 파일과 같은 한국 시간 */
export const koreanTime = (time: string) => KOREAN_TIME.format(new Date(time));

/** 마지막 저장의 상태 한 줄("나" 탭) */
export function lastSaveLine(link: GitRecordLink): string {
  if (link.saving) return "저장하는 중입니다.";
  const lastSuccess = link.lastSuccessAt === null ? "아직 저장한 적이 없습니다." : `마지막 저장: ${koreanTime(link.lastSuccessAt)}`;
  if (link.state === "stopped") return `저장이 멈췄습니다. ${lastSuccess}`;
  return link.reason === null ? lastSuccess : `저장하지 못했습니다. ${lastSuccess}`;
}

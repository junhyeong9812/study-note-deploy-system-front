/** 이 브라우저의 로그인 상태 — 머리띠와 푸터가 함께 쓴다. 브라우저에서만 부른다 */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";

/** 기능이 꺼짐 · 로그인 전(`applicationsOpen` = 가입 신청을 받는 중 — 없으면 받지 않는 것) · 로그인함(`login` 은 GitHub 의 이름 — 모르면 null) */
export type Account = { kind: "off" } | { kind: "anonymous"; applicationsOpen?: boolean } | { kind: "member"; login: string | null };

/** 로그인하지 않은 것을 안다 — 꺼진 기능도 같다. 모르는 때(받기 전 · 확인하지 못함)는 거짓 */
export const isLoggedOut = (account: Account | null | undefined): boolean => account?.kind === "anonymous" || account?.kind === "off";

/** 이 경로가 없는 옛 backend 의 답인가 — 옛 backend 는 없는 경로를 404 가 아니라 500 `internal` 로 답하고 `detail` 에 예외의 이름을 싣는다.
 *  다른 500 은 지금 backend 의 장애일 수 있어 꺼짐으로 보지 않는다(계정의 기록을 이 브라우저의 것이라고 말하게 된다) */
function isMissingRoute(status: number, body: unknown): boolean {
  const detail = (body as { error?: { detail?: unknown } } | null)?.error?.detail;
  return status === 404 || (status === 500 && detail === "NoResourceFoundException");
}

/** 로그인 상태를 묻는다 — 머리띠와 "내 기록 지우기"가 함께 쓴다. 확인하지 못하면(실패 · 꼴이 틀린 답) null(던지지 않는다).
 *  이 경로가 없는 옛 backend(front 가 먼저 나갔거나 backend 만 되돌린 때)는 꺼진 것과 같다 */
export async function loadAccount(init?: RequestInit): Promise<Account | null> {
  try {
    const { status, body } = await callQuizRoute("/api/account/me", init);
    if (isMissingRoute(status, body)) return { kind: "off" };
    const envelope = body as { success?: boolean; data?: { available?: unknown; logged_in?: unknown; login?: unknown; applications_open?: unknown } } | null;
    const data = envelope?.data;
    if (status !== 200 || envelope?.success !== true || typeof data?.available !== "boolean" || typeof data.logged_in !== "boolean") return null;
    if (!data.available) return { kind: "off" };
    if (data.logged_in) return { kind: "member", login: typeof data.login === "string" ? data.login : null };
    return { kind: "anonymous", applicationsOpen: data.applications_open === true };   // 칸이 없는 옛 backend 는 신청을 받지 않는다
  } catch {
    return null;
  }
}

/** 탈퇴의 결과 — 지워짐 · 로그인되어 있지 않음 · 확인을 연 때와 다른 계정 · 로그인 상태를 몰라 보내지 않음 · 지우지 않음 · 지워졌는지 모름 */
export type WithdrawalResult = "withdrawn" | "login_required" | "account_changed" | "account_unknown" | "refused" | "unconfirmed";

/** 탈퇴의 물음 하나(상태 · 탈퇴)를 기다리는 시간 — 기다리는 동안 모달을 닫을 수 없으므로 반드시 끝나야 한다. 중계의 기한(10초)보다 길어 중계의 답이 먼저 온다 */
export const WITHDRAWAL_STEP_TIMEOUT_MS = 15_000;

/** 탈퇴 — `askedLogin` 은 확인에 보인 GitHub 이름. 보내기 전에 로그인 상태를 다시 물어 다른 계정이면 보내지 않는다(확인을 연 뒤 다른 탭에서 바꿨을 수 있고, 되돌릴 수 없다).
 *  물은 뒤 보내기까지의 틈은 backend 가 막는다 — 몸의 `login` 이 세션의 계정과 다르면 지우지 않고 409 로 답한다.
 *  상태를 알리지는 않는다 — 알리면 확인을 그린 화면이 바뀌어 결과를 보일 자리가 없어질 수 있다. 던지지 않는다 */
export async function withdrawAccount(askedLogin: string | null): Promise<WithdrawalResult> {
  let sent = false;
  try {
    // 기한도 try 안에서 만든다 — AbortSignal.timeout 이 없는 옛 브라우저에서는 여기서 던진다
    const account = await loadAccount({ signal: AbortSignal.timeout(WITHDRAWAL_STEP_TIMEOUT_MS) });
    if (account === null) return "account_unknown";
    if (account.kind !== "member") return "login_required";
    if (account.login !== askedLogin) return "account_changed";
    const signal = AbortSignal.timeout(WITHDRAWAL_STEP_TIMEOUT_MS);
    sent = true;
    const { status, body } = await callQuizRoute("/api/account/withdraw", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "withdraw", login: askedLogin }), signal,
    });
    const envelope = body as { success?: unknown; data?: { withdrawn?: unknown }; error?: { code?: unknown } } | null;
    if (status === 200) return envelope?.success === true && envelope.data?.withdrawn === true ? "withdrawn" : "unconfirmed";
    if (status === 401) return "login_required";
    if (status === 409 && envelope?.error?.code === "account_changed") return "account_changed";
    // 지우지 않은 것이 분명한 답만 — 중계의 기한 초과나 엣지의 5xx 는 backend 가 이미 지웠을 수 있다
    if (status < 500 || isMissingRoute(status, body) || envelope?.error?.code === "storage_unavailable") return "refused";
    return "unconfirmed";
  } catch {
    return sent ? "unconfirmed" : "account_unknown";
  }
}

/** 마지막으로 받은 상태 — 머리띠와 푸터가 함께 읽는다(쪽을 옮겨 머리띠가 다시 마운트돼도 새 답이 오기 전에 이것을 쓴다). 받기 전은 undefined · 확인하지 못함은 null */
let latestAccount: Account | null | undefined;
const listeners = new Set<() => void>();
/** 마지막으로 보낸 물음의 차례 — 늦게 온 앞의 답이 뒤의 답을 덮지 않게 */
let latestRequest = 0;

/** 받은 상태를 알린다 — 듣는 쪽이 늦게 마운트돼도 마지막 값을 본다 */
export function announceAccount(account: Account | null | undefined): void {
  latestRequest += 1;   // 떠 있던 물음의 답은 버린다
  latestAccount = account;
  for (const listener of listeners) listener();
}

/** 상태를 물어 알리고 그 답을 돌려준다 — 그 사이 더 새 물음이 나갔으면 알리지는 않는다 */
export async function refreshAccount(): Promise<Account | null> {
  latestRequest += 1;
  const thisRequest = latestRequest;
  const account = await loadAccount();
  if (thisRequest === latestRequest) announceAccount(account);
  return account;
}

/** 마지막으로 알려진 상태 — 기다린 뒤 지금의 값을 볼 때(그리는 데에는 `useLatestAccount`) */
export const latestKnownAccount = (): Account | null | undefined => latestAccount;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 마지막으로 알려진 상태 — 서버 렌더에서는 undefined(받기 전) */
export function useLatestAccount(): Account | null | undefined {
  return useSyncExternalStore(subscribe, () => latestAccount, () => undefined);
}

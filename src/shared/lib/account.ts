/** 이 브라우저의 로그인 상태 — 머리띠와 푸터가 함께 쓴다. 브라우저에서만 부른다 */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";

/** 기능이 꺼짐 · 로그인 전 · 로그인함(`login` 은 GitHub 의 이름 — 모르면 null) */
export type Account = { kind: "off" } | { kind: "anonymous" } | { kind: "member"; login: string | null };

/** 이 경로가 없는 옛 backend 의 답인가 — 옛 backend 는 없는 경로를 404 가 아니라 500 `internal` 로 답하고 `detail` 에 예외의 이름을 싣는다.
 *  다른 500 은 지금 backend 의 장애일 수 있어 꺼짐으로 보지 않는다(계정의 기록을 이 브라우저의 것이라고 말하게 된다) */
function isMissingRoute(status: number, body: unknown): boolean {
  const detail = (body as { error?: { detail?: unknown } } | null)?.error?.detail;
  return status === 404 || (status === 500 && detail === "NoResourceFoundException");
}

/** 로그인 상태를 묻는다 — 머리띠와 "내 기록 지우기"가 함께 쓴다. 확인하지 못하면(실패 · 꼴이 틀린 답) null(던지지 않는다).
 *  이 경로가 없는 옛 backend(front 가 먼저 나갔거나 backend 만 되돌린 때)는 꺼진 것과 같다 */
export async function loadAccount(): Promise<Account | null> {
  try {
    const { status, body } = await callQuizRoute("/api/account/me");
    if (isMissingRoute(status, body)) return { kind: "off" };
    const envelope = body as { success?: boolean; data?: { available?: unknown; logged_in?: unknown; login?: unknown } } | null;
    const data = envelope?.data;
    if (status !== 200 || envelope?.success !== true || typeof data?.available !== "boolean" || typeof data.logged_in !== "boolean") return null;
    if (!data.available) return { kind: "off" };
    return data.logged_in ? { kind: "member", login: typeof data.login === "string" ? data.login : null } : { kind: "anonymous" };
  } catch {
    return null;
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

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 마지막으로 알려진 상태 — 서버 렌더에서는 undefined(받기 전) */
export function useLatestAccount(): Account | null | undefined {
  return useSyncExternalStore(subscribe, () => latestAccount, () => undefined);
}

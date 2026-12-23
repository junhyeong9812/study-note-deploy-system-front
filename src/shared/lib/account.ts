/** 이 브라우저의 로그인 상태 — 머리띠와 푸터가 함께 쓴다. 브라우저에서만 부른다 */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";

/** 기능이 꺼짐 · 로그인 전 · 로그인함(`login` 은 GitHub 의 이름 — 모르면 null) */
export type Account = { kind: "off" } | { kind: "anonymous" } | { kind: "member"; login: string | null };

/** 로그인 상태를 묻는다 — 머리띠와 "내 기록 지우기"가 함께 쓴다. 확인하지 못하면(실패 · 꼴이 틀린 답) null(던지지 않는다).
 *  404 는 로그인을 모르는 옛 backend 다 — 꺼진 것과 같다 */
export async function loadAccount(): Promise<Account | null> {
  try {
    const { status, body } = await callQuizRoute("/api/account/me");
    if (status === 404) return { kind: "off" };
    const envelope = body as { success?: boolean; data?: { available?: unknown; logged_in?: unknown; login?: unknown } } | null;
    const data = envelope?.data;
    if (status !== 200 || envelope?.success !== true || typeof data?.available !== "boolean" || typeof data.logged_in !== "boolean") return null;
    if (!data.available) return { kind: "off" };
    return data.logged_in ? { kind: "member", login: typeof data.login === "string" ? data.login : null } : { kind: "anonymous" };
  } catch {
    return null;
  }
}

/** 마지막으로 받은 상태 — 머리띠가 받은 답을 푸터가 다시 부르지 않고 쓴다. 받기 전 · 확인하지 못함은 null */
let latestAccount: Account | null = null;
const listeners = new Set<() => void>();

/** 받은 상태를 알린다 — 듣는 쪽이 늦게 마운트돼도 마지막 값을 본다 */
export function announceAccount(account: Account | null): void {
  latestAccount = account;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 마지막으로 알려진 상태 — 서버 렌더에서는 null */
export function useLatestAccount(): Account | null {
  return useSyncExternalStore(subscribe, () => latestAccount, () => null);
}

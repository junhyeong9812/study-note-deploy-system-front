/** 머리띠의 "복습 N" — 오늘 끝나지 않은(state 가 DONE 이 아닌) 복습 항목의 수. 복습 화면 · 홈과 같은 front `GET /api/review/today` 에서 센다.
 *  브라우저에서 부른다(front 의 중계) — 서버 쪽 모듈(`loadReviewToday.ts`)을 끌어오지 않는다. 수만 쥔다(질문 글 · 내 답 · 정답은 쥐지 않는다). */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { reviewTodayOf, type ReviewTodayData } from "@/features/review/lib/reviewToday";

/** 오늘 끝나지 않은(state 가 DONE 이 아닌) 항목의 수 */
export function unfinishedReviewCount(today: ReviewTodayData): number {
  return today.items.filter((item) => item.state !== "DONE").length;
}

/** 오늘 끝나지 않은 항목의 수 — 실패 · 성공이 아닌 봉투 · 꼴이 틀린 답은 null(던지지 않는다) */
export async function loadReviewTodayCount(): Promise<number | null> {
  try {
    const { status, body } = await callQuizRoute("/api/review/today");
    const envelope = body as { success?: boolean; data?: unknown } | null;
    if (status !== 200 || envelope?.success !== true) return null;
    const today = reviewTodayOf(envelope.data);
    return today === null ? null : unfinishedReviewCount(today);
  } catch {
    return null;
  }
}

/** 쥔 수 — 머리띠는 쪽마다 다시 마운트된다. 마지막으로 받은 수를 60초 쥐어 그 안의 마운트는 부르지 않는다(실패는 쥐지 않는다).
 *  이 탭의 메모리에만 둔다 — 쪽을 새로 읽으면 다시 부른다. 복습을 내면 그 응답의 수로 바꾼다(`announceReviewTodayChanged`). */
export const REVIEW_COUNT_CACHE_MILLISECONDS = 60_000;
let keptCount: { savedAt: number; count: number } | null = null;

export function cachedReviewTodayCount(): number | null {
  if (keptCount === null) return null;
  const age = Date.now() - keptCount.savedAt;
  return age < 0 || age >= REVIEW_COUNT_CACHE_MILLISECONDS ? null : keptCount.count;
}

export function keepReviewTodayCount(count: number | null): void {
  if (count !== null) keptCount = { savedAt: Date.now(), count };
}

export function forgetReviewTodayCount(): void {
  keptCount = null;
}

/** 머리띠가 보이는 수 — 홈의 할 일이 다시 부르지 않고 나눠 쓴다(머리띠와 홈이 다른 수를 말하지 않게). 받기 전은 undefined · 받지 못했으면 null */
export type SharedReviewCount = number | null | undefined;
let sharedCount: SharedReviewCount;
const countListeners = new Set<() => void>();

export function shareReviewTodayCount(count: SharedReviewCount): void {
  sharedCount = count;
  for (const listener of countListeners) listener();
}

function subscribeToCount(listener: () => void): () => void {
  countListeners.add(listener);
  return () => { countListeners.delete(listener); };
}

export function useSharedReviewTodayCount(): SharedReviewCount {
  return useSyncExternalStore(subscribeToCount, () => sharedCount, () => undefined);
}

/** 복습 화면이 새 목록을 받았을 때(POST 성공 · 409 뒤 다시 받기) window 에 내는 사건 — `detail` 은 그 목록의 끝나지 않은 항목 수.
 *  쥔 수를 그 수로 바꾸고 머리띠가 듣고 바로 그린다(GET 을 더 부르지 않는다) */
export const REVIEW_TODAY_CHANGED_EVENT = "review-today-changed";

export function announceReviewTodayChanged(today: ReviewTodayData): void {
  const count = unfinishedReviewCount(today);
  keepReviewTodayCount(count);
  window.dispatchEvent(new CustomEvent<number>(REVIEW_TODAY_CHANGED_EVENT, { detail: count }));
}

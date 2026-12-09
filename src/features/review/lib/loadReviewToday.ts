import { backendGet, type BackendGetOptions } from "@/shared/api/backend";
import { reviewTodayOf, type ReviewTodayData } from "@/features/review/lib/reviewToday";

/* 서버에서만 — 꼴의 검사 · 상태로 거르기(`reviewToday.ts`)는 화면(클라이언트)도 쓰므로 backend 호출을 그 파일에 두지 않는다 */

/** 쪽 `/review` 의 오늘의 복습 — `options.cookie`(방문자 쿠키)가 있으면 싣는다. 상태로 걸러 돌려준다.
 *  `backendGet` 의 실패를 그대로 던진다. 꼴이 틀린 답은 null */
export async function loadReviewToday(requestId: string, options: BackendGetOptions = {}): Promise<ReviewTodayData | null> {
  return reviewTodayOf(await backendGet<unknown>("/api/review/today", requestId, options));
}

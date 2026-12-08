"use client";
import type { ReviewTodayData } from "@/features/review/lib/reviewToday";

/** 오늘의 복습 화면(`/review`) — 문제 하나씩. `initialData` 는 서버가 받은 오늘의 복습(상태로 거른 것) · 받지 못했으면 null.
 *  껍데기(테스트 워커 — 컴파일용): 아직 아무것도 그리지 않는다. 구현 워커가 채운다. */
export interface ReviewTodayViewProps {
  initialData: ReviewTodayData | null;
}

export default function ReviewTodayView(_props: ReviewTodayViewProps) {
  return null;
}

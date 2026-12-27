"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import {
  REVIEW_TODAY_CHANGED_EVENT, cachedReviewTodayCount, forgetReviewTodayCount, keepReviewTodayCount, loadReviewTodayCount, shareReviewTodayCount,
} from "@/features/review/lib/reviewTodayCount";

/** 99 를 넘으면 "99+" */
const MAX_SHOWN_COUNT = 99;

/** 머리띠의 "복습" 링크(→ /review) — 오늘 끝나지 않은 복습이 있으면 "복습 3". 0 · 응답 전 · 실패 · 꼴이 틀린 답이면 글자만.
 *  서버 렌더에는 글자만 있다: 마운트 뒤 브라우저가 `/api/review/today` 를 한 번 부르고(60초 안에 쥔 수가 있으면 그것을 쓴다),
 *  복습 화면이 새 목록을 받으면(사건) 그 수로 바로 바꾼다(다시 부르지 않는다). 푸터에서 퀴즈 기록을 지우면 쥔 수를 버리고 바로 비운다. 보이는 수는 홈과 나눠 쓴다. */
export default function HeaderReviewLink({ className }: { className?: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    // 사건의 수가 먼저 오면 늦게 온 처음 조회의 답이 덮지 않게 — 마지막 것만 쓴다
    let latestLoad = 0;
    const show = (next: number | null) => {
      setCount(next);
      shareReviewTodayCount(next);
    };
    const load = () => {
      const thisLoad = ++latestLoad;
      shareReviewTodayCount(undefined);
      void loadReviewTodayCount().then((loaded) => {
        if (thisLoad !== latestLoad) return;
        keepReviewTodayCount(loaded);
        show(loaded);
      });
    };
    const showAnnounced = (event: Event) => {
      const announced = (event as CustomEvent<unknown>).detail;
      if (!Number.isInteger(announced) || (announced as number) < 0) return;
      latestLoad++;
      show(announced as number);
    };
    const clear = () => {
      latestLoad++;
      forgetReviewTodayCount();
      show(0);
    };
    const cached = cachedReviewTodayCount();
    if (cached === null) load();
    else show(cached);
    window.addEventListener(REVIEW_TODAY_CHANGED_EVENT, showAnnounced);
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, clear);
    return () => {
      latestLoad = -1;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, clear);
      window.removeEventListener(REVIEW_TODAY_CHANGED_EVENT, showAnnounced);
    };
  }, []);

  const shownCount = count === null || count === 0 ? null : count > MAX_SHOWN_COUNT ? `${MAX_SHOWN_COUNT}+` : String(count);
  // 오늘 할 것이 있으면 수 앞에 주황 칸을 그린다(css — data-due). 뜻은 글자가 말한다
  return <Link href="/review" className={className} data-due={shownCount === null ? undefined : ""}>{shownCount === null ? "복습" : `복습 ${shownCount}`}</Link>;
}

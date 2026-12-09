"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  REVIEW_TODAY_CHANGED_EVENT, cachedReviewTodayCount, forgetReviewTodayCount, keepReviewTodayCount, loadReviewTodayCount,
} from "@/features/review/lib/reviewTodayCount";

/** 99 를 넘으면 "99+" */
const MAX_SHOWN_COUNT = 99;

/** 머리띠의 "복습" 링크(→ /review) — 오늘 끝나지 않은 복습이 있으면 "복습 3". 0 · 응답 전 · 실패 · 꼴이 틀린 답이면 글자만.
 *  서버 렌더에는 글자만 있다: 마운트 뒤 브라우저가 `/api/review/today` 를 한 번 부르고(60초 안에 쥔 수가 있으면 그것을 쓴다),
 *  복습 화면에서 복습을 내면(사건) 쥔 수를 버리고 다시 부른다. */
export default function HeaderReviewLink({ className }: { className?: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    // 사건으로 다시 부르면 늦게 온 앞의 답이 뒤의 답을 덮지 않게 — 마지막 조회의 답만 쓰고 쥔다
    let latestLoad = 0;
    const load = () => {
      const thisLoad = ++latestLoad;
      void loadReviewTodayCount().then((loaded) => {
        if (thisLoad !== latestLoad) return;
        keepReviewTodayCount(loaded);
        setCount(loaded);
      });
    };
    const reloadAfterChange = () => {
      forgetReviewTodayCount();
      load();
    };
    const cached = cachedReviewTodayCount();
    if (cached === null) load();
    else setCount(cached);
    window.addEventListener(REVIEW_TODAY_CHANGED_EVENT, reloadAfterChange);
    return () => {
      latestLoad = -1;
      window.removeEventListener(REVIEW_TODAY_CHANGED_EVENT, reloadAfterChange);
    };
  }, []);

  const shownCount = count === null || count === 0 ? null : count > MAX_SHOWN_COUNT ? `${MAX_SHOWN_COUNT}+` : String(count);
  return <Link href="/review" className={className}>{shownCount === null ? "복습" : `복습 ${shownCount}`}</Link>;
}

"use client";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import styles from "./TodayReview.module.css";

interface ReviewItem { topic: string; number: number }
interface ReviewData {
  progress: "none" | "loaded" | "unavailable";
  items: ReviewItem[];
  truncated: boolean;
  missing_topics: number;
  unsplittable_topics: number;
  missing_questions: number;
}

/** 불러오는 중 · 그리지 않음(기록 없는 방문자 · 방금 지운 기록) · 불러오지 못함 · 목록 */
type ReviewView = { kind: "loading" } | { kind: "hidden" } | { kind: "failed" } | { kind: "loaded"; review: ReviewData };

/** backend 의 봉투에서 복습 목록을 꺼낸다 — 성공 봉투가 아니거나 기록 저장소 장애(progress:unavailable)면 실패 */
function reviewView(status: number, body: unknown): ReviewView {
  const envelope = body as { success?: boolean; data?: ReviewData } | null;
  const review = envelope?.data;
  if (status !== 200 || envelope?.success !== true || !review || !Array.isArray(review.items)) return { kind: "failed" };
  if (review.progress === "none") return { kind: "hidden" };
  if (review.progress !== "loaded") return { kind: "failed" };
  return { kind: "loaded", review };
}

/** 주제마다 복습할 질문의 수 — 차례는 backend 가 준 목록에서 처음 나온 차례(복습일이 이른 것이 먼저) */
function questionCountsByTopic(items: ReviewItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
  return counts;
}

/** 첫 화면의 오늘 복습할 것 — 브라우저에서 front 의 `/api/quiz/review` 를 한 번 불러 그린다(방문자는 쿠키로만 정해진다).
 *  같은 화면의 푸터에서 퀴즈 기록을 지우면 사라진다. */
export default function TodayReview() {
  const [view, setView] = useState<ReviewView>({ kind: "loading" });
  const headingId = useId();

  useEffect(() => {
    let active = true;
    callQuizRoute("/api/quiz/review")
      .then(({ status, body }) => reviewView(status, body), () => ({ kind: "failed" }) as const)
      // 불러오는 사이에 기록을 지웠으면 지운 쪽이 이긴다
      .then((next) => { if (active) setView((current) => (current.kind === "hidden" ? current : next)); });
    const hide = () => setView({ kind: "hidden" });
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, hide);
    return () => {
      active = false;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, hide);
    };
  }, []);

  if (view.kind === "loading" || view.kind === "hidden") return null;

  return (
    <section aria-labelledby={headingId} className={styles.review}>
      <h2 id={headingId} className={styles.heading}>오늘 복습할 것</h2>
      {view.kind === "failed" ? (
        <p className={styles.quiet}>오늘 복습할 것을 불러오지 못했습니다. 잠시 뒤 다시 와 주세요.</p>
      ) : (
        <ReviewList review={view.review} />
      )}
    </section>
  );
}

function ReviewList({ review }: { review: ReviewData }) {
  const counts = questionCountsByTopic(review.items);
  const leftOut = review.missing_topics + review.unsplittable_topics + review.missing_questions > 0;
  return (
    <>
      {counts.size === 0 ? (
        <p className={styles.quiet}>오늘 복습할 것이 없습니다.</p>
      ) : (
        <ul className={styles.topics}>
          {[...counts].map(([topic, count]) => (
            <li key={topic} className={styles.topic}>
              {/* 변천사 편의 읽는 화면에는 퀴즈 창이 없다 — 단계 학습 화면으로 */}
              <Link href={topic.startsWith("history/") ? `/study/${topic}` : `/wiki/${topic}`}>{topic}</Link>
              <span className={styles.count}>복습할 질문 {count}개</span>
            </li>
          ))}
        </ul>
      )}
      {/* 오늘의 복습 화면(S4)으로 — 주제 링크들 뒤(키보드 차례가 주제부터) · 수는 이 목록의 질문 수 */}
      {review.items.length > 0 && <p className={styles.start}><Link href="/review" className={styles.startLink}>복습 시작 — 오늘 {review.items.length}개</Link></p>}
      {review.truncated && <p className={styles.quiet}>기록이 많아 최근 기록만으로 계산했습니다.</p>}
      {leftOut && <p className={styles.quiet}>내용이 바뀌어 목록에 넣지 못한 기록이 있습니다.</p>}
    </>
  );
}

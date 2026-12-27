"use client";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import { nameWithoutNumber } from "@/features/learning/lib/topicCell";
import { useSharedReviewTodayCount, type SharedReviewCount } from "@/features/review/lib/reviewTodayCount";
import button from "@/shared/ui/button.module.css";
import row from "@/shared/ui/taskRow.module.css";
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
export type ReviewView = { kind: "loading" } | { kind: "hidden" } | { kind: "failed" } | { kind: "loaded"; review: ReviewData };

/** 복습일이 된 질문의 수(하루 몫을 넘는 밀린 것까지) — 불러오지 못했으면 0 */
const dueCountOf = (view: ReviewView): number => (view.kind === "loaded" ? view.review.items.length : 0);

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

/** 처음부터 보이는 주제의 수 — 나머지는 접어 둔다(아래의 이어서 공부가 화면 밖으로 밀리지 않게) */
const SHOWN_TOPICS = 3;

/** 홈의 할 일 한 줄 — 오늘 복습할 것. 브라우저에서 front 의 `/api/quiz/review` 를 한 번 불러 그린다(방문자는 쿠키로만 정해진다).
 *  같은 화면의 푸터에서 퀴즈 기록을 지우면 사라진다. 목록은 복습일이 된 것 모두이고, 단추의 수는 하루 상한을 따르는 오늘 몫 — 머리띠가 받은 `/api/review/today` 의 수 — 이다.
 *  상태가 바뀌면 `onView` 로 알린다(맨 위의 문장이 이것을 보고 복습을 말한다 · 바뀌지 않는 함수를 준다).
 *  `reserveSpace` = 불러오는 동안 빈 줄을 두어 아래가 밀리지 않게 · `onlyWithItems` = 복습할 것이 있을 때만 그린다(기록이 없는 방문자의 화면) */
export default function TodayReview({ onView, reserveSpace = false, onlyWithItems = false }: {
  onView?: (view: ReviewView) => void;
  reserveSpace?: boolean;
  onlyWithItems?: boolean;
}) {
  const [view, setView] = useState<ReviewView>({ kind: "loading" });
  const todayCount = useSharedReviewTodayCount();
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

  useEffect(() => { onView?.(view); }, [onView, view]);

  if (view.kind === "loading") return reserveSpace ? <div className={`${row.row} ${styles.waiting}`} aria-hidden="true" /> : null;
  if (view.kind === "hidden" || (onlyWithItems && dueCountOf(view) === 0 && !todayCount)) return null;

  return (
    <section aria-labelledby={headingId} className={row.row}>
      <h2 id={headingId} className={row.label}>오늘 복습할 것</h2>
      {view.kind === "failed"
        ? <p className={styles.quiet}>오늘 복습할 것을 불러오지 못했습니다. 잠시 뒤 다시 와 주세요.</p>
        : <ReviewList review={view.review} todayCount={todayCount} />}
      {/* 오늘의 복습 화면으로 — 주제 링크들 뒤(키보드 차례가 주제부터) */}
      <ReviewLink todayCount={todayCount} dueCount={dueCountOf(view)} />
    </section>
  );
}

/** 오늘 몫이 남았을 때만 주된 단추다. 다 풀었으면 보기로, 수를 아직 모르거나 받지 못했으면 수를 말하지 않는다 */
function ReviewLink({ todayCount, dueCount }: { todayCount: SharedReviewCount; dueCount: number }) {
  if (todayCount) return <Link href="/review" className={`${button.primary} ${row.action}`}>{`복습 시작 — 오늘 ${todayCount}개`}</Link>;
  if (dueCount === 0) return null;
  return <Link href="/review" className={`${button.secondary} ${row.action}`}>{todayCount === 0 ? "오늘의 복습 보기" : "복습 시작"}</Link>;
}

/** 목록과 오늘 몫이 다를 때 그 까닭 — 같거나 수를 모르면 null */
function shareText(dueCount: number, todayCount: SharedReviewCount): string | null {
  if (typeof todayCount !== "number" || dueCount === 0) return null;
  if (todayCount === 0) return "오늘 몫으로 남은 복습은 없습니다. 아래는 복습일이 된 것 모두입니다.";
  return dueCount > todayCount ? `밀린 것까지 ${dueCount}개 가운데 오늘 남은 몫은 ${todayCount}개입니다.` : null;
}

function TopicItem({ topic, count }: { topic: string; count: number }) {
  return (
    <li>
      {/* 변천사 편의 읽는 화면에는 퀴즈 창이 없다 — 단계 학습 화면으로. 큰 이름은 아래 경로의 끝과 같은 말이라 읽지 않는다 */}
      <Link href={topic.startsWith("history/") ? `/study/${topic}` : `/wiki/${topic}`} prefetch={false} className={styles.topic}>
        <strong className={row.title} aria-hidden="true">{nameWithoutNumber(topic.split("/").pop() ?? topic)}</strong>
        <span>{topic}</span>
      </Link>{" "}
      <span className={styles.count}>복습할 질문 {count}개</span>
    </li>
  );
}

function ReviewList({ review, todayCount }: { review: ReviewData; todayCount: SharedReviewCount }) {
  const topics = [...questionCountsByTopic(review.items)];
  const folded = topics.slice(SHOWN_TOPICS);
  const leftOut = review.missing_topics + review.unsplittable_topics + review.missing_questions > 0;
  const share = shareText(review.items.length, todayCount);
  return (
    <div className={row.content}>
      {share !== null && <p className={`${styles.quiet} ${styles.share}`}>{share}</p>}
      {topics.length === 0
        ? <p className={styles.quiet}>{todayCount ? "시작하고 끝내지 않은 복습이 있습니다." : "오늘 복습할 것이 없습니다."}</p>
        : <ul className={styles.topics}>{topics.slice(0, SHOWN_TOPICS).map(([topic, count]) => <TopicItem key={topic} topic={topic} count={count} />)}</ul>}
      {folded.length > 0 && (
        <details className={styles.folded}>
          <summary>{`주제 ${folded.length}개 더 보기`}</summary>
          <ul className={styles.topics}>{folded.map(([topic, count]) => <TopicItem key={topic} topic={topic} count={count} />)}</ul>
        </details>
      )}
      {review.truncated && <p className={styles.quiet}>기록이 많아 최근 기록만으로 계산했습니다.</p>}
      {leftOut && <p className={styles.quiet}>내용이 바뀌어 목록에 넣지 못한 기록이 있습니다.</p>}
    </div>
  );
}

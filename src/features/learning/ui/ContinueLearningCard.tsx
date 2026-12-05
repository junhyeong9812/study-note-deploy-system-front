import Link from "next/link";
import { startingLink, type LearningPathsData } from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

/** 홈의 이어서 공부 카드 — "이어서 공부: <주제>"의 링크와 학습 경로 전체 보기. 기록이 있을 때(loaded)만 그린다 —
 *  가져오지 못함(null) · 기록 없음(none) · 기록을 읽지 못함(unavailable)이면 없고 홈의 나머지는 그대로다 */
export default function ContinueLearningCard({ data }: { data: LearningPathsData | null }) {
  if (data === null || data.progress !== "loaded") return null;
  const start = startingLink(data);
  return (
    <nav aria-label="이어서 공부" className={styles.homeCard}>
      {start && (
        <Link href={`/wiki/${start.topic.topic}`}>{start.text}</Link>
      )}
      <Link href="/learn">학습 경로 전체 보기</Link>
    </nav>
  );
}

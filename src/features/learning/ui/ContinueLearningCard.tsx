import Link from "next/link";
import { startingTopic, type LearningPathsData } from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

/** 홈의 이어서 공부 카드 — 이어서 공부(기록이 없으면 처음부터 시작)의 링크와 학습 경로 전체 보기.
 *  경로를 가져오지 못했거나(null) 기록을 읽지 못했으면(unavailable) 그리지 않는다 — 홈의 나머지는 그대로다 */
export default function ContinueLearningCard({ data }: { data: LearningPathsData | null }) {
  if (data === null || data.progress === "unavailable") return null;
  const start = startingTopic(data);
  return (
    <nav aria-label="이어서 공부" className={styles.homeCard}>
      {start && (
        <Link href={`/wiki/${start.topic.topic}`}>
          {`${start.kind === "resume" ? "이어서 공부" : "처음부터 시작"}: ${start.topic.name}`}
        </Link>
      )}
      <Link href="/learn">학습 경로 전체 보기</Link>
    </nav>
  );
}

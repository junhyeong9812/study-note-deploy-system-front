import Link from "next/link";
import type { TopicPlace } from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

/** cs 주제 화면의 경로 줄 — "<경로 이름> 경로의 N 번째 (전체 M)" · 차례의 바로 다음 주제(마지막이면 없음) · 경로 보기 */
export default function TopicPathLine({ place }: { place: TopicPlace }) {
  return (
    <nav aria-label="학습 경로" className={styles.topicLine}>
      <span>{`${place.pathName} 경로의 ${place.position} 번째 (전체 ${place.total})`}</span>
      {place.nextTopic && <Link href={`/wiki/${place.nextTopic.topic}`}>{`다음 주제: ${place.nextTopic.name}`}</Link>}
      <Link href={`/learn/${place.pathId}`}>경로 보기</Link>
    </nav>
  );
}

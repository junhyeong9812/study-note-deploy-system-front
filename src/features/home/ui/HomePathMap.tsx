import Link from "next/link";
import type { HomeStart } from "@/features/home/lib/homeLearning";
import type { LearningTopic } from "@/features/learning/lib/learningPaths";
import { pathMapCells } from "@/features/learning/lib/topicCell";
import PathMap, { PathMapLegend } from "@/features/learning/ui/PathMap";
import styles from "./HomePathMap.module.css";

/** 지금 경로의 지도 — 주제마다 번호 칸과 이름(폰은 번호 칸만 — 이름은 접근 이름으로 남는다). 경로 하나의 답을 받지 못했으면(`topics` null) 제목 줄만 */
export default function HomePathMap({ start, topics, firstVisit }: { start: HomeStart; topics: LearningTopic[] | null; firstVisit: boolean }) {
  const current = start.position === null ? null : topics?.[start.position - 1]?.topic ?? null;
  const cells = pathMapCells(topics ?? [], current, firstVisit ? "처음 볼 것" : "지금");
  return (
    <section aria-labelledby="home-path-heading" className={styles.path}>
      <div className={styles.head}>
        <h2 id="home-path-heading" className={styles.title}>{`${start.pathName} 경로 ${start.completed}/${start.total}`}</h2>
        <Link href={`/learn/${start.pathId}`} prefetch={false} className={styles.more}>경로 보기</Link>
        {/* 처음 온 사람에게는 위의 단추로 있다 */}
        {!firstVisit && <Link href="/learn" prefetch={false} className={styles.more}>학습 경로 전체 보기</Link>}
        <PathMapLegend cells={cells} className={styles.legend} />
      </div>
      {cells.length > 0 && <PathMap cells={cells} mostColumns={4} showsNow={!firstVisit} />}
    </section>
  );
}

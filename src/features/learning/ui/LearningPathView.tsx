import Link from "next/link";
import Header from "@/shared/ui/Header";
import button from "@/shared/ui/button.module.css";
import type { LearningPathData } from "@/features/learning/lib/learningPaths";
import { pathMapCells } from "@/features/learning/lib/topicCell";
import { LoadFailedNotice, ProgressBar, ProgressNotice } from "./LearningPathsView";
import PathMap, { PathMapLegend } from "./PathMap";
import styles from "./LearningPath.module.css";

/** `/learn/<경로 id>` — 경로 이름 · 진행 · 이어서 공부 · 주제의 지도(번호 목록). 차례는 잠그지 않는다 — 어느 주제든 링크다.
 *  다음 주제(backend 가 정한 첫 미완료 주제)의 줄에 `aria-current="step"`. 기록을 읽지 못했으면(unavailable) 다음이 어디인지 모른다 — 표시도 단추도 없다.
 *  `data` 가 null 이면 불러오지 못한 것 */
export default function LearningPathView({ data }: { data: LearningPathData | null }) {
  const completed = data ? data.topics.filter((topic) => topic.state === "completed").length : 0;
  const next = data && data.progress !== "unavailable" ? data.next_topic : null;
  const firstVisit = data?.progress === "none";
  const cells = data ? pathMapCells(data.topics, next?.topic ?? null, firstVisit ? "처음 볼 것" : "지금") : [];
  return (
    <div>
      <Header />
      <main className={styles.page}>
        <p className={styles.back}><Link href="/learn" prefetch={false}>← 학습 경로 전체</Link></p>
        {data === null ? (
          <>
            <h1 className={styles.title}>학습 경로</h1>
            <LoadFailedNotice />
          </>
        ) : (
          <>
            <div className={styles.pathHead}>
              <h1 className={styles.title}>{data.name}</h1>
              <div className={styles.pathProgress}>
                <ProgressBar name={data.name} completed={completed} total={data.topics.length} />
                <p className={styles.pathCount}>{`${data.topics.length} 가운데 ${completed}`}</p>
              </div>
              {next && (
                <Link href={`/wiki/${next.topic}`} prefetch={false} className={`${button.primary} ${styles.pathStart}`}>
                  {`${firstVisit ? "처음부터 시작" : "이어서 공부"}: ${next.name}`}
                </Link>
              )}
            </div>
            <ProgressNotice progress={data.progress} />
            <PathMapLegend cells={cells} className={styles.legend} />
            <PathMap cells={cells} mostColumns={3} withStates />
          </>
        )}
      </main>
    </div>
  );
}

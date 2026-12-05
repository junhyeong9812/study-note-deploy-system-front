import Link from "next/link";
import Header from "@/shared/ui/Header";
import type { LearningPathData, LearningTopic } from "@/features/learning/lib/learningPaths";
import { ProgressBar, ProgressNotice } from "./LearningPathsView";
import styles from "./LearningPath.module.css";

function stateText(topic: LearningTopic): string {
  switch (topic.state) {
    case "completed": return "끝냄";
    case "in_progress": return `진행 중 (${topic.questions_total} 가운데 ${topic.questions_correct} 맞음)`;
    case "no_quiz": return "퀴즈 없음";
    default: return "시작 전";
  }
}

/** `/learn/<경로 id>` — 경로 이름 · 진행 · 주제의 차례(번호 목록). 차례는 잠그지 않는다 — 어느 주제든 링크다.
 *  다음 주제(backend 가 정한 첫 미완료 주제)의 줄에 `aria-current="step"`. `data` 가 null 이면 불러오지 못한 것 */
export default function LearningPathView({ data }: { data: LearningPathData | null }) {
  const completed = data ? data.topics.filter((topic) => topic.state === "completed").length : 0;
  return (
    <div>
      <Header />
      <main className={styles.page}>
        <p className={styles.back}><Link href="/learn">← 학습 경로 전체</Link></p>
        {data === null ? (
          <>
            <h1 className={styles.title}>학습 경로</h1>
            <p className={styles.quiet}>지금은 이 경로를 불러올 수 없습니다. 잠시 뒤 다시 와 주세요.</p>
          </>
        ) : (
          <>
            <div className={styles.pathHead}>
              <h1 className={styles.title}>{data.name}</h1>
              <ProgressBar name={data.name} completed={completed} total={data.topics.length} />
              <p className={styles.count}>{`${data.topics.length} 가운데 ${completed}`}</p>
            </div>
            <ProgressNotice progress={data.progress} />
            <ol className={styles.topics}>
              {data.topics.map((topic) => (
                <li key={topic.topic} className={styles.topic}
                    aria-current={data.next_topic?.topic === topic.topic ? "step" : undefined}>
                  <span className={styles.topicRow}>
                    <Link href={`/wiki/${topic.topic}`}>{topic.name}</Link>
                    <span className={styles.state} data-state={topic.state}>{stateText(topic)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </main>
    </div>
  );
}

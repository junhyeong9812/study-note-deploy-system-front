import Link from "next/link";
import Header from "@/shared/ui/Header";
import {
  startingTopic, type LearningGroup, type LearningPathSummary, type LearningPathsData, type LearningProgress,
} from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

/** 진행 막대 — 끝낸 수 / 전체 수. 접근 이름 "<경로 이름> 진행" */
export function ProgressBar({ name, completed, total }: { name: string; completed: number; total: number }) {
  const percent = total > 0 ? Math.min(100, (completed / total) * 100) : 0;
  return (
    <div role="progressbar" aria-label={`${name} 진행`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}
         aria-valuetext={`${total} 가운데 ${completed}`} className={styles.bar}>
      <div className={styles.barFill} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** 진행 기록의 안내 — 읽지 못함(unavailable) · 기록 없음(none). 기록이 있으면 없다 */
export function ProgressNotice({ progress }: { progress: LearningProgress }) {
  if (progress === "unavailable") return <p role="status" className={styles.notice}>진행 기록을 읽지 못했습니다 — 경로만 보입니다.</p>;
  if (progress === "none") return <p role="status" className={styles.notice}>퀴즈에 답하면 여기에 진행이 쌓입니다.</p>;
  return null;
}

function PathCard({ path }: { path: LearningPathSummary }) {
  return (
    <li className={styles.card}>
      <h3 className={styles.cardTitle}><Link href={`/learn/${path.id}`}>{path.name}</Link></h3>
      <ProgressBar name={path.name} completed={path.topics_completed} total={path.topics_total} />
      <p className={styles.count}>{`${path.topics_total} 가운데 ${path.topics_completed}`}</p>
      {path.next_topic
        ? <Link href={`/wiki/${path.next_topic.topic}`} className={styles.next}>{`다음: ${path.next_topic.name}`}</Link>
        : <p className={styles.done}>모두 끝냄</p>}
    </li>
  );
}

function GroupSection({ group }: { group: LearningGroup }) {
  const headingId = `learning-group-${group.id}`;
  return (
    <section aria-labelledby={headingId} className={styles.group}>
      <h2 id={headingId} className={styles.groupTitle}>{group.title}</h2>
      {group.parallel && <p className={styles.groupHint}>필요할 때 당겨 읽는 도구 트랙</p>}
      <ul className={styles.cards}>
        {group.paths.map((path) => <PathCard key={path.id} path={path} />)}
      </ul>
    </section>
  );
}

/** `/learn` — 맨 위 이어서 공부(기록이 없으면 처음부터 시작) · 진행의 안내 · 묶음(Part)마다 경로의 카드. `data` 가 null 이면 불러오지 못한 것 */
export default function LearningPathsView({ data }: { data: LearningPathsData | null }) {
  // 기록을 읽지 못했으면(unavailable) 어디서 이어 갈지 모른다 — 시작 링크를 내지 않는다
  const start = data && data.progress !== "unavailable" ? startingTopic(data) : null;
  return (
    <div>
      <Header />
      <main className={styles.page}>
        <h1 className={styles.title}>학습 경로</h1>
        {data === null ? (
          <p className={styles.quiet}>지금은 학습 경로를 불러올 수 없습니다. 잠시 뒤 다시 와 주세요.</p>
        ) : (
          <>
            {start && (
              <p><Link href={`/wiki/${start.topic.topic}`} className={styles.start}>
                {`${start.kind === "resume" ? "이어서 공부" : "처음부터 시작"}: ${start.topic.name}`}
              </Link></p>
            )}
            <ProgressNotice progress={data.progress} />
            {data.groups.map((group) => <GroupSection key={group.id} group={group} />)}
          </>
        )}
      </main>
    </div>
  );
}

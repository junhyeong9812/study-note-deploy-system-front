import Link from "next/link";
import type { HomeStart } from "@/features/home/lib/homeLearning";
import type { LearningTopic } from "@/features/learning/lib/learningPaths";
import { nameWithoutNumber, topicCell } from "@/features/learning/lib/topicCell";
import NumberCell, { type NumberCellState } from "@/shared/ui/NumberCell";
import styles from "./HomePathMap.module.css";

/** 한 열에 두는 주제의 수의 어림 — 넓은 화면의 열은 이것으로 정하고 넷을 넘지 않는다(css 가 좁은 화면에서 더 줄인다) */
const TOPICS_PER_COLUMN = 10;
const MOST_COLUMNS = 4;

/** 지금 경로의 지도 — 주제마다 번호 칸과 이름(폰은 번호 칸만 — 이름은 접근 이름으로 남는다). 경로 하나의 답을 받지 못했으면(`topics` null) 제목 줄만 */
export default function HomePathMap({ start, topics, firstVisit }: { start: HomeStart; topics: LearningTopic[] | null; firstVisit: boolean }) {
  const cells = (topics ?? []).map((topic, index) => {
    const current = index + 1 === start.position;
    return { topic, current, ...(current ? { state: "now" as NumberCellState, word: firstVisit ? "처음 볼 것" : "지금" } : topicCell(topic)) };
  });
  const legend = new Map(cells.map(({ state, word }) => [word, state]));
  const columns = Math.min(MOST_COLUMNS, Math.ceil(cells.length / TOPICS_PER_COLUMN));
  return (
    <section aria-labelledby="home-path-heading" className={styles.path}>
      <div className={styles.head}>
        <h2 id="home-path-heading" className={styles.title}>{`${start.pathName} 경로 ${start.completed}/${start.total}`}</h2>
        <Link href={`/learn/${start.pathId}`} prefetch={false} className={styles.more}>경로 보기</Link>
        {/* 처음 온 사람에게는 위의 단추로 있다 */}
        {!firstVisit && <Link href="/learn" prefetch={false} className={styles.more}>학습 경로 전체 보기</Link>}
        <p className={styles.legend}>
          {[...legend].map(([word, state]) => <span key={word}><NumberCell state={state} />{word}</span>)}
        </p>
      </div>
      {cells.length > 0 && (
        <ol className={styles.map} data-columns={columns}>
          {cells.map(({ topic, current, state, word }, index) => (
            <li key={topic.topic}>
              {/* 주제가 많아 미리 받지 않는다 — 홈을 열 때 요청이 몰리지 않게 */}
              <Link href={`/wiki/${topic.topic}`} prefetch={false} aria-current={current ? "step" : undefined} data-state={state}>
                <NumberCell state={state} number={index + 1} word={word} />{" "}
                <span className={styles.name} title={topic.name}>{nameWithoutNumber(topic.name)}</span>
                {current && !firstVisit && <span className={styles.nowWord} aria-hidden="true">지금</span>}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

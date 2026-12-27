import Link from "next/link";
import { nameWithoutNumber, stateText, type PathMapCell } from "@/features/learning/lib/topicCell";
import NumberCell from "@/shared/ui/NumberCell";
import styles from "./PathMap.module.css";

/** 한 열에 두는 주제의 수의 어림 — 넓은 화면의 열은 이것으로 정한다(css 가 좁은 화면에서 더 줄인다) */
const TOPICS_PER_COLUMN = 10;

/** 지도에 있는 상태만 모은 범례 */
export function PathMapLegend({ cells, className }: { cells: PathMapCell[]; className?: string }) {
  const legend = new Map(cells.map(({ state, word }) => [word, state]));
  return (
    <p className={className ? `${styles.legend} ${className}` : styles.legend}>
      {[...legend].map(([word, state]) => <span key={word}><NumberCell state={state} />{word}</span>)}
    </p>
  );
}

/** 경로의 지도 — 주제마다 번호 칸과 이름. 주제가 많아 링크는 미리 받지 않는다(열 때 요청이 몰리지 않게).
 *  보통은 칸과 이름이 한 링크다(홈 — 폰은 번호 칸만, 이름은 접근 이름으로 남는다). `withStates`(경로 하나)면 줄마다 이름의 링크와 상태의 글 */
export default function PathMap({ cells, mostColumns, withStates = false, showsNow = true }: {
  cells: PathMapCell[]; mostColumns: number; withStates?: boolean; showsNow?: boolean;
}) {
  const columns = Math.max(1, Math.min(mostColumns, Math.ceil(cells.length / TOPICS_PER_COLUMN)));
  return (
    <ol className={styles.map} data-columns={columns} data-with-states={withStates ? "" : undefined}>
      {cells.map(({ topic, current, state, word }, index) => withStates ? (
        <li key={topic.topic} aria-current={current ? "step" : undefined}>
          <span className={styles.row} data-state={state} data-with-state="">
            <NumberCell state={state} number={index + 1} silent />
            <Link href={`/wiki/${topic.topic}`} prefetch={false}>{topic.name}</Link>
            <span className={styles.state}>{state === "now" ? `${word} · ${stateText(topic)}` : stateText(topic)}</span>
          </span>
        </li>
      ) : (
        <li key={topic.topic}>
          <Link href={`/wiki/${topic.topic}`} prefetch={false} aria-current={current ? "step" : undefined} className={styles.row} data-state={state}>
            <NumberCell state={state} number={index + 1} word={word} />{" "}
            <span className={styles.name} title={topic.name}>{nameWithoutNumber(topic.name)}</span>
            {current && showsNow && <span className={styles.nowWord} aria-hidden="true">지금</span>}
          </Link>
        </li>
      ))}
    </ol>
  );
}

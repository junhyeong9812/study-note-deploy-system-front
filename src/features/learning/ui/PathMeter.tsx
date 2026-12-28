import styles from "./LearningRecord.module.css";

/** 칸을 하나씩 그리는 경로의 주제 수 — 더 많으면 줄이 넘쳐 채운 비율의 막대 하나로 */
const MAX_METER_CELLS = 60;

/** 경로의 칸 막대 — 주제마다 작은 칸 하나, 끝낸 수만큼 왼쪽부터 채운다. 수의 막대다: 건너뛰어 끝낸 주제가 있을 수 있어 "지금"의 자리는 이 답으로 알 수 없다(그리지 않는다).
 *  곁의 수("9/38" · "38 가운데 9")와 같은 말이라 읽지 않는다. 머리띠에서는 넓은 화면에서만 보이고, `wide`(경로의 목록 · 경로 하나)는 놓인 칸의 폭을 따르며 늘 보인다 */
export default function PathMeter({ completed, total, wide = false }: { completed: number; total: number; wide?: boolean }) {
  const place = wide ? "" : undefined;
  if (total > MAX_METER_CELLS) {
    return (
      <span className={styles.meterBar} data-wide={place} aria-hidden="true">
        <span style={{ width: `${Math.min(100, (completed / total) * 100)}%` }} />
      </span>
    );
  }
  return (
    <span className={styles.meter} data-wide={place} aria-hidden="true">
      {Array.from({ length: total }, (_unused, index) => (
        <span key={index} data-state={index < completed ? "done" : "left"} />
      ))}
    </span>
  );
}

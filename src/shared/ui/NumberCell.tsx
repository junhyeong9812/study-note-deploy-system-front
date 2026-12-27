import styles from "./NumberCell.module.css";

export type NumberCellState = "left" | "now" | "part" | "done" | "noQuiz";

const STATE_WORDS: Record<NumberCellState, string> = { left: "시작 전", now: "지금", part: "진행 중", done: "끝냄", noQuiz: "퀴즈 없음" };

/** 번호 칸 — 칸 하나가 주제 하나의 진행이다. 상태는 색 말고도 모양으로 갈린다: 빈 칸(시작 전) · 굵은 짙은 테두리(지금) · 아래 절반(진행 중) · 꽉 참(끝냄) · 점 테두리(퀴즈 없음).
 *  `number` 가 있으면 그림 하나로 읽힌다("7번 끝냄" — 갈래마다 낱말이 다르면 `word` 로 준다. 읽을 글은 "읽음").
 *  없으면 글 곁의 작은 표(범례 · "끝냄: …")라 읽지 않는다 — 곁에 상태의 낱말을 꼭 함께 둔다. */
export default function NumberCell({ state, number, word = STATE_WORDS[state] }: { state: NumberCellState; number?: number; word?: string }) {
  if (number === undefined) return <span aria-hidden="true" data-state={state} className={`${styles.cell} ${styles.mark}`} />;
  return <span role="img" aria-label={`${number}번 ${word}`} data-state={state} className={styles.cell}>{number}</span>;
}

import styles from "./NumberCell.module.css";

export type NumberCellState = "left" | "now" | "part" | "done" | "noQuiz" | "answered" | "awaiting" | "bad";

const STATE_WORDS: Record<NumberCellState, string> = {
  left: "시작 전", now: "지금", part: "진행 중", done: "끝냄", noQuiz: "퀴즈 없음", answered: "답함", awaiting: "채점 안 함", bad: "틀림",
};

/** 번호 칸 — 칸 하나가 주제 하나(퀴즈에서는 질문 하나)의 진행이다. 상태는 색 말고도 모양으로 갈린다: 빈 칸(시작 전) · 굵은 짙은 테두리(지금) · 아래 절반(진행 중) ·
 *  꽉 참(끝냄) · 점 테두리(퀴즈 없음) · 아래의 굵은 줄(답함 — 채점은 모른다) · 끊긴 테두리(답했으나 채점하지 않음) · 오른쪽 위가 접힌 칸(틀림).
 *  `now` = 상태에 겹치는 "지금"(퀴즈에서 푸는 질문 — 상태는 따로 있다. 채점을 아는 칸은 채움을 두고 테두리를 두른다) · `due` = 오늘 복습할 것 — 어느 상태에나 겹치는 왼쪽 위의 작은 표.
 *  `number` 가 있으면 그림 하나로 읽힌다("7번 끝냄" — 갈래마다 낱말이 다르면 `word` 로 준다. 읽을 글은 "읽음").
 *  `silent` = 곁의 글이 상태를 이미 말하는 목록 — 번호는 보이기만 하고(목록의 번호처럼 css 가 그린다) 읽지 않는다(`due` 와는 함께 쓰지 않는다).
 *  번호가 없으면 글 곁의 작은 표(범례 · "끝냄: …")라 읽지 않는다 — 곁에 상태의 낱말을 꼭 함께 둔다. */
export default function NumberCell({ state, number, word = STATE_WORDS[state], now = false, due = false, silent = false }: {
  state: NumberCellState; number?: number; word?: string; now?: boolean; due?: boolean; silent?: boolean;
}) {
  const marks = { "data-state": state, "data-now": now ? "" : undefined, "data-due": due ? "" : undefined };
  if (number === undefined) return <span aria-hidden="true" {...marks} className={`${styles.cell} ${styles.mark}`} />;
  if (silent) return <span aria-hidden="true" {...marks} data-number={number} className={styles.cell} />;
  return <span role="img" aria-label={`${number}번 ${word}${now ? ", 지금" : ""}${due ? ", 오늘 복습" : ""}`} {...marks} className={styles.cell}>{number}</span>;
}

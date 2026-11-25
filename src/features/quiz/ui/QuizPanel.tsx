"use client";

/** 퀴즈 화면의 props — 주제 값(`quizTopicOf(node)`) 하나. 정답 글을 받는 칸은 없다. */
export interface QuizPanelProps {
  topic: string;
}

/** cs 주제의 퀴즈 — 답 쓰기 → 내기 → 정답 보기 → 스스로 채점 → 다음 질문(`quizFlow` 의 상태 전이를 그린다).
 *  뼈대: 구현 전 — 테스트(QuizPanel.test.tsx)가 계약이다. */
export default function QuizPanel(_props: QuizPanelProps) {
  return null;
}

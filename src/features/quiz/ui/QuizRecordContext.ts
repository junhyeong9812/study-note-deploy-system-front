"use client";
import { createContext, useContext } from "react";

/** 이 주제의 질문 가운데 답한 수 */
export interface QuizAnsweredCount { answered: number; total: number }

/** 퀴즈가 "이 주제의 기록이 있다 · 없다"와 답한 수를 알리는 곳 — 주제 화면(CsTopicView)이 퀴즈 칸에만 준다(질문 칸의 안내 글자와 좁은 화면의 아래 막대).
 *  기록이 있다 = 질문 목록에 답한 질문이 있음(기록을 지운 뒤로는 보지 않는다) · 또는 이 화면에서 낸 답이 저장됨(지운 뒤에 낸 답).
 *  `count` 는 질문을 받기 전 · 퀴즈가 없음 · 기록을 읽지 못했으면 null.
 *  주제 화면 밖(B 창의 퀴즈 등)에선 null — 알리지 않는다 */
export type QuizRecordReport = (hasQuizRecord: boolean, count: QuizAnsweredCount | null) => void;
export const QuizRecordContext = createContext<QuizRecordReport | null>(null);

export function useQuizRecordReport(): QuizRecordReport | null {
  return useContext(QuizRecordContext);
}

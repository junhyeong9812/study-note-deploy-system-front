"use client";
import { createContext, useContext } from "react";

/** 퀴즈가 "이 주제의 기록이 있다 · 없다"를 알리는 곳 — 주제 화면(CsTopicView)이 퀴즈 칸에만 준다(질문 칸의 안내 글자를 바꾸려고).
 *  기록이 있다 = 질문 목록에 답한 질문이 있음(기록을 지운 뒤로는 보지 않는다) · 또는 이 화면에서 낸 답이 저장됨(지운 뒤에 낸 답).
 *  주제 화면 밖(B 창의 퀴즈 등)에선 null — 알리지 않는다 */
export type QuizRecordReport = (hasQuizRecord: boolean) => void;
export const QuizRecordContext = createContext<QuizRecordReport | null>(null);

export function useQuizRecordReport(): QuizRecordReport | null {
  return useContext(QuizRecordContext);
}

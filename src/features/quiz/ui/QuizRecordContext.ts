"use client";
import { createContext, useContext } from "react";

/** 퀴즈가 "이 주제의 기록이 있다"를 알리는 곳 — 주제 화면(CsTopicView)이 퀴즈 칸에만 준다(질문 칸의 안내 글자를 바꾸려고).
 *  기록이 있다 = 질문 목록에 답한 질문이 있음 · 또는 이 화면에서 낸 답이 저장됨. 주제 화면 밖(B 창의 퀴즈 등)에선 null — 알리지 않는다 */
export const QuizRecordContext = createContext<(() => void) | null>(null);

export function useQuizRecordReport(): (() => void) | null {
  return useContext(QuizRecordContext);
}

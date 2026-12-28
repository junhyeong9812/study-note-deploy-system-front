"use client";
import { createContext, useContext } from "react";

/** 실습 영역이 그린 문제의 수를 알리는 곳 — 주제 화면(CsTopicView)이 준다(좁은 화면의 아래 막대에 "실습"을 세울지). 그 밖에선 null — 알리지 않는다 */
export type PracticeCountReport = (count: number) => void;
export const PracticeCountContext = createContext<PracticeCountReport | null>(null);

export function usePracticeCountReport(): PracticeCountReport | null {
  return useContext(PracticeCountContext);
}

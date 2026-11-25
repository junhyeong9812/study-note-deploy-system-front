"use client";
import type { ReactNode } from "react";

/** cs 주제 화면의 props — 정리 문서만 받는다. 질문 · 정답 문서의 본문을 받는 칸은 없다. */
export interface CsTopicViewProps {
  title: string;                                           // 주제 이름(제목)
  summary: { path: string; markdown: string } | null;      // 정리 문서 — 없으면 "아직 작성 전"
  quiz: ReactNode;                                         // 퀴즈의 영역에 그릴 것(04c 의 퀴즈 컴포넌트)
  chatDocPath: string | null;                              // 질문 칸(채팅)의 대상 문서 — 정리 문서
}

/** cs 주제 화면 — 정리 글(접을 수 있음) · 퀴즈 · 질문 칸. DOM 순서 = 글 → 퀴즈 → 질문 칸. */
export default function CsTopicView(props: CsTopicViewProps) {
  void props;
  return null;   // 구현 전 — 04b
}

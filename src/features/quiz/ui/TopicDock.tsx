"use client";
import type { SummarySection } from "@/features/quiz/lib/summarySections";
import { contentsEntries, entryIndexOf } from "@/features/quiz/lib/summaryContents";
import type { QuizAnsweredCount } from "./QuizRecordContext";
import { useCurrentSection } from "./useCurrentSection";
import styles from "./TopicDock.module.css";

/** 좁은 화면에서 보고 있는 것 — 글 · 퀴즈(와 실습) · 퀴즈 화면의 실습 자리 */
export type TopicView = "article" | "quiz" | "practice";
export type TopicSheet = "contents" | "chat";

const NO_SECTIONS: SummarySection[] = [];

/** 좁은 화면(<1200)의 아래 막대 — 글 · 퀴즈 · 실습(문제가 있을 때) · 질문 칸을 오간다. 글을 보는 중에 "글"을 다시 누르면 목차 */
export default function TopicDock({ view, sheet, sections, quizCount, practiceCount, onPick }: {
  view: TopicView;
  sheet: TopicSheet | null;
  sections: SummarySection[] | null;
  quizCount: QuizAnsweredCount | null;
  practiceCount: number;
  onPick: (target: TopicView | "chat") => void;
}) {
  const currentId = useCurrentSection(sections ?? NO_SECTIONS);
  const entries = contentsEntries(sections ?? NO_SECTIONS);
  const shown = sheet === "chat" ? "chat" : view;
  const items: { target: TopicView | "chat"; label: string; note: string }[] = [
    { target: "article", label: "글", note: entries.length > 0 ? `목차 ${entryIndexOf(entries, currentId) + 1}/${entries.length}` : "정리" },
    { target: "quiz", label: "퀴즈", note: quizCount ? `${quizCount.total}개 중 ${quizCount.answered}개 답함` : "풀기" },
    ...(practiceCount > 0 ? [{ target: "practice" as const, label: "실습", note: `${practiceCount}문제` }] : []),
    { target: "chat", label: "문서에게 질문", note: "채팅" },
  ];
  return (
    <nav aria-label="이 주제 안에서 옮기기" className={styles.dock}>
      {items.map(({ target, label, note }) => (
        <button key={target} type="button" aria-current={shown === target ? "true" : undefined} onClick={() => onPick(target)}>
          {label} <small>{note}</small>
        </button>
      ))}
    </nav>
  );
}

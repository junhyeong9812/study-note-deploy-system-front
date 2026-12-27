"use client";
import { stagedCount, workingPlace } from "@/features/study/lib/sectionCells";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import dock from "@/features/quiz/ui/TopicDock.module.css";
import styles from "./StudyTopicLayout.module.css";

export type StudySheet = "contents" | "chat";

/** 좁은 화면(<1200)의 아래 막대 — 학습 · 목차 · 질문 칸. 주제 화면의 막대와 같은 모양이다. 서버의 HTML 에도 있고 넓은 화면에서는 css 가 감춘다 */
export default function StudyDock({ data, sheet, onPick }: {
  data: StudyTopicData; sheet: StudySheet | null; onPick: (target: "study" | StudySheet) => void;
}) {
  const { total, done } = stagedCount(data);
  const items = [
    { target: "study", label: "학습", note: workingPlace(data) },
    { target: "contents", label: "목차", note: `${total} 중 ${done} 끝` },
    { target: "chat", label: "문서에게 질문", note: "채팅" },
  ] as const;
  return (
    <nav aria-label="이 화면 안에서 옮기기" className={`${dock.dock} ${styles.narrowDock}`}>
      {items.map(({ target, label, note }) => (
        <button key={target} type="button" aria-current={(sheet ?? "study") === target ? "true" : undefined} onClick={() => onPick(target)}>
          {label} <small>{note}</small>
        </button>
      ))}
    </nav>
  );
}

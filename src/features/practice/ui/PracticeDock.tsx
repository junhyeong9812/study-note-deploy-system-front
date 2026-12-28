import dock from "@/features/quiz/ui/TopicDock.module.css";
import type { Verdict } from "@/features/practice/lib/practiceContract";
import type { SubmissionState } from "@/features/practice/lib/submissionFlow";
import styles from "./PracticeWorkspace.module.css";

/** 좁은 화면(<1200)에서 한 번에 하나씩 보는 것 */
export type PracticeView = "problem" | "code" | "results";

const VERDICT_NOTE: Record<Verdict, string> = {
  passed: "통과", failed: "실패", incomplete: "끝까지 돌지 않음", timeout: "시간 초과", memory_exceeded: "메모리 초과", rejected: "거절됨",
};

/** 결과 자리의 작은 글 — 채점 중 · 판정이 나지 않음 · 판정과 통과 수 · 결과 없이 지난 제출이나 모범 답안만 엶 */
export function resultNoteOf({ phase, notice, result }: SubmissionState): string {
  if (phase === "submitting") return "채점 중";
  if (notice !== null) return "판정 없음";
  if (result === null) return "열어 둔 것";
  const passedCount = result.tests.filter((test) => test.outcome === "passed").length;
  return `${VERDICT_NOTE[result.status]}${result.tests.length > 0 ? ` ${passedCount}/${result.tests.length}` : ""}`;
}

/** 좁은 화면의 아래 막대 — 문제 · 코드 · 결과(있을 때만). 칸은 감출 뿐 살려 둔다. 서버의 HTML 에도 있고 넓은 화면에서는 css 가 감춘다 */
export default function PracticeDock({ view, fileCount, resultNote, onPick }: {
  view: PracticeView; fileCount: number; resultNote: string | null; onPick: (view: PracticeView) => void;
}) {
  const items: { target: PracticeView; label: string; note: string }[] = [
    { target: "problem", label: "문제", note: "글" },
    { target: "code", label: "코드", note: `파일 ${fileCount}개` },
    ...(resultNote === null ? [] : [{ target: "results" as const, label: "결과", note: resultNote }]),
  ];
  return (
    <nav aria-label="이 화면 안에서 옮기기" className={`${dock.dock} ${styles.narrowDock}`}>
      {items.map(({ target, label, note }) => (
        <button key={target} type="button" aria-current={view === target ? "true" : undefined} onClick={() => onPick(target)}>
          {label} <small>{note}</small>
        </button>
      ))}
    </nav>
  );
}

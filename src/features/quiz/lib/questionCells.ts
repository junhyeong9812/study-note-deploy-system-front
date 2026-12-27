import type { Grade, QuizState } from "@/features/quiz/lib/quizFlow";
import type { NumberCellState } from "@/shared/ui/NumberCell";

/** 질문 목록을 받은 뒤에 이 화면에서 바뀐 것 — 저장된 답(번호 → 스스로 매긴 채점, 아직이면 null)과, 기록을 지워 목록의 상태를 더 믿지 않는가 */
export interface RecordChanges { saved: Record<number, Grade | null>; statusForgotten: boolean }
export const NO_CHANGES: RecordChanges = { saved: {}, statusForgotten: false };

export interface QuestionCell { number: number; state: NumberCellState; now: boolean; answered: boolean; due: boolean }

/** 채점마다의 칸과 낱말 — 맞음 · 부분 · 틀림의 색은 이 표로만 켠다(칸 · 범례 · 채점 단추) */
export const GRADE_CELLS: ReadonlyArray<{ grade: Grade; state: NumberCellState; word: string }> = [
  { grade: "CORRECT", state: "done", word: "맞음" }, { grade: "PARTIAL", state: "part", word: "부분" }, { grade: "WRONG", state: "bad", word: "틀림" },
];

/** 질문마다의 칸 — 상태는 하나이고 그 위에 "지금"과 "오늘 복습"이 겹친다. 채점을 기다리는 답은 전의 채점보다 앞선다.
 *  채점을 모르면(옛 서버의 답에는 last_grade 가 없다 · 모르는 낱말) 답했다는 것까지만 그린다 */
export function questionCells(state: QuizState, changes: RecordChanges): QuestionCell[] {
  const current = state.turn[0];
  return [...state.questions].sort((left, right) => left.number - right.number).map(({ number, status: loaded }) => {
    const status = changes.statusForgotten ? null : loaded;
    const savedHere = changes.saved[number];
    const answered = savedHere !== undefined || status?.answered === true;
    const awaiting = savedHere !== undefined ? savedHere === null : status?.awaiting_grade === true;
    const grade = savedHere ?? status?.last_grade;
    const graded = GRADE_CELLS.find((cell) => cell.grade === grade)?.state ?? "answered";
    const cellState: NumberCellState = !answered ? "left" : awaiting ? "awaiting" : graded;
    return { number, state: cellState, now: number === current, answered, due: savedHere === undefined && status?.due === true };
  });
}

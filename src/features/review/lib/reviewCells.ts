/** 오늘의 복습의 번호 칸 — 채점(`grade`)을 받은 것만 맞음 · 부분 · 틀림으로 그린다. 답만 낸 것은 답함(채점은 아직 모른다) */
import { nameWithoutNumber } from "@/features/learning/lib/topicCell";
import type { StudyGrade } from "@/features/study/lib/studyTopic";
import type { NumberCellState } from "@/shared/ui/NumberCell";
import type { ReviewItem, ReviewTodayData } from "./reviewToday";

/** 항목의 이름 — backend 가 끝낸 것을 목록의 끝으로 옮겨도 이것으로 따라간다 */
export const keyOf = (item: ReviewItem) => `${item.topic}\n${item.question}`;

export interface ReviewCell { item: ReviewItem; current: boolean; state: NumberCellState; word: string }

const GRADE_CELLS: Record<StudyGrade, { state: NumberCellState; word: string }> = {
  CORRECT: { state: "done", word: "맞음" }, PARTIAL: { state: "part", word: "부분" }, WRONG: { state: "bad", word: "틀림" },
};

function cellOf(item: ReviewItem, current: boolean): { state: NumberCellState; word: string } {
  if (item.state === "DONE") return item.grade ? GRADE_CELLS[item.grade] : { state: "answered", word: "답함" };
  if (current) return { state: "now", word: "지금" };
  return item.state === "ANSWER" ? { state: "left", word: "남음" } : { state: "answered", word: "답함" };
}

/** 처음 본 차례의 이름들에 새로 온 것을 뒤에 잇는다 — 끝낼 때마다 번호가 바뀌지 않게 */
export function keptOrder(order: string[], data: ReviewTodayData): string[] {
  const added = data.items.map(keyOf).filter((key) => !order.includes(key));
  return added.length > 0 ? [...order, ...added] : order;
}

/** 그 차례의 번호 칸 — 목록에서 빠진 항목은 그리지 않는다. `currentKey` = 화면에 있는 문제 · 없으면 null */
export function reviewCells(data: ReviewTodayData, order: string[], currentKey: string | null): ReviewCell[] {
  return keptOrder(order, data).flatMap((key) => {
    const item = data.items.find((candidate) => keyOf(candidate) === key);
    return item ? [{ item, current: key === currentKey, ...cellOf(item, key === currentKey) }] : [];
  });
}

/** "kernel-and-user-mode Q1" */
export const reviewItemName = (item: ReviewItem) => `${nameWithoutNumber(item.topic.split("/").pop() ?? item.topic)} ${item.question}`;

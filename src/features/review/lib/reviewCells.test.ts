import { describe, expect, it } from "vitest";
import { giveUpOnlyItemAt, reviewItemAt, reviewTodayData } from "./reviewFixtures.testing";
import { keptOrder, keyOf, reviewCells } from "./reviewCells";

const statesOf = (items: Parameters<typeof reviewTodayData>[0], currentKey: string | null = null) => {
  const data = reviewTodayData(items);
  return reviewCells(data, keptOrder([], data), currentKey).map(({ state, word }) => [state, word]);
};

describe("오늘의 복습의 번호 칸", () => {
  it("채점을 받은 것만 맞음 · 부분 · 틀림이다", () => {
    expect(statesOf([
      reviewItemAt("elements", "DONE", { grade: "CORRECT" }), reviewItemAt("self", "DONE", { grade: "PARTIAL" }), reviewItemAt("plain", "DONE", { grade: "WRONG" }),
    ])).toEqual([["done", "맞음"], ["part", "부분"], ["bad", "틀림"]]);
  });

  it("답만 냈거나 채점을 모르면 답함, 아직이면 남음이다", () => {
    const withoutGrade = { ...reviewItemAt("plain", "DONE"), grade: undefined };
    expect(statesOf([reviewItemAt("elements", "CONFIRM"), reviewItemAt("self", "GRADE"), withoutGrade, reviewItemAt("newQuestion", "ANSWER")]))
      .toEqual([["answered", "답함"], ["answered", "답함"], ["answered", "답함"], ["left", "남음"]]);
    expect(statesOf([giveUpOnlyItemAt("elements", "CONFIRM")])).toEqual([["answered", "답함"]]);
  });

  it("화면의 문제는 지금이고, 채점을 받으면 그 채점이 이긴다", () => {
    const answering = reviewItemAt("elements", "CONFIRM");
    expect(statesOf([answering], keyOf(answering))).toEqual([["now", "지금"]]);
    expect(statesOf([reviewItemAt("elements", "DONE", { grade: "WRONG" })], keyOf(answering))).toEqual([["bad", "틀림"]]);
  });

  it("끝낸 것이 목록의 끝으로 옮겨져도 번호는 처음 본 차례다 — 새로 온 것은 뒤에, 빠진 것은 없다", () => {
    const [first, second, third] = [reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")];
    const order = keptOrder([], reviewTodayData([first, second]));
    const moved = reviewTodayData([second, reviewItemAt("elements", "DONE")]);
    expect(reviewCells(moved, order, null).map(({ item }) => keyOf(item))).toEqual([keyOf(first), keyOf(second)]);
    expect(reviewCells(reviewTodayData([third, second]), order, null).map(({ item }) => keyOf(item))).toEqual([keyOf(second), keyOf(third)]);
  });
});

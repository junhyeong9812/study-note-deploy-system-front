import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reviewTodayOf } from "@/features/review/lib/reviewToday";
import {
  REVIEW_TRUTHS, giveUpOnlyItemAt, masteredDoneItemAt, reviewItemAt, reviewTodayData,
} from "@/features/review/lib/reviewFixtures.testing";

/*
 * 오늘의 복습의 파서 — 명세(study-note) "조각 4 의 계약 — 고침 2" 의 front:
 * 2 — 항목 하나가 꼴이 어긋나도 목록 전체를 버리지 않고 그 항목만 버린다 · `give_up_only: true` 항목(CONFIRM · GRADE · 요소 · 정답 글 없음)은 꼴이 맞는 것으로 받는다.
 * 7 — MASTERED 의 DONE 은 `next_review_on` 이 없다 — 받아들인다.
 */

const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const parse = (items: unknown[]) => reviewTodayOf(overTheWire({ ...reviewTodayData([]), items }));

describe("고침 2 의 2 — 어긋난 항목은 그 항목만 버린다", () => {
  it("elements 가 없는 CONFIRM 항목(give_up_only 아님)만 버리고 나머지 항목은 차례대로 남는다", () => {
    const broken = reviewItemAt("elements", "CONFIRM");
    delete broken.elements;
    const parsed = parse([broken, reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")]);
    expect(parsed, "목록 전체가 버려졌다").not.toBeNull();
    expect(parsed!.items.map((item) => [item.topic, item.question])).toEqual([
      [REVIEW_TRUTHS.self.topic, "Q2"], [REVIEW_TRUTHS.plain.topic, "Q2"],
    ]);
  });

  it.each([
    ["모르는 상태", { ...reviewItemAt("self", "ANSWER"), state: "LOST" }],
    ["모르는 모드", { ...reviewItemAt("self", "ANSWER"), mode: "other" }],
    ["질문 이름 없음", { ...reviewItemAt("self", "ANSWER"), question: "" }],
    ["answer_text 없는 GRADE", { ...reviewItemAt("self", "GRADE"), answer_text: undefined }],
    ["객체가 아님", "x"],
  ])("%s 항목 하나만 버린다", (_label, broken) => {
    const parsed = parse([reviewItemAt("elements", "ANSWER"), broken]);
    expect(parsed).not.toBeNull();
    expect(parsed!.items.map((item) => item.question)).toEqual(["Q1"]);
  });
});

describe("고침 2 의 2 — give_up_only 항목을 받는다", () => {
  it.each([["elements", "CONFIRM"], ["self", "GRADE"]] as const)("%s 의 %s + give_up_only(요소 · 정답 글 없음)를 받아 give_up_only · attempt_id 를 남긴다", (key, state) => {
    const parsed = parse([giveUpOnlyItemAt(key, state), reviewItemAt("plain", "ANSWER")]);
    expect(parsed).not.toBeNull();
    expect(parsed!.items).toHaveLength(2);
    const [item] = parsed!.items;
    expect(item).toMatchObject({ state, give_up_only: true, attempt_id: expect.any(String), question_hash: REVIEW_TRUTHS[key].question_hash });
    expect(item.elements).toBeUndefined();
    expect(item.answer_text).toBeUndefined();
  });

  it("give_up_only 항목에 요소 · 정답 글이 잘못 실려 와도 싣지 않는다", () => {
    const leaky = { ...giveUpOnlyItemAt("self", "GRADE"), answer_text: REVIEW_TRUTHS.self.answerText };
    const [item] = parse([leaky])!.items;
    expect(item.give_up_only).toBe(true);
    expect(item.answer_text).toBeUndefined();
  });
});

describe("고침 2 의 7 — MASTERED 의 DONE", () => {
  it("next_review_on 칸이 없는 MASTERED DONE 을 받는다 — 결과 칸이 남는다", () => {
    const parsed = parse([reviewItemAt("self", "ANSWER"), masteredDoneItemAt("elements")]);
    expect(parsed).not.toBeNull();
    expect(parsed!.items).toHaveLength(2);
    const done = parsed!.items[1];
    expect(done).toMatchObject({ state: "DONE", stage: "MASTERED", grade: "CORRECT", answer_text: REVIEW_TRUTHS.elements.answerText });
    expect(done.next_review_on ?? null).toBeNull();
  });
});

describe("고침 2 — backend 의 표본(review-today-contract.json)", () => {
  const sample = JSON.parse(readFileSync(join(process.cwd(), "src/features/review/lib/review-today-contract.json"), "utf8")) as
    Record<string, { data: { items: Record<string, unknown>[] } }>;
  const items = Object.values(sample).flatMap((entry) => entry.data.items);

  it("표본에 give_up_only 항목과 MASTERED 의 DONE 이 있다(backend 표본과 대조 — 없으면 표본이 아직 옛 것)", () => {
    expect(items.some((item) => item.give_up_only === true)).toBe(true);
    expect(items.some((item) => item.state === "DONE" && item.stage === "MASTERED")).toBe(true);
  });

  it.each(Object.keys(sample))("%s 표본의 항목이 하나도 버려지지 않는다", (name) => {
    const parsed = reviewTodayOf(sample[name].data);
    expect(parsed).not.toBeNull();
    expect(parsed!.items).toHaveLength(sample[name].data.items.length);
  });
});

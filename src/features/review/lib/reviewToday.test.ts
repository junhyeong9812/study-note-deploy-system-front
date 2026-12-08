import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reviewTodayOf, type ReviewItem } from "@/features/review/lib/reviewToday";
import {
  REVIEW_TRUTHS, SUGGESTED_REVIEW, leakingTruth, reviewItemAt, reviewTodayData,
} from "@/features/review/lib/reviewFixtures.testing";

/*
 * 오늘의 복습의 파서 `reviewTodayOf` — backend `GET /api/review/today` · `POST /api/review/*` 의 `data` 를 화면이 쓰는 꼴로. 꼴이 틀리면 null.
 * 정본: 명세(study-note) "조각 4 의 계약"(front · 불변식 "답 전에는 정답 · 요소 · 바꾼 질문의 답이 응답 · 화면에 없다")과 "고침 1"(2 — 상태마다의 칸).
 * 상태마다 가질 칸만 남긴다: ANSWER = 없음 · CONFIRM = attempt_id · elements · suggestion · GRADE = attempt_id · answer_text ·
 * DONE = + grade · answer_text · variant_answer. elements 모드의 answer_text 는 DONE 에서만 · variant_answer 는 DONE 에서만.
 */

const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const parsedItems = (items: ReviewItem[]) => reviewTodayOf(overTheWire(reviewTodayData(items)))!.items;

describe("reviewTodayOf — 꼴", () => {
  it("항목 · 오늘의 수 · 상한 · 미룬 수를 그대로 받는다(차례도 그대로)", () => {
    const data = reviewTodayData([reviewItemAt("plain", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("elements", "DONE")], { remaining: 3 });
    const parsed = reviewTodayOf(overTheWire(data));
    expect(parsed).not.toBeNull();
    expect(parsed!.items.map((item) => [item.topic, item.question, item.state])).toEqual([
      [REVIEW_TRUTHS.plain.topic, "Q2", "ANSWER"], [REVIEW_TRUTHS.self.topic, "Q2", "ANSWER"], [REVIEW_TRUTHS.elements.topic, "Q1", "DONE"],
    ]);
    expect(parsed!.cap).toBe(20);
    expect(parsed!.remaining).toBe(3);
    expect(parsed!.done_today).toBe(1);
  });

  it("ANSWER 항목의 question_hash · variant · mode · text 를 그대로 둔다(답 · 포기 요청에 다시 싣는다)", () => {
    const [item] = parsedItems([reviewItemAt("elements", "ANSWER")]);
    expect(item).toMatchObject({
      question_hash: REVIEW_TRUTHS.elements.question_hash, variant: 0, mode: "elements", text: REVIEW_TRUTHS.elements.text,
    });
    const [self] = parsedItems([reviewItemAt("self", "ANSWER")]);
    expect(self).toMatchObject({ variant: null, mode: "self" });
  });

  it.each([
    ["data 가 객체가 아님", null],
    ["items 가 배열이 아님", { ...reviewTodayData([]), items: "x" }],
  ])("꼴이 틀리면(%s) null", (_label, data) => {
    expect(reviewTodayOf(data)).toBeNull();
  });

  it("CONFIRM 항목은 attempt_id · elements · suggestion 을 살린다", () => {
    const [item] = parsedItems([reviewItemAt("elements", "CONFIRM", { suggestion: SUGGESTED_REVIEW })]);
    expect(item.attempt_id).toEqual(expect.any(String));
    expect(item.elements).toEqual(REVIEW_TRUTHS.elements.elements);
    expect(item.suggestion).toEqual(SUGGESTED_REVIEW);
  });

  it("GRADE 항목(self)은 attempt_id · answer_text 를 살린다", () => {
    const [item] = parsedItems([reviewItemAt("self", "GRADE")]);
    expect(item.attempt_id).toEqual(expect.any(String));
    expect(item.answer_text).toBe(REVIEW_TRUTHS.self.answerText);
  });

  it("DONE 항목은 grade · answer_text · variant_answer 를 살린다", () => {
    const [item] = parsedItems([reviewItemAt("elements", "DONE", { grade: "PARTIAL" })]);
    expect(item.grade).toBe("PARTIAL");
    expect(item.answer_text).toBe(REVIEW_TRUTHS.elements.answerText);
    expect(item.variant_answer).toBe(REVIEW_TRUTHS.elements.variantAnswer);
  });
});

describe("reviewTodayOf — backend 가 상태에 없는 칸을 잘못 실어도 버린다(답 전에는 정답 · 요소 · 바꾼 질문의 답이 없다)", () => {
  it("(그린 위장 막기) 잘못 실은 가짜의 ANSWER 항목에는 요소 · 정답 글 · 바꾼 질문의 답이 있다", () => {
    const leaky = leakingTruth(reviewItemAt("elements", "ANSWER"));
    expect(leaky.answer_text).toBe(REVIEW_TRUTHS.elements.answerText);
    expect(leaky.elements).toEqual(REVIEW_TRUTHS.elements.elements);
    expect(leaky.variant_answer).toBe(REVIEW_TRUTHS.elements.variantAnswer);
  });

  it.each(["elements", "self", "plain"] as const)("ANSWER 항목(%s)은 요소 · 정답 글 · 바꾼 질문의 답 · 제안 · 채점이 없다", (key) => {
    const [item] = parsedItems([{ ...leakingTruth(reviewItemAt(key, "ANSWER")), grade: "CORRECT" }]);
    expect(item.state).toBe("ANSWER");
    expect(item.elements).toBeUndefined();
    expect(item.answer_text).toBeUndefined();
    expect(item.variant_answer).toBeUndefined();
    expect(item.suggestion).toBeUndefined();
    expect(item.grade).toBeUndefined();
  });

  it("elements 모드의 CONFIRM 항목은 정답 글 · 바꾼 질문의 답 · 채점이 없다(요소는 있다)", () => {
    const [item] = parsedItems([{ ...leakingTruth(reviewItemAt("elements", "CONFIRM")), grade: "CORRECT" }]);
    expect(item.state).toBe("CONFIRM");
    expect(item.elements).toEqual(REVIEW_TRUTHS.elements.elements);
    expect(item.answer_text).toBeUndefined();
    expect(item.variant_answer).toBeUndefined();
    expect(item.grade).toBeUndefined();
  });

  it("GRADE 항목은 바꾼 질문의 답 · 채점이 없다(정답 글은 있다)", () => {
    const [item] = parsedItems([{ ...leakingTruth(reviewItemAt("self", "GRADE")), grade: "CORRECT" }]);
    expect(item.state).toBe("GRADE");
    expect(item.answer_text).toBe(REVIEW_TRUTHS.self.answerText);
    expect(item.variant_answer).toBeUndefined();
    expect(item.grade).toBeUndefined();
  });
});

describe("reviewTodayOf — backend 의 표본(review-today-contract.json — backend 테스트 자원의 같은 바이트 복사)", () => {
  // 복사의 원본: backend `src/test/resources/study/review-today-contract.json`(f74e6d1) — 꼴이 갈리면 이 테스트가 깨진다
  const samples = JSON.parse(readFileSync(join(process.cwd(), "src/features/review/lib/review-today-contract.json"), "utf8")) as
    Record<string, { success: boolean; data: { items: Record<string, unknown>[] } & Record<string, unknown> }>;

  it.each(Object.keys(samples))("%s 표본을 받아 항목 수 · 차례 · 상태가 표본과 같다", (name) => {
    const parsed = reviewTodayOf(samples[name].data);
    expect(parsed).not.toBeNull();
    expect(parsed!.items.map((item) => [item.topic, item.question, item.state]))
      .toEqual(samples[name].data.items.map((item) => [item.topic, item.question, item.state]));
  });

  it.each(Object.keys(samples))("%s 표본의 항목 칸 값이 표본과 같다(상태에 맞는 칸만 실린 표본 — 하나도 버리지 않는다)", (name) => {
    const parsed = reviewTodayOf(samples[name].data)!;
    expect(parsed.items).toEqual(samples[name].data.items);
  });

  it("today 표본의 done_today = DONE 항목 수 · DONE 항목은 목록의 끝에 있다", () => {
    const parsed = reviewTodayOf(samples.today.data)!;
    const states = parsed.items.map((item) => item.state);
    expect(parsed.done_today).toBe(states.filter((state) => state === "DONE").length);
    expect(states.slice(states.indexOf("DONE")).every((state) => state === "DONE")).toBe(true);
  });

  it("표본에 네 상태(ANSWER · CONFIRM · GRADE · DONE)가 모두 있다", () => {
    const states = new Set(Object.values(samples).flatMap((sample) => sample.data.items.map((item) => item.state)));
    expect([...states].sort()).toEqual(["ANSWER", "CONFIRM", "DONE", "GRADE"]);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isClosedSection, studyTopicOf, type StudySection } from "@/features/study/lib/studyTopic";
import { truthOf } from "@/features/study/lib/studyFixtures.testing";
import { reviewGateClearAtStart, reviewGateUnavailableAtStart, reviewLockedAtStart } from "@/features/study/lib/studyReviewGateFixtures.testing";

/*
 * 주제 상태의 파서 `studyTopicOf` — 오늘 복습의 잠금(S4). 정본: 명세(study-note) "조각 4 의 계약" backend 4 · "고침 1" 의 10:
 * `review_gate: {pending: N}` · 계산 실패면 `{pending: null, unavailable: true}` · 잠긴 새 절은 `REVIEW_LOCKED` — `id` 를 싣고 읽기 전 질문 · 제목은 싣지 않는다.
 */

const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const section2 = (sections: StudySection[]) => sections.find((section) => section.order === 2)!;

describe("studyTopicOf — REVIEW_LOCKED 절", () => {
  it("REVIEW_LOCKED 절을 받는다(주제가 null 이 되지 않는다) · 상태와 id 를 남긴다", () => {
    const parsed = studyTopicOf(overTheWire(reviewLockedAtStart(2)));
    expect(parsed).not.toBeNull();
    expect(section2(parsed!.sections)).toEqual({ order: 2, kind: "STAGED", state: "REVIEW_LOCKED", id: truthOf(2).id });
  });

  it("backend 가 REVIEW_LOCKED 절에 제목 · 글 · 읽기 전 질문을 잘못 실어도 버린다", () => {
    const leaky = reviewLockedAtStart(2);
    const truth = truthOf(2);
    leaky.sections = leaky.sections.map((section) => (section.order === 2
      ? { ...section, title: truth.title, markdown: truth.markdown, pre_reading_question: truth.preReadingQuestion } : section));
    const parsed = studyTopicOf(overTheWire(leaky))!;
    const locked = section2(parsed.sections);
    expect(locked.state).toBe("REVIEW_LOCKED");
    expect(locked.title).toBeUndefined();
    expect(locked.markdown).toBeUndefined();
    expect(locked.pre_reading_question).toBeUndefined();
  });

  it("REVIEW_LOCKED 절에 id 가 없으면 꼴이 틀림(null) — 예측 차례(PREDICT)와 같다", () => {
    const broken = reviewLockedAtStart(2);
    broken.sections = broken.sections.map((section) => (section.order === 2 ? { order: 2, kind: "STAGED", state: "REVIEW_LOCKED" } : section));
    expect(studyTopicOf(overTheWire(broken))).toBeNull();
  });

  it("REVIEW_LOCKED 는 닫힌 절이다(isClosedSection)", () => {
    expect(isClosedSection({ order: 2, kind: "STAGED", state: "REVIEW_LOCKED", id: "b2b2b2b2" })).toBe(true);
  });
});

describe("studyTopicOf — review_gate", () => {
  it("review_gate: {pending: N} 를 그대로 받는다", () => {
    expect(studyTopicOf(overTheWire(reviewLockedAtStart(3)))!.review_gate).toEqual({ pending: 3 });
    expect(studyTopicOf(overTheWire(reviewGateClearAtStart()))!.review_gate).toEqual({ pending: 0 });
  });

  it("계산 실패 {pending: null, unavailable: true} 를 그대로 받는다(주제가 null 이 되지 않는다)", () => {
    const parsed = studyTopicOf(overTheWire(reviewGateUnavailableAtStart()));
    expect(parsed).not.toBeNull();
    expect(parsed!.review_gate).toEqual({ pending: null, unavailable: true });
    expect(section2(parsed!.sections).state).toBe("PREDICT");
  });
});

describe("studyTopicOf — backend 의 표본(topic-contract.json)의 review_locked", () => {
  const samples = JSON.parse(readFileSync(join(process.cwd(), "src/features/study/lib/topic-contract.json"), "utf8")) as
    Record<string, { success: boolean; data: { sections: Record<string, unknown>[]; review_gate?: unknown } }>;

  it("review_locked 표본이 있고 REVIEW_LOCKED 절 · review_gate.pending > 0 을 싣는다", () => {
    const sample = samples.review_locked;
    expect(sample, "표본 review_locked 가 없다").toBeDefined();
    expect(sample.data.sections.some((section) => section.state === "REVIEW_LOCKED")).toBe(true);
    expect((sample.data.review_gate as { pending: number }).pending).toBeGreaterThan(0);
  });

  it("review_locked 표본을 받아 절 · review_gate 가 표본과 같다", () => {
    const sample = samples.review_locked.data;
    const parsed = studyTopicOf(sample);
    expect(parsed).not.toBeNull();
    expect(parsed!.review_gate).toEqual(sample.review_gate);
    const locked = sample.sections.filter((section) => section.state === "REVIEW_LOCKED");
    expect(parsed!.sections.filter((section) => section.state === "REVIEW_LOCKED")).toEqual(locked);
  });

  it.each(["connecting", "integrating", "retrieving"])("%s 표본의 review_gate 를 그대로 받는다", (name) => {
    const sample = samples[name].data;
    expect(sample.review_gate, `${name} 표본에 review_gate 가 없다`).toBeDefined();
    expect(studyTopicOf(sample)!.review_gate).toEqual(sample.review_gate);
  });
});

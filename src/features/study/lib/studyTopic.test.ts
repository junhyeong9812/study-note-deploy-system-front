import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { studyTopicOf, type StudyQuizQuestion, type StudyTopicData } from "@/features/study/lib/studyTopic";
import {
  MY_CONNECTIONS, QUESTION_TRUTHS, integrationAt, leakingDoneTruth, questionAt, quizOnSection2,
} from "@/features/study/lib/studyRetrievalFixtures.testing";

/*
 * 주제 상태의 파서 `studyTopicOf` — backend 의 응답(JSON)을 받아 화면이 쓰는 꼴로. 꼴이 틀리면 null(물러선 화면).
 * 정본: 명세(study-note) "조각 3b 의 계약 — 고침 2" 의 1(연결 쓰기 = [{ slot, text, submitted_at }]) · 4(범위의 DONE 질문은 요소 · 정답 글이 없다).
 */

/** 서버에서 건너온 것처럼 — JSON 으로 한 번 돌린다 */
const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("studyTopicOf — 고침 2 의 꼴", () => {
  it.each(["QUIZ", "DONE"] as const)("통합 %s 의 connections = [{ slot, text, submitted_at }] 를 받아 그대로 살린다", (state) => {
    const parsed = studyTopicOf(overTheWire(integrationAt(state)));
    expect(parsed).not.toBeNull();
    expect(parsed!.integration).toBeDefined();
    expect(parsed!.integration!.connections).toEqual(MY_CONNECTIONS);
    expect(parsed!.integration!.quiz).toHaveLength(1);
  });

  it("CONNECT 처럼 connections 가 없는 통합도 받는다", () => {
    const parsed = studyTopicOf(overTheWire(integrationAt("CONNECT")));
    expect(parsed?.integration?.state).toBe("CONNECT");
    expect(parsed?.integration?.connections ?? []).toEqual([]);
  });

  it("인출 중인 절의 DONE 질문(요소 · 정답 글 없음)을 받는다 — 주제가 null 이 되지 않는다", () => {
    const parsed = studyTopicOf(overTheWire(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "DONE")])));
    expect(parsed).not.toBeNull();
    const quiz = parsed!.sections.find((section) => section.order === 2)!.quiz!;
    expect(quiz.map((question) => [question.question, question.state])).toEqual([["Q1", "ANSWER"], ["Q2", "DONE"]]);
  });
});

const questionNamed = (data: StudyTopicData, name: string): StudyQuizQuestion =>
  data.sections.flatMap((section) => section.quiz ?? []).find((question) => question.question === name)!;

describe("studyTopicOf — backend 가 범위의 DONE 질문에 요소 · 정답 글을 잘못 실어도 버린다(고침 2 의 4)", () => {
  it("(그린 위장 막기) 잘못 실은 가짜에는 DONE 질문의 정답 글이 있다", () => {
    const leaky = leakingDoneTruth(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "DONE")]));
    expect(questionNamed(leaky, "Q2").answer_text).toBe(QUESTION_TRUTHS[2].answerText);
  });

  it("절 인출 중 — 그 절의 DONE 질문은 요소 · 정답 글이 없고, 같은 절의 RETRY 는 자신의 정답 글을 남긴다", () => {
    const parsed = studyTopicOf(overTheWire(leakingDoneTruth(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" }), [questionAt(2, "DONE")]))));
    expect(parsed).not.toBeNull();
    expect(questionNamed(parsed!, "Q2").state).toBe("DONE");
    expect(questionNamed(parsed!, "Q2").answer_text).toBeUndefined();
    expect(questionNamed(parsed!, "Q2").elements).toBeUndefined();
    expect(questionNamed(parsed!, "Q1").answer_text).toBe(QUESTION_TRUTHS[1].answerText);
    expect(questionNamed(parsed!, "Q1").elements).toEqual(QUESTION_TRUTHS[1].elements);
  });

  it("통합 퀴즈 인출 중 — 모든 네 단계 절의 DONE 질문은 요소 · 정답 글이 없다", () => {
    const parsed = studyTopicOf(overTheWire(leakingDoneTruth(integrationAt("QUIZ"))));
    expect(parsed).not.toBeNull();
    for (const name of ["Q1", "Q2"]) {
      expect(questionNamed(parsed!, name).state).toBe("DONE");
      expect(questionNamed(parsed!, name).answer_text, name).toBeUndefined();
      expect(questionNamed(parsed!, name).elements, name).toBeUndefined();
    }
  });

  it("범위의 DONE 질문은 연 힌트 글(hint_texts)을 받았어도 버린다 — 절 인출 중 · 통합 퀴즈 인출 중(고침 3 의 7)", () => {
    const sectionLeak = leakingDoneTruth(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "DONE", { hintsOpened: 2 })]));
    expect(questionNamed(sectionLeak, "Q2").hint_texts).toEqual(QUESTION_TRUTHS[2].hints.slice(0, 2));
    const sectionParsed = studyTopicOf(overTheWire(sectionLeak))!;
    expect(questionNamed(sectionParsed, "Q2").hint_texts).toEqual([]);
    expect(questionNamed(sectionParsed, "Q2").hints_opened).toBe(2);

    const integrationLeak = leakingDoneTruth(integrationAt("QUIZ", questionAt(3, "ANSWER")));
    const staged = integrationLeak.sections.find((section) => section.order === 2)!;
    staged.quiz = staged.quiz!.map((question) => ({ ...question, hints_opened: 1, hint_texts: [QUESTION_TRUTHS[1].hints[0]] }));
    const integrationParsed = studyTopicOf(overTheWire(integrationLeak))!;
    expect(questionNamed(integrationParsed, "Q1").hint_texts).toEqual([]);
  });

  it("범위에서 인출이 끝났으면(통합 DONE) DONE 질문의 정답 글을 그대로 둔다", () => {
    const parsed = studyTopicOf(overTheWire(integrationAt("DONE")));
    expect(questionNamed(parsed!, "Q1").answer_text).toBe(QUESTION_TRUTHS[1].answerText);
  });
});

describe("studyTopicOf — backend 의 표본(topic-contract.json — backend 테스트 자원의 복사)", () => {
  // 복사의 원본: backend `src/test/resources/study/topic-contract.json` — 꼴이 갈리면 이 테스트가 깨진다(명세 고침 2 의 1)
  const samples = JSON.parse(readFileSync(join(process.cwd(), "src/features/study/lib/topic-contract.json"), "utf8")) as
    Record<string, { success: boolean; data: Record<string, unknown> }>;

  it("표본에 상태 넷(connecting · integrating · retrieving · review_locked — S4)이 있다", () => {
    expect(Object.keys(samples).sort()).toEqual(["connecting", "integrating", "retrieving", "review_locked"]);
  });

  it.each(["connecting", "integrating", "retrieving"])("%s 표본을 받아 질문 · 통합이 모두 살아 있다(null 아님)", (name) => {
    const sample = samples[name].data as { sections: { quiz?: unknown[] }[]; integration: { quiz: unknown[] } };
    const parsed = studyTopicOf(samples[name].data);
    expect(parsed).not.toBeNull();
    expect(parsed!.sections.map((section) => section.quiz?.length ?? 0)).toEqual(sample.sections.map((section) => section.quiz?.length ?? 0));
    expect(parsed!.integration).toBeDefined();
    expect(parsed!.integration!.quiz).toHaveLength(sample.integration.quiz.length);
  });

  it.each(["connecting", "integrating", "retrieving"])("%s 표본의 질문 · 통합의 칸 값이 표본과 같다", (name) => {
    const sample = samples[name].data as { sections: { order: number; quiz?: unknown[] }[]; integration: unknown };
    const parsed = studyTopicOf(samples[name].data)!;
    for (const sampleSection of sample.sections.filter((section) => section.quiz !== undefined)) {
      const parsedSection = parsed.sections.find((section) => section.order === sampleSection.order);
      // backend 는 범위의 DONE 에서 hint_texts 칸을 뺀다(고침 3 의 7) — 파서가 빈 목록으로 채우는 것만 받아들인다
      const expected = (sampleSection.quiz as Record<string, unknown>[]).map((question) => ({ hint_texts: [], ...question }));
      expect(parsedSection?.quiz, `절 ${sampleSection.order} 의 quiz`).toEqual(expected);
    }
    // backend 는 CONNECT 전에 connecting_questions 를 싣지 않는다 — 파서가 빈 목록으로 채우는 것만 받아들인다
    expect(parsed.integration).toEqual({ connecting_questions: [], ...(sample.integration as object) });
  });

  it("integrating 표본의 연결 쓰기 = [{ slot, text, submitted_at }] 그대로", () => {
    const parsed = studyTopicOf(samples.integrating.data);
    expect(parsed!.integration!.connections).toEqual((samples.integrating.data.integration as { connections: unknown }).connections);
    expect(parsed!.integration!.connections).toHaveLength(1);
  });

  it("retrieving 표본의 RETRY 질문은 정답 글이 살아 있다", () => {
    const parsed = studyTopicOf(samples.retrieving.data)!;
    const retry = parsed.sections.flatMap((section) => section.quiz ?? []).find((question) => question.state === "RETRY");
    expect(retry?.answer_text).toEqual(expect.any(String));
  });
});

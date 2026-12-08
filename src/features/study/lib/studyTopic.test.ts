import { describe, expect, it } from "vitest";
import { studyTopicOf } from "@/features/study/lib/studyTopic";
import { MY_CONNECTIONS, integrationAt, questionAt, quizOnSection2 } from "@/features/study/lib/studyRetrievalFixtures.testing";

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

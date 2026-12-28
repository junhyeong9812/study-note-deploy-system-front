import { describe, expect, it } from "vitest";
import type { StudyTopicData } from "./studyTopic";
import { sectionCell, stagedCount, workingPlace } from "./sectionCells";
import { studyTopicAt } from "./studyFixtures.testing";
import { integrationAt, questionAt, quizOnSection2 } from "./studyRetrievalFixtures.testing";

const statesOf = (data: StudyTopicData) => data.sections.slice(1).map((section) => sectionCell(section, data).state);

describe("단계 학습의 번호 칸", () => {
  it("끝냄은 네 단계를 모두 거친 절뿐이다 — 열려 있기만 한 읽기 절은 읽기만", () => {
    expect(statesOf(studyTopicAt("start"))).toEqual(["noQuiz", "now", "left", "left"]);
    expect(statesOf(studyTopicAt("contrasted2"))).toEqual(["noQuiz", "done", "now", "left"]);
    expect(sectionCell(studyTopicAt("start").sections[1], studyTopicAt("start")).word).toBe("읽기만");
  });

  it("퀴즈가 남은 절은 읽기가 끝났어도 지금이다", () => {
    const quizzing = quizOnSection2(questionAt(1, "ANSWER"));
    const data = { ...quizzing, sections: quizzing.sections.map((section) => (section.order === 2 ? { ...section, state: "QUIZ" as const } : section)) };
    expect(statesOf(data)).toEqual(["noQuiz", "now", "left", "left"]);
    expect(stagedCount(data)).toEqual({ total: 2, done: 0 });
  });

  it("지금 할 곳 — 절 · 통합 · 모두 끝", () => {
    expect(workingPlace(studyTopicAt("contrasted2"))).toBe("절 3");
    expect(workingPlace(integrationAt("CONNECT"))).toBe("통합");
    expect(workingPlace(integrationAt("DONE"))).toBe("모두 끝");
  });
});

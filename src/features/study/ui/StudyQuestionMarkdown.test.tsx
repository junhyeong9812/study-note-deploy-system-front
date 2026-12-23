// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import type { StudyQuizQuestion, StudyTopicData } from "@/features/study/lib/studyTopic";
import { STUDY_TOPIC, studyTopicAt } from "@/features/study/lib/studyFixtures.testing";
import { integrationAt, questionAt, quizOnSection2 } from "@/features/study/lib/studyRetrievalFixtures.testing";
import {
  CODE_QUESTION, HTML_QUESTION, LINK_QUESTION, expectCodeBlock, expectInlineAndList, expectInlineCode, expectNoRawHtml, expectTopicLink,
} from "@/features/study/lib/questionMarkdown.testing";
import StudyTopicView from "./StudyTopicView";

/*
 * 단계 학습이 질문 글을 마크다운으로 그린다 — 퀴즈 화면(`QuizPanel`)과 같은 글이 같은 꼴로 보인다.
 * - 인출 · 통합의 퀴즈 질문(답 · 확정 · 결과 칸) = `1-question.md` 의 질문 — 코드 블록이 든다.
 * - 읽기 전 질문 · 연결 물음 = `4-study.md` 의 한 줄 글 — 인라인 코드만 든다(코드 블록이 들 수 없다).
 * 코드 블록이 없는 질문의 화면은 `StudyRetrieval` · `StudyTopicView` 의 기존 테스트가 지킨다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

beforeEach(() => {
  fakeFrontRoutes(async (call) => (call.url.pathname === "/api/chat/history"
    ? backendResponse(200, { success: true, data: { messages: [] } })
    : backendRejection(404, "unexpected_path")));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const renderStudyView = (data: StudyTopicData) => render(<StudyTopicView topic={STUDY_TOPIC} initialData={data} />);

const STEPS: [string, StudyQuizQuestion][] = [
  ["답 칸(ANSWER)", questionAt(1, "ANSWER")],
  ["확정 칸(CONFIRM)", questionAt(1, "CONFIRM", { suggestion: { manual: true } })],
  ["결과(RETRY)", questionAt(1, "RETRY")],
  ["결과(DONE)", questionAt(1, "DONE")],
];

/** 절 2 의 Q1 의 글만 바꿔 그린 그 질문의 묶음 */
function renderQuestion(question: StudyQuizQuestion, text: string): HTMLElement {
  renderStudyView(quizOnSection2({ ...question, text }));
  return screen.getByRole("group", { name: "질문 Q1" });
}

describe.each(STEPS)("단계 학습의 퀴즈 질문 글 — %s", (_step, question) => {
  it("코드 블록은 <pre><code> 로 그려지고 그 안의 줄바꿈과 들여쓰기가 그대로다", () => {
    expectCodeBlock(renderQuestion(question, CODE_QUESTION));
  });

  it("인라인 코드 · 굵은 글씨 · 목록이 그려진다", () => {
    expectInlineAndList(renderQuestion(question, CODE_QUESTION));
  });

  it("상대 링크는 그 주제의 글로 풀린다", () => {
    expectTopicLink(renderQuestion(question, LINK_QUESTION), STUDY_TOPIC);
  });

  it("날 HTML 은 요소로 그려지지 않고 javascript: 링크도 없다", () => {
    expectNoRawHtml(renderQuestion(question, HTML_QUESTION));
  });
});

it("단계 학습의 답을 쓰는 동안 질문 글을 다시 그리지 않는다", () => {
  const scope = renderQuestion(questionAt(1, "ANSWER"), LINK_QUESTION);
  const link = screen.getByRole("link", { name: "정리 글" });
  fireEvent.change(screen.getByRole("textbox", { name: "내 답" }), { target: { value: "쓰는 중" } });
  expect(scope.contains(link), "링크 요소가 새로 만들어졌다 — 글자마다 질문을 다시 그린다").toBe(true);
});

describe("단계 학습의 한 줄 질문 — 읽기 전 질문 · 연결 물음", () => {
  const INLINE_QUESTION = "한줄질문표지: `wait` 는 락을 언제 놓는가?";

  function renderPreReadingQuestion(text: string): HTMLElement {
    const data = studyTopicAt("start");
    renderStudyView({
      ...data, sections: data.sections.map((section) => (section.state === "PREDICT" ? { ...section, pre_reading_question: text } : section)),
    });
    return screen.getByRole("region", { name: /^절 2/ });
  }

  function renderConnectingQuestion(state: "CONNECT" | "DONE", text: string): HTMLElement {
    const data = integrationAt(state);
    renderStudyView({ ...data, integration: { ...data.integration!, connecting_questions: [text] } });
    return screen.getByRole("region", { name: "통합" });
  }

  it("예측 칸의 읽기 전 질문의 인라인 코드가 그려진다", () => {
    expectInlineCode(renderPreReadingQuestion(INLINE_QUESTION), "wait");
  });

  it.each(["CONNECT", "DONE"] as const)("통합(%s)의 연결 물음의 인라인 코드가 그려진다", (state) => {
    expectInlineCode(renderConnectingQuestion(state, INLINE_QUESTION), "wait");
  });

  it("읽기 전 질문의 상대 링크는 그 주제의 글로 풀린다", () => {
    expectTopicLink(renderPreReadingQuestion(LINK_QUESTION), STUDY_TOPIC);
  });

  it.each(["CONNECT", "DONE"] as const)("통합(%s)의 연결 물음의 상대 링크는 그 주제의 글로 풀린다", (state) => {
    expectTopicLink(renderConnectingQuestion(state, LINK_QUESTION), STUDY_TOPIC);
  });

  it("읽기 전 질문의 날 HTML 은 요소로 그려지지 않는다", () => {
    expectNoRawHtml(renderPreReadingQuestion(HTML_QUESTION));
  });

  it.each(["CONNECT", "DONE"] as const)("통합(%s)의 연결 물음의 날 HTML 은 요소로 그려지지 않는다", (state) => {
    expectNoRawHtml(renderConnectingQuestion(state, HTML_QUESTION));
  });
});

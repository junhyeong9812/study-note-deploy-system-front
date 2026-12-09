// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { studyTopicOf, type StudyQuizQuestion, type StudyTopicData } from "@/features/study/lib/studyTopic";
import { STUDY_TOPIC, submittedStudyTopic } from "@/features/study/lib/studyFixtures.testing";
import {
  NEW_QUESTION_TRUTHS, QUESTION_TRUTHS, integrationAt, newQuestionAt, questionAt, quizOnSection2,
} from "@/features/study/lib/studyRetrievalFixtures.testing";
import StudyTopicView from "./StudyTopicView";

/*
 * 새 질문 `N<k>`(명세(study-note) "조각 5 의 계약 — 새 질문 N 을 받는다"의 6 · "고침 1"의 3 · 6 · "고침 1 의 덧붙임" (라)).
 * front 는 질문의 이름을 불투명한 글자로 다룬다 — 새 질문은 기존 질문과 같은 칸으로 그려지고, 요청의 `question` 에 받은 이름 그대로 실린다.
 * 한 절에 `Q3` 과 `N3`(같은 수)이 함께 있어도 서로의 입력 · 상태 · 낸 답이 섞이지 않는다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
const N3 = NEW_QUESTION_TRUTHS.N3;
const N2 = NEW_QUESTION_TRUTHS.N2;
const Q3_ANSWER = "모드가 막고 정해진 길이 허락한다";
const N3_DRAFT = "커널 모드에서만 실행되는 명령이다";

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];

const ok = (data: StudyTopicData) => backendResponse(200, { success: true, data });
const submitted = (data: StudyTopicData) => ok(submittedStudyTopic(data, false));
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);

/** 절 2 의 퀴즈 = `[Q3, N3]`(`- 퀴즈: Q3, N3` 의 차례) · 통합 = 잠긴 `N2` */
function mixedSection2(q3: StudyQuizQuestion, n3: StudyQuizQuestion): StudyTopicData {
  const data = quizOnSection2(q3, [n3]);
  return { ...data, integration: { ...data.integration!, quiz: [newQuestionAt("N2", "LOCKED")] } };
}

/** 서버가 받은 응답처럼 — JSON 으로 오가고 파서를 거친 것(파서가 이름을 거절하면 null) */
const parsed = (data: StudyTopicData) => studyTopicOf(JSON.parse(JSON.stringify(data)));

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    if (reply) return reply(call);
    switch (call.url.pathname) {
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const renderStudyView = (data: StudyTopicData) => render(<StudyTopicView topic={STUDY_TOPIC} initialData={parsed(data)} />);
const group = (name: string) => screen.getByRole("group", { name: `질문 ${name}` });
const answerBox = (name: string) => within(group(name)).getByRole("textbox", { name: "내 답" });
async function typeInto(user: ReturnType<typeof userEvent.setup>, box: HTMLElement, text: string) {
  await user.click(box);
  await user.paste(text);
}

describe("새 질문 N — 파서", () => {
  it("절 · 통합의 퀴즈에서 question 이 'N3' · 'N2' 인 질문을 받고 이름 · 차례를 그대로 둔다", () => {
    const section = parsed(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    expect(section, "N 이름이 든 주제 상태를 거절하면 안 된다").not.toBeNull();
    expect(section!.sections.find((candidate) => candidate.order === 2)!.quiz!.map((question) => question.question)).toEqual(["Q3", "N3"]);
    expect(section!.integration!.quiz.map((question) => question.question)).toEqual(["N2"]);
  });

  it("끝난(DONE) 새 질문의 정답 글(`- <요소>` 목록)을 글자 그대로 둔다", () => {
    const done = parsed(integrationAt("DONE", newQuestionAt("N2", "DONE")));
    const question = done!.integration!.quiz[0];
    expect(question.question).toBe("N2");
    expect(question.answer_text).toBe(N2.answerText);
    expect(question.answer_text).toBe(`- ${N2.elements[0]}\n- ${N2.elements[1]}`);
  });
});

describe("새 질문 N — 절의 퀴즈 [Q3, N3]", () => {
  it("N3 은 Q3 과 같은 칸으로 그려진다 — 질문 묶음 · 인출 제목 · 질문 글 · 내 답 · 힌트 보기 · 답 내기 · 포기", () => {
    renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    for (const [name, text] of [["Q3", QUESTION_TRUTHS[3].text], ["N3", N3.text]] as const) {
      const scope = group(name);
      expect(within(scope).getByRole("heading", { name: /^인출/ })).toBeInTheDocument();
      expect(scope.textContent).toContain(text);
      expect(within(scope).getByRole("textbox", { name: "내 답" })).toHaveValue("");
      for (const button of ["힌트 보기", "답 내기", "포기하고 정답 보기"]) expect(within(scope).getByRole("button", { name: button })).toBeInTheDocument();
    }
    // 차례는 `- 퀴즈:` 에 적힌 그대로(Q3 다음 N3)
    const names = screen.getAllByRole("group").map((element) => element.getAttribute("aria-label")).filter((label) => label?.startsWith("질문 "));
    expect(names).toEqual(["질문 Q3", "질문 N3"]);
  });

  it("Q3 과 N3 은 React 의 키가 겹치지 않는다(같은 수여도 다른 칸)", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
      const duplicateKey = errors.mock.calls.filter((args) => args.map(String).join(" ").includes("same key"));
      expect(duplicateKey).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  it("N3 의 '답 내기'는 question: 'N3' 과 N3 칸의 글을 보낸다", async () => {
    const user = userEvent.setup();
    replies["/api/study/answers"] = (call) =>
      submitted(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
    renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    await typeInto(user, answerBox("N3"), N3_DRAFT);
    await user.click(within(group("N3")).getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ question: "N3", answer: N3_DRAFT, topic: STUDY_TOPIC });
    // 확정 칸 — N3 의 요소마다 있음 · 없음
    await waitFor(() => expect(within(group("N3")).getByRole("radiogroup", { name: N3.elements[0] })).toBeInTheDocument(), WAIT);
    expect(within(group("N3")).getAllByRole("radiogroup")).toHaveLength(N3.elements.length);
  });

  it("N3 의 '힌트 보기'는 question: 'N3' 을 보내고, 연 힌트는 N3 칸에만 보인다", async () => {
    const user = userEvent.setup();
    replies["/api/study/hints"] = () => submitted(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER", { hintsOpened: 1 })));
    renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    await typeInto(user, answerBox("N3"), N3_DRAFT);
    await user.click(within(group("N3")).getByRole("button", { name: "힌트 보기" }));
    await waitFor(() => expect(postsTo("/api/study/hints")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/hints")[0]).toMatchObject({ question: "N3", draft: N3_DRAFT });
    await waitFor(() => expect(group("N3").textContent).toContain(N3.hints[0]), WAIT);
    expect(group("Q3").textContent).not.toContain(N3.hints[0]);
  });

  it("Q3 과 N3 은 서로의 입력 · 상태 · 낸 답이 섞이지 않는다 — Q3 을 내 확정 칸이 서도 N3 의 쓰던 글은 그 칸에 남는다", async () => {
    const user = userEvent.setup();
    replies["/api/study/answers"] = (call) => {
      const body = bodyOf(call);
      return body.question === "Q3"
        ? submitted(mixedSection2(questionAt(3, "CONFIRM", { attemptId: String(body.attempt_id) }), newQuestionAt("N3", "ANSWER")))
        : submitted(mixedSection2(questionAt(3, "CONFIRM"), newQuestionAt("N3", "CONFIRM", { attemptId: String(body.attempt_id) })));
    };
    renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    await typeInto(user, answerBox("N3"), N3_DRAFT);
    await typeInto(user, answerBox("Q3"), Q3_ANSWER);
    expect(answerBox("N3")).toHaveValue(N3_DRAFT);
    await user.click(within(group("Q3")).getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(within(group("Q3")).getByRole("radiogroup", { name: QUESTION_TRUTHS[3].elements[0] })).toBeInTheDocument(), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ question: "Q3", answer: Q3_ANSWER });
    // Q3 의 확정 칸에 Q3 의 낸 답 · N3 은 여전히 답 칸이고 쓰던 글이 남는다
    expect(group("Q3").textContent).toContain(Q3_ANSWER);
    expect(answerBox("N3")).toHaveValue(N3_DRAFT);
    expect(within(group("N3")).queryAllByRole("radiogroup")).toHaveLength(0);
    expect(group("N3").textContent).not.toContain(Q3_ANSWER);
    // N3 을 내면 N3 의 글로 · 이름 N3
    await user.click(within(group("N3")).getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(2), WAIT);
    expect(postsTo("/api/study/answers")[1]).toMatchObject({ question: "N3", answer: N3_DRAFT });
    await waitFor(() => expect(within(group("N3")).getByRole("radiogroup", { name: N3.elements[0] })).toBeInTheDocument(), WAIT);
    expect(group("N3").textContent).toContain(N3_DRAFT);
    expect(group("Q3").textContent).not.toContain(N3_DRAFT);
  });

  it("N3 의 확정은 그 시도의 요소 수만큼 보내고, 끝난(DONE) N3 은 결과 · 정답 글(요소마다 한 줄)을 보인다", async () => {
    const user = userEvent.setup();
    const attemptId = "33333333-4444-4555-8666-777777777777";
    replies["/api/study/suggestions"] = () => backendRejection(503, "suggestion_unavailable");
    replies["/api/study/confirmations"] = () =>
      submitted(mixedSection2(questionAt(3, "DONE"), newQuestionAt("N3", "DONE", { grade: "CORRECT" })));
    renderStudyView(mixedSection2(questionAt(3, "DONE"), newQuestionAt("N3", "CONFIRM", { attemptId })));
    for (const element of N3.elements) {
      await user.click(within(within(group("N3")).getByRole("radiogroup", { name: element })).getByRole("radio", { name: "있음" }));
    }
    await user.click(within(group("N3")).getByRole("button", { name: "확정하기" }));
    await waitFor(() => expect(postsTo("/api/study/confirmations")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/confirmations")[0]).toEqual({ attempt_id: attemptId, elements: [true, true, true] });
    await waitFor(() => expect(within(group("N3")).getByRole("heading", { name: /^결과 — 맞음/ })).toBeInTheDocument(), WAIT);
    const shown = group("N3").textContent ?? "";
    for (const element of N3.elements) expect(shown).toContain(element);
    // 받은 정답 글을 글자 그대로 보인다(목록의 꼴로 그리는지는 브라우저 확인의 몫)
    const answerQuote = Array.from(group("N3").querySelectorAll("blockquote")).map((element) => element.textContent);
    expect(answerQuote).toContain(N3.answerText);
  });

  it("N3 의 포기는 question: 'N3' · give_up: true 를 보낸다", async () => {
    const user = userEvent.setup();
    replies["/api/study/answers"] = () => submitted(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "DONE", { grade: "WRONG", gaveUp: true })));
    renderStudyView(mixedSection2(questionAt(3, "ANSWER"), newQuestionAt("N3", "ANSWER")));
    await user.click(within(group("N3")).getByRole("button", { name: "포기하고 정답 보기" }));
    await user.click(within(group("N3")).getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ question: "N3", give_up: true });
    expect(postsTo("/api/study/answers")[0]).not.toHaveProperty("answer");
  });
});

describe("새 질문 N — 통합 퀴즈가 새 질문뿐인 주제", () => {
  it("통합에 N2 가 기존 질문과 같은 칸으로 서고, 답은 question: 'N2' 로 간다", async () => {
    const user = userEvent.setup();
    replies["/api/study/answers"] = (call) => submitted(integrationAt("QUIZ", newQuestionAt("N2", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
    replies["/api/study/suggestions"] = () => backendRejection(503, "suggestion_unavailable");
    renderStudyView(integrationAt("QUIZ", newQuestionAt("N2", "ANSWER")));
    const integration = screen.getByRole("region", { name: "통합" });
    const scope = within(integration).getByRole("group", { name: "질문 N2" });
    expect(scope.textContent).toContain(N2.text);
    await typeInto(user, within(scope).getByRole("textbox", { name: "내 답" }), "모드가 막고 길이 허락해서 짝을 이룬다");
    await user.click(within(scope).getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ question: "N2", topic: STUDY_TOPIC });
    await waitFor(() => expect(within(group("N2")).getAllByRole("radiogroup")).toHaveLength(N2.elements.length), WAIT);
  });

  it("끝난 통합의 N2 는 결과와 정답 글을 보인다", () => {
    renderStudyView(integrationAt("DONE", newQuestionAt("N2", "DONE", { grade: "PARTIAL" })));
    const scope = group("N2");
    expect(within(scope).getByRole("heading", { name: /^결과 — 부분/ })).toBeInTheDocument();
    for (const element of N2.elements) expect(scope.textContent).toContain(element);
  });
});

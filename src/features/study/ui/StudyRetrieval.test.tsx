// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import { STUDY_TOPIC, studyTopicAt, submittedStudyTopic, truthOf } from "@/features/study/lib/studyFixtures.testing";
import {
  CONNECTING_QUESTIONS, MY_CONNECTION, QUESTION_TRUTHS, SUGGESTED_Q1, TEST_ATTEMPT_ID, bodyMarkOf, hiddenMarksBeforeAttempt, integrationAt, questionAt,
  quizOnSection2, quizOnSection3,
} from "@/features/study/lib/studyRetrievalFixtures.testing";
import StudyTopicView from "./StudyTopicView";

/*
 * 단계 학습 조각 3b(S3b — 인출 → 통합)의 화면. 정본: 명세(study-note) "조각 3b 의 계약"의 front 와 "고침 1"(4 · 5 · 9 · 10 · 11 · 19).
 * 3a 와 같이 화면은 받은 주제 상태로 서고, 낸 뒤에는 응답의 주제 상태로 다시 그린다. 가짜는 브라우저가 부르는 front 의 `/api/…`.
 * DOM 의 약속은 `TESTING-study-retrieve.md`.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MY_DRAFT = "CPU 가 확인하고 막아서 예외가 난다";
const MY_ANSWER = "예외가 나고 커널이 그 예외를 처리한다";
const [ELEMENT_1A, ELEMENT_1B] = QUESTION_TRUTHS[1].elements;

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];

const ok = (data: StudyTopicData) => backendResponse(200, { success: true, data });
const submitted = (data: StudyTopicData, already = false) => ok(submittedStudyTopic(data, already));
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/study/topic"] = () => ok(quizOnSection2(questionAt(1, "ANSWER")));
  replies["/api/study/hints"] = () => submitted(quizOnSection2(questionAt(1, "ANSWER", { hintsOpened: 1 })));
  replies["/api/study/answers"] = (call) => submitted(quizOnSection2(questionAt(1, "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
  replies["/api/study/suggestions"] = (call) =>
    submitted(quizOnSection2(questionAt(1, "CONFIRM", { attemptId: String(bodyOf(call).attempt_id), suggestion: SUGGESTED_Q1 })));
  replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "DONE", { grade: "PARTIAL" })));
  replies["/api/study/connections"] = () => submitted(integrationAt("QUIZ"));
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

// ---- 도우미 ----

const renderStudyView = (data: StudyTopicData) => render(<StudyTopicView topic={STUDY_TOPIC} initialData={data} />);
const sectionRegion = (order: number) => screen.getByRole("region", { name: new RegExp(`^절 ${order}(: |$)`) });
const integrationRegion = () => screen.getByRole("region", { name: "통합" });
const answerBox = (scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("textbox", { name: "내 답" });
const hintButton = (scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("button", { name: "힌트 보기" });
const answerButton = (scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("button", { name: "답 내기" });
const giveUpButton = (scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("button", { name: "포기하고 정답 보기" });
const confirmButton = (scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("button", { name: "확정하기" });
const elementGroup = (element: string, scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("radiogroup", { name: element });
const elementChoice = (element: string, choice: "있음" | "없음") => within(elementGroup(element)).getByRole("radio", { name: choice });
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);
const getsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "GET");
const wholeText = () => document.body.textContent ?? "";
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

async function expectNotice(pattern: RegExp) {
  await waitFor(() => expect(screen.getAllByRole("status").map((element) => element.textContent ?? "").join(" | ")).toMatch(pattern), WAIT);
}
async function typeInto(user: ReturnType<typeof userEvent.setup>, box: HTMLElement, text: string) {
  await user.click(box);
  await user.paste(text);
}
function expectNoMarks(marks: string[]) {
  for (const mark of marks) expect(wholeText(), mark).not.toContain(mark);
}
/** 답을 내 확정 칸이 설 때까지 */
async function answerQ1(user: ReturnType<typeof userEvent.setup>) {
  await typeInto(user, answerBox(), MY_ANSWER);
  await user.click(answerButton());
  await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
  await waitFor(() => expect(elementGroup(ELEMENT_1A)).toBeInTheDocument(), WAIT);
}

// ---- 인출 칸 ----

describe("3b 인출 — 시도 전의 칸", () => {
  it("대조를 낸 절 아래 '인출' 단계 제목 · 질문 · '내 답' 칸 · '힌트 보기' · '답 내기' · '포기하고 정답 보기'가 있다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    const region = sectionRegion(2);
    expect(within(region).getByRole("heading", { name: /^인출/ })).toBeInTheDocument();
    expect(region.textContent).toContain(QUESTION_TRUTHS[1].text);
    expect(answerBox()).toHaveValue("");
    expect(hintButton()).toBeInTheDocument();
    expect(answerButton()).toBeInTheDocument();
    expect(giveUpButton()).toBeInTheDocument();
  });

  it("시도 전에는 요소 · 정답 글 · 힌트 칸이 화면에 없다 · 인출 중인 절의 글도 없다(제목은 남는다)", () => {
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    expect(sectionRegion(2).textContent, "빈 화면에서 거저 통과하지 않게 — 질문이 먼저 있어야 한다").toContain(QUESTION_TRUTHS[1].text);
    expect(sectionRegion(2)).toHaveAccessibleName(`절 2: ${truthOf(2).title}`);
    expectNoMarks([...hiddenMarksBeforeAttempt(1), bodyMarkOf(2)]);
  });

  it("backend 가 시도 전의 질문에 요소 · 정답 글 · 열지 않은 힌트를 잘못 실어도 화면은 상태로 걸러 그리지 않는다", () => {
    const leaky = quizOnSection2({
      ...questionAt(1, "ANSWER", { hintsOpened: 1 }), elements: QUESTION_TRUTHS[1].elements, answer_text: QUESTION_TRUTHS[1].answerText,
      hint_texts: QUESTION_TRUTHS[1].hints,
    });
    leaky.sections = leaky.sections.map((section) => (section.order === 2 ? { ...section, markdown: truthOf(2).markdown } : section));
    renderStudyView(leaky);
    expect(wholeText()).toContain(QUESTION_TRUTHS[1].hints[0]);
    expectNoMarks([...hiddenMarksBeforeAttempt(1, 1), bodyMarkOf(2)]);
  });

  it("의견(/api/quiz/opinions)의 단추가 학습 화면에 없다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "RETRY")));
    expect(within(sectionRegion(2)).getByRole("button", { name: "도움 없이 한 번 더" })).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: /의견/ })).toEqual([]);
  });
});

describe("3b 인출 — 힌트", () => {
  it.each([
    ["빈 칸", "", true],
    ["공백을 뺀 9자", "가 나 다 라 마 바 사 아 자", true],
    ["공백을 뺀 10자", "가 나 다 라 마 바 사 아 자 차", false],
  ])("초안이 %s 이면 '힌트 보기' 잠김 = %s", async (_label, text, locked) => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    if (text) await typeInto(user, answerBox(), text);
    if (locked) expect(hintButton()).toBeDisabled();
    else expect(hintButton()).toBeEnabled();
  });

  it("누르면 POST /api/study/hints = { hint_id(UUID), topic, question, draft } · 응답의 상태로 첫 힌트만 보인다", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await typeInto(user, answerBox(), MY_DRAFT);
    await user.click(hintButton());
    await waitFor(() => expect(postsTo("/api/study/hints")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/hints")[0]).toEqual({ hint_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, question: "Q1", draft: MY_DRAFT });
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].hints[0]), WAIT);
    expectNoMarks(hiddenMarksBeforeAttempt(1, 1));
  });

  it("힌트를 연 뒤 칸의 글이 그 초안과 같으면 '힌트 보기'가 잠기고, 글을 바꾸면 풀린다 · 쓴 글은 칸에 남는다", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await typeInto(user, answerBox(), MY_DRAFT);
    await user.click(hintButton());
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].hints[0]), WAIT);
    expect(answerBox()).toHaveValue(MY_DRAFT);
    expect(hintButton()).toBeDisabled();
    await user.type(answerBox(), " 그리고 커널");
    expect(hintButton()).toBeEnabled();
  });

  it("세 칸을 다 열었으면 '힌트 보기'가 없거나 잠겨 있다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER", { hintsOpened: 3 })));
    for (const hint of QUESTION_TRUTHS[1].hints) expect(sectionRegion(2).textContent).toContain(hint);
    const button = within(sectionRegion(2)).queryByRole("button", { name: "힌트 보기" });
    if (button) expect(button).toBeDisabled();
  });
});

describe("3b 인출 — 답과 확정", () => {
  it("답 칸이 비면 '답 내기'가 잠긴다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    expect(answerButton()).toBeDisabled();
  });

  it("답을 내면 POST /api/study/answers = { attempt_id(UUID), topic, question, answer } · 확정 칸에 요소마다 '있음' · '없음'", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    expect(postsTo("/api/study/answers")[0]).toEqual({ attempt_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, question: "Q1", answer: MY_ANSWER });
    expect(within(sectionRegion(2)).getByRole("heading", { name: /^확정/ })).toBeInTheDocument();
    for (const element of QUESTION_TRUTHS[1].elements) {
      expect(within(elementGroup(element)).getByRole("radio", { name: "있음" })).toBeInTheDocument();
      expect(within(elementGroup(element)).getByRole("radio", { name: "없음" })).toBeInTheDocument();
    }
  });

  it("확정 칸이 서면 그 시도의 attempt_id 로 제안을 청한다(POST /api/study/suggestions = { attempt_id })", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await waitFor(() => expect(postsTo("/api/study/suggestions")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/suggestions")[0]).toEqual({ attempt_id: postsTo("/api/study/answers")[0].attempt_id });
  });

  it("제안을 기다리는 동안 알림(살피는 중) · 칸은 비어 있고 다 고르기 전에는 '확정하기'가 잠긴다", async () => {
    replies["/api/study/suggestions"] = () => new Promise<Response>(() => {});
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await expectNotice(/살피는/);
    for (const element of QUESTION_TRUTHS[1].elements) {
      for (const choice of ["있음", "없음"] as const) expect(elementChoice(element, choice)).not.toBeChecked();
    }
    expect(confirmButton()).toBeDisabled();
    await user.click(elementChoice(ELEMENT_1A, "있음"));
    expect(confirmButton()).toBeDisabled();
    await user.click(elementChoice(ELEMENT_1B, "없음"));
    expect(confirmButton()).toBeEnabled();
  });

  it("제안이 오면 칸을 채우고 근거 구절을 보인다", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await waitFor(() => expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked(), WAIT);
    expect(elementChoice(ELEMENT_1B, "없음")).toBeChecked();
    expect(elementGroup(ELEMENT_1A).textContent).toContain("예외가 난다");
  });

  it("제안은 학습자가 아직 고르지 않은 칸만 채운다 — 먼저 고른 칸은 그대로", async () => {
    let release: (response: Response) => void = () => {};
    replies["/api/study/suggestions"] = () => new Promise<Response>((resolve) => { release = resolve; });
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await user.click(elementChoice(ELEMENT_1A, "없음"));
    const attemptId = String(postsTo("/api/study/answers")[0].attempt_id);
    await act(async () => release(submitted(quizOnSection2(questionAt(1, "CONFIRM", { attemptId, suggestion: SUGGESTED_Q1 })))));
    await waitFor(() => expect(elementChoice(ELEMENT_1B, "없음")).toBeChecked(), WAIT);
    expect(elementChoice(ELEMENT_1A, "없음")).toBeChecked();
    expect(elementChoice(ELEMENT_1A, "있음")).not.toBeChecked();
  });

  it.each<[string, () => Response]>([
    ["503 과 error.manual", () => backendResponse(503, { success: false, error: { code: "claude_busy", manual: true } })],
    ["429 한도와 error.manual", () => backendResponse(429, { success: false, error: { code: "grading_limit", manual: true } })],
    ["닿지 못함", () => backendRejection(503, "backend_unreachable")],
    ["성공이지만 suggestion.manual", () => submitted(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: { manual: true } })))],
  ])("제안이 실패하면(%s) '직접 골라' 알림 · 칸은 비고 학습자가 골라 확정할 수 있다", async (_label, reply) => {
    replies["/api/study/suggestions"] = reply;
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await expectNotice(/직접 골라/);
    expect(elementChoice(ELEMENT_1A, "있음")).not.toBeChecked();
    await user.click(elementChoice(ELEMENT_1A, "있음"));
    await user.click(elementChoice(ELEMENT_1B, "있음"));
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/study/confirmations")).toHaveLength(1), WAIT);
  });

  it("확정하면 POST /api/study/confirmations = { attempt_id, elements: [있음이면 true …] }", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await waitFor(() => expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked(), WAIT);
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/study/confirmations")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/confirmations")[0]).toEqual({ attempt_id: postsTo("/api/study/answers")[0].attempt_id, elements: [true, false] });
  });

  it("제안이 확정 뒤에 늦게 와도 낸 확정과 그 뒤의 화면을 바꾸지 않는다", async () => {
    let release: (response: Response) => void = () => {};
    replies["/api/study/suggestions"] = () => new Promise<Response>((resolve) => { release = resolve; });
    replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "RETRY", { grade: "WRONG" })));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await user.click(elementChoice(ELEMENT_1A, "없음"));
    await user.click(elementChoice(ELEMENT_1B, "없음"));
    await user.click(confirmButton());
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText), WAIT);
    const attemptId = String(postsTo("/api/study/answers")[0].attempt_id);
    await act(async () => release(submitted(quizOnSection2(questionAt(1, "CONFIRM", { attemptId, suggestion: SUGGESTED_Q1 })))));
    await settle();
    expect(postsTo("/api/study/confirmations")).toEqual([{ attempt_id: attemptId, elements: [false, false] }]);
    expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(within(sectionRegion(2)).queryByRole("radiogroup")).toBeNull();
    expect(within(sectionRegion(2)).getByRole("button", { name: "도움 없이 한 번 더" })).toBeInTheDocument();
  });
});

describe("3b 인출 — 결과 · 한 번 더 · 포기", () => {
  it.each([["CORRECT", "맞음"], ["PARTIAL", "부분"], ["WRONG", "틀림"]] as const)("결과(%s)는 '%s' 로 보인다", (grade, word) => {
    renderStudyView(quizOnSection2(questionAt(1, grade === "CORRECT" ? "DONE" : "RETRY", { grade })));
    expect(within(sectionRegion(2)).getByRole("heading", { name: /^결과/ })).toBeInTheDocument();
    expect(sectionRegion(2).textContent).toContain(word);
  });

  it("맞음이 아니면(RETRY) 정답 글과 '도움 없이 한 번 더'", () => {
    renderStudyView(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" })));
    expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(within(sectionRegion(2)).getByRole("button", { name: "도움 없이 한 번 더" })).toBeInTheDocument();
  });

  it("'도움 없이 한 번 더'를 누르면 새 답 칸 — 그 화면에 정답 글 · 힌트 · '힌트 보기'가 없다 · 새 attempt_id 로 낸다", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "RETRY", { grade: "WRONG", hintsOpened: 2 })));
    await user.click(within(sectionRegion(2)).getByRole("button", { name: "도움 없이 한 번 더" }));
    expect(answerBox()).toHaveValue("");
    expect(wholeText()).not.toContain(QUESTION_TRUTHS[1].answerText.split(":")[0]);
    for (const hint of QUESTION_TRUTHS[1].hints) expect(wholeText()).not.toContain(hint.split(":")[0]);
    expect(within(sectionRegion(2)).queryByRole("button", { name: "힌트 보기" })).toBeNull();
    replies["/api/study/answers"] = (call) =>
      submitted(quizOnSection2(questionAt(1, "CONFIRM", { attemptId: String(bodyOf(call).attempt_id), ordinal: 2 })));
    await typeInto(user, answerBox(), MY_ANSWER);
    await user.click(answerButton());
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ topic: STUDY_TOPIC, question: "Q1", answer: MY_ANSWER });
    expect(postsTo("/api/study/answers")[0].attempt_id).toMatch(UUID);
    expect(postsTo("/api/study/answers")[0].attempt_id).not.toBe(questionAt(1, "CONFIRM").attempt_id);
  });

  it("'포기하고 정답 보기'는 확인을 한 번 거친다 — 처음 누름은 요청을 보내지 않고, '확인: 포기하고 정답 보기'로 보낸다", async () => {
    replies["/api/study/answers"] = () => submitted(quizOnSection2(questionAt(1, "DONE", { grade: "WRONG", gaveUp: true })));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await user.click(giveUpButton());
    await settle();
    expect(postsTo("/api/study/answers")).toEqual([]);
    await user.click(within(sectionRegion(2)).getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toEqual({ attempt_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, question: "Q1", give_up: true });
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText), WAIT);
    expect(sectionRegion(2).textContent).toContain("포기");
  });

  it("맞음 · 포기로 끝난(DONE) 질문은 결과와 정답 글을 보이고 답 칸이 없다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "DONE", { grade: "WRONG", gaveUp: true })));
    expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(within(sectionRegion(2)).queryByRole("textbox", { name: "내 답" })).toBeNull();
  });
});

describe("3b 차례 — 절의 퀴즈가 끝나야 다음 절", () => {
  it("절 2 의 퀴즈가 끝나지 않았으면 절 3 은 잠기고 예측 칸이 없다", () => {
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM")));
    expect(confirmButton()).toBeInTheDocument();
    expect(sectionRegion(3)).toHaveAccessibleName("절 3");
    expect(screen.queryByRole("textbox", { name: "내 예측" })).toBeNull();
  });

  it("확정의 응답에서 퀴즈가 끝나면(DONE) 다음 절의 예측 칸이 나온다", async () => {
    replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "DONE")));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    await waitFor(() => expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked(), WAIT);
    await user.click(confirmButton());
    await waitFor(() => expect(within(sectionRegion(3)).getByRole("textbox", { name: "내 예측" })).toBeInTheDocument(), WAIT);
  });

  it("새로 고친 CONFIRM 의 상태에 저장된 제안이 있으면 그것으로 칸을 채운다(제안을 다시 청하지 않아도 된다)", async () => {
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked();
    expect(elementChoice(ELEMENT_1B, "없음")).toBeChecked();
  });
});

describe("3b 통합 — 모든 절 뒤 연결 쓰기 → 통합 퀴즈", () => {
  it("통합이 잠겨 있으면(LOCKED) 연결 쓰기 칸이 없다", () => {
    renderStudyView(quizOnSection3(questionAt(2, "ANSWER")));
    expect(answerBox(sectionRegion(3))).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "연결 쓰기 1" })).toBeNull();
  });

  it("CONNECT — 영역 '통합'에 연결 물음과 '연결 쓰기 1' 칸 · 공백을 뺀 10자 아래면 '연결 쓰기 내기' 잠김", async () => {
    const user = userEvent.setup();
    renderStudyView(integrationAt("CONNECT"));
    expect(integrationRegion().textContent).toContain(CONNECTING_QUESTIONS[0]);
    const box = within(integrationRegion()).getByRole("textbox", { name: "연결 쓰기 1" });
    const submit = within(integrationRegion()).getByRole("button", { name: "연결 쓰기 내기" });
    expect(submit).toBeDisabled();
    await typeInto(user, box, "가 나 다 라 마 바 사 아 자");
    expect(submit).toBeDisabled();
    await user.type(box, "차");
    expect(submit).toBeEnabled();
  });

  it("내면 POST /api/study/connections = { connection_id(UUID), topic, texts } · 응답으로 통합 퀴즈가 열리고 네 단계 절의 글이 가려진다", async () => {
    const user = userEvent.setup();
    renderStudyView(integrationAt("CONNECT"));
    await typeInto(user, within(integrationRegion()).getByRole("textbox", { name: "연결 쓰기 1" }), MY_CONNECTION);
    await user.click(within(integrationRegion()).getByRole("button", { name: "연결 쓰기 내기" }));
    await waitFor(() => expect(postsTo("/api/study/connections")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/connections")[0]).toEqual({ connection_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, texts: [MY_CONNECTION] });
    await waitFor(() => expect(integrationRegion().textContent).toContain(QUESTION_TRUTHS[3].text), WAIT);
    expect(answerBox(integrationRegion())).toHaveValue("");
    expectNoMarks([...hiddenMarksBeforeAttempt(3), bodyMarkOf(2), bodyMarkOf(3)]);
  });

  it("통합 퀴즈는 절의 퀴즈와 같은 흐름 — 답을 내면 확정 칸", async () => {
    replies["/api/study/answers"] = (call) => {
      const data = integrationAt("QUIZ", questionAt(3, "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) }));
      return submitted(data);
    };
    replies["/api/study/suggestions"] = () => backendResponse(503, { success: false, error: { code: "claude_busy", manual: true } });
    const user = userEvent.setup();
    renderStudyView(integrationAt("QUIZ"));
    await typeInto(user, answerBox(integrationRegion()), MY_ANSWER);
    await user.click(answerButton(integrationRegion()));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ question: "Q3", topic: STUDY_TOPIC });
    await waitFor(() => expect(within(integrationRegion()).getByRole("radiogroup", { name: QUESTION_TRUTHS[3].elements[0] })).toBeInTheDocument(), WAIT);
  });
});

describe("3b 단계 표시 — 화면 위 ① 예측 ② 대조 ③ 인출 ④ 통합", () => {
  const stageList = () => screen.getByRole("list", { name: "학습 단계" });
  const currentStage = () => within(stageList()).getAllByRole("listitem").filter((item) => item.getAttribute("aria-current") === "step");

  it.each<[string, () => StudyTopicData, string]>([
    ["처음(절 2 예측 차례)", () => studyTopicAt("start"), "① 예측"],
    ["절 2 대조 차례", () => studyTopicAt("predicted2"), "② 대조"],
    ["절 2 의 퀴즈", () => quizOnSection2(questionAt(1, "ANSWER")), "③ 인출"],
    ["통합", () => integrationAt("CONNECT"), "④ 통합"],
  ])("%s — 단계 넷이 차례대로 있고 지금 단계(aria-current=step)는 '%s'", (_label, data, current) => {
    renderStudyView(data());
    const texts = within(stageList()).getAllByRole("listitem").map((item) => item.textContent ?? "");
    for (const [index, stage] of ["① 예측", "② 대조", "③ 인출", "④ 통합"].entries()) expect(texts[index]).toContain(stage);
    expect(currentStage()).toHaveLength(1);
    expect(currentStage()[0].textContent).toContain(current);
  });

  it.each<[string, () => StudyTopicData, number]>([
    ["처음", () => studyTopicAt("start"), 0],
    ["절 2 의 퀴즈가 끝남", () => quizOnSection2(questionAt(1, "DONE")), 1],
    ["모든 네 단계 절이 끝남", () => integrationAt("CONNECT"), 2],
  ])("%s — '네 단계 절 2 가운데 %i' · '끝낸 주제'라는 말이 없다", (_label, data, passed) => {
    renderStudyView(data());
    expect(wholeText()).toContain(`네 단계 절 2 가운데 ${passed}`);
    expect(wholeText()).not.toContain("끝낸 주제");
  });
});

describe("3b 초점 · 알림 — 낸 뒤 다음 할 일", () => {
  it("대조를 내 그 절의 퀴즈가 열리면 초점은 그 절의 '인출' 단계 제목", async () => {
    replies["/api/study/contrasts"] = () => submitted(quizOnSection2(questionAt(1, "ANSWER")));
    const user = userEvent.setup();
    renderStudyView(studyTopicAt("predicted2"));
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(screen.getByRole("button", { name: "대조 내기" }));
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(2)).getByRole("heading", { name: /^인출/ })), WAIT);
  });

  it("답을 내면 초점은 '확정' 단계 제목", async () => {
    replies["/api/study/suggestions"] = () => new Promise<Response>(() => {});
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await answerQ1(user);
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(2)).getByRole("heading", { name: /^확정/ })), WAIT);
  });

  it("확정해 맞음이 아니면(RETRY) 초점은 '결과' 제목 · 알림이 든다", async () => {
    replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" })));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    await user.click(confirmButton());
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(2)).getByRole("heading", { name: /^결과/ })), WAIT);
    await expectNotice(/부분/);
  });

  it("마지막 질문을 확정해 다음 절이 예측 차례면 초점은 그 절의 '예측' 단계 제목", async () => {
    replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "DONE")));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    await user.click(confirmButton());
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(3)).getByRole("heading", { name: /^예측/ })), WAIT);
  });

  it("409 not_current 면 상태를 다시 받아 그린다(답)", async () => {
    replies["/api/study/answers"] = () => backendRejection(409, "not_current");
    replies["/api/study/topic"] = () => ok(quizOnSection2(questionAt(1, "DONE")));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await typeInto(user, answerBox(), MY_ANSWER);
    await user.click(answerButton());
    await waitFor(() => expect(getsTo("/api/study/topic").length).toBeGreaterThanOrEqual(1), WAIT);
    await waitFor(() => expect(within(sectionRegion(3)).getByRole("textbox", { name: "내 예측" })).toBeInTheDocument(), WAIT);
    await expectNotice(/다시 불러왔/);
  });
});

describe("고침 1 의 덧붙임 (나) — 한 절의 질문은 함께 열린다", () => {
  const questionGroup = (name: string) => within(sectionRegion(2)).getByRole("group", { name: `질문 ${name}` });

  it("한 절에 질문이 둘이면 둘 다 답 칸이 있다 — 질문마다 group '질문 <이름>' 안에 그 질문의 글 · '내 답' · '답 내기'", () => {
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "ANSWER")]));
    for (const number of [1, 2]) {
      const group = questionGroup(QUESTION_TRUTHS[number].name);
      expect(group.textContent).toContain(QUESTION_TRUTHS[number].text);
      expect(within(group).getByRole("textbox", { name: "내 답" })).toHaveValue("");
      expect(within(group).getByRole("button", { name: "답 내기" })).toBeInTheDocument();
    }
  });

  it("둘째 질문의 답은 그 질문의 이름으로 낸다", async () => {
    const user = userEvent.setup();
    replies["/api/study/answers"] = (call) => submitted(quizOnSection2(questionAt(1, "ANSWER"),
      [questionAt(2, "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })]));
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "ANSWER")]));
    const group = questionGroup("Q2");
    await typeInto(user, within(group).getByRole("textbox", { name: "내 답" }), MY_ANSWER);
    await user.click(within(group).getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/answers")[0]).toMatchObject({ topic: STUDY_TOPIC, question: "Q2", answer: MY_ANSWER });
    await waitFor(() => expect(within(questionGroup("Q2")).getByRole("radiogroup", { name: QUESTION_TRUTHS[2].elements[0] })).toBeInTheDocument(), WAIT);
    expect(within(questionGroup("Q1")).getByRole("textbox", { name: "내 답" })).toBeInTheDocument();
  });
});

describe("backend 의 꼴 — 절의 상태 QUIZ", () => {
  it("퀴즈가 남은 절의 상태는 QUIZ(열린 절 — 제목 · 대조의 기록 · 인출 칸이 있고 예측 칸은 없다)", () => {
    const data = quizOnSection2(questionAt(1, "ANSWER"));
    expect(data.sections.find((section) => section.order === 2)!.state).toBe("QUIZ");
    renderStudyView(data);
    expect(sectionRegion(2)).toHaveAccessibleName(`절 2: ${truthOf(2).title}`);
    expect(sectionRegion(2).textContent).toContain("방향은 같았다");
    expect(answerBox()).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "내 예측" })).toBeNull();
  });

  it("제안의 근거가 없는 요소(present · quote 가 null)는 채우지 않는다", async () => {
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: { elements: [{ present: true, quote: "예외가 난다" }, { present: null, quote: null }] } })));
    expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked();
    expect(elementChoice(ELEMENT_1B, "있음")).not.toBeChecked();
    expect(elementChoice(ELEMENT_1B, "없음")).not.toBeChecked();
    expect(confirmButton()).toBeDisabled();
  });
});

describe("고침 2 — 연결 쓰기의 꼴 · 답의 길이 · 범위의 끝난 질문", () => {
  const questionGroup = (name: string, scope: HTMLElement = sectionRegion(2)) => within(scope).getByRole("group", { name: `질문 ${name}` });
  const answerMark = (number: number) => QUESTION_TRUTHS[number].answerText.split(":")[0];

  it.each(["QUIZ", "DONE"] as const)("통합 %s — 낸 연결 쓰기(connections = [{ slot, text, submitted_at }])의 글을 보인다", (state) => {
    const data = integrationAt(state);
    expect(data.integration?.connections).toEqual([{ slot: 1, text: MY_CONNECTION, submitted_at: expect.any(String) }]);
    renderStudyView(data);
    expect(integrationRegion().textContent).toContain(MY_CONNECTION);
    expect(wholeText()).not.toContain("[object Object]");
  });

  it("답 칸은 공백을 뺀 1자면 '답 내기'가 켜진다 · 공백뿐이면 잠긴다(고침 2 의 5)", async () => {
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    await typeInto(user, answerBox(), "   ");
    expect(answerButton()).toBeDisabled();
    await user.type(answerBox(), "가");
    expect(answerButton()).toBeEnabled();
  });

  it("인출 중인 절의 DONE 질문에 요소 · 정답 글이 없으면 결과의 낱말만 그린다 — 옆 질문의 답 칸은 그대로", () => {
    const data = quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "DONE", { grade: "CORRECT" })]);
    const doneQuestion = data.sections.find((section) => section.order === 2)!.quiz!.find((question) => question.question === "Q2")!;
    expect(doneQuestion.answer_text).toBeUndefined();
    expect(doneQuestion.elements).toBeUndefined();
    renderStudyView(data);
    expect(questionGroup("Q2").textContent).toContain("맞음");
    expect(within(questionGroup("Q2")).queryByRole("textbox", { name: "내 답" })).toBeNull();
    expect(wholeText()).not.toContain(answerMark(2));
    expect(within(questionGroup("Q1")).getByRole("textbox", { name: "내 답" })).toBeInTheDocument();
  });

  it("RETRY 질문은 자신의 정답 글을 그린다 — 같은 절의 DONE 질문은 결과의 낱말만", () => {
    renderStudyView(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" }), [questionAt(2, "DONE", { grade: "CORRECT" })]));
    expect(questionGroup("Q1").textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(questionGroup("Q2").textContent).toContain("맞음");
    expect(wholeText()).not.toContain(answerMark(2));
  });

  it("통합의 인출 중에는 네 단계 절의 DONE 질문에 정답 글이 없어도 결과의 낱말을 그린다", () => {
    const data = integrationAt("QUIZ");
    expect(data.sections.find((section) => section.order === 2)!.quiz![0].answer_text).toBeUndefined();
    renderStudyView(data);
    expect(sectionRegion(2).textContent).toContain("맞음");
    expect(wholeText()).not.toContain(answerMark(1));
    expect(answerBox(integrationRegion())).toBeInTheDocument();
  });
});

describe("고침 3 의 2 — 가린 범위가 바뀌면 학습 채팅은 화면의 대화를 비우고 그 국면의 기록을 다시 읽는다", () => {
  const chatRegion = () => screen.getByRole("region", { name: "문서에게 질문" });
  /** 인출 전(글을 보며) 나눈 대화 — 모델 답이 절 2 의 글을 다룬다 */
  const BEFORE_RETRIEVAL_ANSWER = "직전대화표지: 절 2 의 글은 특권 명령이 예외가 된다고 말합니다";
  const BEFORE_RETRIEVAL = [
    { role: "user", content: "직전질문표지: 절 2 는 무엇을 말하나요?" },
    { role: "assistant", content: BEFORE_RETRIEVAL_ANSWER, source: "claude" },
  ];
  const historyGets = () => getsTo("/api/chat/history");

  /** 기록 GET 의 답 — 응답 차례마다 다른 대화를 준다(국면마다 따로 쌓인 기록) */
  function historyReplies(...sequence: unknown[][]) {
    let index = 0;
    replies["/api/chat/history"] = () => {
      const messages = sequence[Math.min(index, sequence.length - 1)];
      index += 1;
      return backendResponse(200, { success: true, data: { messages } });
    };
  }
  /** 첫 기록이 그려질 때까지 — 그 뒤의 GET 수를 기준으로 센다 */
  async function settledHistory(mark?: string) {
    await waitFor(() => expect(historyGets().length).toBeGreaterThanOrEqual(1), WAIT);
    if (mark) await waitFor(() => expect(chatRegion().textContent).toContain(mark), WAIT);
    await settle();
    return historyGets().length;
  }
  function expectStudyTopicQuery() {
    for (const call of historyGets()) {
      expect(call.url.searchParams.get("study_topic")).toBe(STUDY_TOPIC);
      expect(call.url.searchParams.has("doc_path")).toBe(false);
    }
  }

  it("(그린 위장 막기) 인출 전에는 직전 대화가 채팅에 보인다", async () => {
    historyReplies(BEFORE_RETRIEVAL);
    renderStudyView(studyTopicAt("predicted2"));
    await settledHistory(BEFORE_RETRIEVAL_ANSWER);
  });

  it("대조를 내 인출이 시작되면 — 직전 대화가 화면에서 사라지고 기록 GET 이 한 번 더 불린다", async () => {
    historyReplies(BEFORE_RETRIEVAL, []);
    replies["/api/study/contrasts"] = () => submitted(quizOnSection2(questionAt(1, "ANSWER")));
    const user = userEvent.setup();
    renderStudyView(studyTopicAt("predicted2"));
    const before = await settledHistory(BEFORE_RETRIEVAL_ANSWER);
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(screen.getByRole("button", { name: "대조 내기" }));
    await waitFor(() => expect(answerBox()).toBeInTheDocument(), WAIT);
    await waitFor(() => expect(historyGets()).toHaveLength(before + 1), WAIT);
    await settle();
    expect(chatRegion().textContent).not.toContain(BEFORE_RETRIEVAL_ANSWER);
    expect(chatRegion().textContent).not.toContain("직전질문표지");
    expectStudyTopicQuery();
  });

  it("국면이 그대로면(인출 중 힌트 · 답) 기록을 다시 부르지 않고 대화도 그대로", async () => {
    const DURING = [{ role: "assistant", content: "인출중대화표지: 힌트를 먼저 써 보세요", source: "claude" }];
    historyReplies(DURING);
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "ANSWER")));
    const before = await settledHistory("인출중대화표지");
    await typeInto(user, answerBox(), MY_DRAFT);
    await user.click(hintButton());
    await waitFor(() => expect(postsTo("/api/study/hints")).toHaveLength(1), WAIT);
    await answerQ1(user);
    await settle();
    expect(historyGets()).toHaveLength(before);
    expect(chatRegion().textContent).toContain("인출중대화표지");
  });

  it("퀴즈가 끝나 인출이 끝나면 — 기록을 다시 읽어 그 국면의 대화(인출 전의 대화)가 돌아온다", async () => {
    const DURING = [{ role: "assistant", content: "인출중대화표지: 힌트를 먼저 써 보세요", source: "claude" }];
    historyReplies(DURING, BEFORE_RETRIEVAL);
    replies["/api/study/confirmations"] = () => submitted(quizOnSection2(questionAt(1, "DONE")));
    const user = userEvent.setup();
    renderStudyView(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    const before = await settledHistory("인출중대화표지");
    await waitFor(() => expect(elementChoice(ELEMENT_1A, "있음")).toBeChecked(), WAIT);
    await user.click(confirmButton());
    await waitFor(() => expect(historyGets()).toHaveLength(before + 1), WAIT);
    await waitFor(() => expect(chatRegion().textContent).toContain(BEFORE_RETRIEVAL_ANSWER), WAIT);
    expect(chatRegion().textContent).not.toContain("인출중대화표지");
    expectStudyTopicQuery();
  });

  it("연결 쓰기를 내 통합 인출이 시작되면 — 직전 대화가 사라지고 기록 GET 이 한 번 더 불린다", async () => {
    historyReplies(BEFORE_RETRIEVAL, []);
    const user = userEvent.setup();
    renderStudyView(integrationAt("CONNECT"));
    const before = await settledHistory(BEFORE_RETRIEVAL_ANSWER);
    await typeInto(user, within(integrationRegion()).getByRole("textbox", { name: "연결 쓰기 1" }), MY_CONNECTION);
    await user.click(within(integrationRegion()).getByRole("button", { name: "연결 쓰기 내기" }));
    await waitFor(() => expect(answerBox(integrationRegion())).toBeInTheDocument(), WAIT);
    await waitFor(() => expect(historyGets()).toHaveLength(before + 1), WAIT);
    await settle();
    expect(chatRegion().textContent).not.toContain(BEFORE_RETRIEVAL_ANSWER);
    expectStudyTopicQuery();
  });
});

describe("고침 4 의 1 — 확정이 409 content_changed 면 확정 칸에 포기의 길", () => {
  const confirming = () => quizOnSection2(questionAt(1, "CONFIRM", { suggestion: { manual: true } }));
  const giveUpInSection = () => within(sectionRegion(2)).queryByRole("button", { name: /포기/ });

  async function confirmAndGetContentChanged(user: ReturnType<typeof userEvent.setup>) {
    replies["/api/study/topic"] = () => ok(confirming());
    replies["/api/study/confirmations"] = () => backendRejection(409, "content_changed");
    renderStudyView(confirming());
    expect(giveUpInSection(), "409 전에는 확정 칸에 포기 단추가 없다").toBeNull();
    await user.click(elementChoice(ELEMENT_1A, "있음"));
    await user.click(elementChoice(ELEMENT_1B, "없음"));
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/study/confirmations")).toHaveLength(1), WAIT);
    await waitFor(() => expect(within(sectionRegion(2)).getByRole("button", { name: "포기하고 정답 보기" })).toBeInTheDocument(), WAIT);
  }

  it("409 를 받기 전 CONFIRM 의 확정 칸에는 포기 단추가 없다", () => {
    renderStudyView(confirming());
    expect(confirmButton()).toBeInTheDocument();
    expect(giveUpInSection()).toBeNull();
  });

  it("409 content_changed 뒤 '포기하고 정답 보기'가 나오고 — 상태를 다시 받아도(같은 CONFIRM) 남는다", async () => {
    const user = userEvent.setup();
    await confirmAndGetContentChanged(user);
    await settle();
    await settle();
    expect(within(sectionRegion(2)).getByRole("button", { name: "포기하고 정답 보기" })).toBeInTheDocument();
    expect(postsTo("/api/study/answers")).toEqual([]);
  });

  it("처음 누름은 보내지 않고 '확인: 포기하고 정답 보기'로 answers { 새 attempt_id, topic, question, give_up: true } 를 보내 DONE 으로 간다", async () => {
    replies["/api/study/answers"] = () => submitted(quizOnSection2(questionAt(1, "DONE", { grade: "WRONG", gaveUp: true })));
    const user = userEvent.setup();
    await confirmAndGetContentChanged(user);
    await user.click(within(sectionRegion(2)).getByRole("button", { name: "포기하고 정답 보기" }));
    await settle();
    expect(postsTo("/api/study/answers")).toEqual([]);
    await user.click(within(sectionRegion(2)).getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/study/answers")).toHaveLength(1), WAIT);
    const body = postsTo("/api/study/answers")[0];
    expect(body).toEqual({ attempt_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, question: "Q1", give_up: true });
    expect(body.attempt_id).not.toBe(TEST_ATTEMPT_ID);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(QUESTION_TRUTHS[1].answerText), WAIT);
    expect(within(sectionRegion(2)).queryByRole("button", { name: "확정하기" })).toBeNull();
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type {
  AnswerBody, AnswerData, Grade, GradeBody, NotSavedReason, QuestionsData, QuizQuestion,
} from "@/features/quiz/lib/quizFlow";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import QuizPanel, { type QuizPanelProps } from "./QuizPanel";

// ---- 화면이 지키는 이름(정확히) ----
const ANSWER_BOX_NAME = "답";
const SUBMIT_BUTTON_NAME = "답 내기";
const NEXT_BUTTON_NAME = "다음 질문";
const RELOAD_BUTTON_NAME = "다시 불러오기";
const RECORDS_NOT_CONTINUABLE_TEXT = "이 브라우저는 기록을 이어 갈 수 없습니다 — 쿠키가 꺼져 있거나 기록을 지웠습니다";
const ANSWER_REQUIRED_TEXT = "답을 써 주세요";
const CORRECT_ANSWER_RETRY_BUTTON_NAME = "다시 시도";
const CORRECT_ANSWER_HEADING_NAME = "정답";       // 정답 영역의 제목 — 영역(region)의 이름도 이것
const MY_ANSWER_REGION_NAME = "내 답";
const GRADE_BUTTONS: ReadonlyArray<{ name: string; grade: Grade }> = [
  { name: "맞음", grade: "CORRECT" }, { name: "부분", grade: "PARTIAL" }, { name: "틀림", grade: "WRONG" },
];

// ---- 가짜 front 경로의 값 ----
// 주소에 그대로 넣으면 뜻이 바뀌는 글자(공백 · & · + · #)를 담은 주제 값
const TOPIC = "cs/network/tcp & udp+tls #1";
const CONTENT_SHA = "a".repeat(40);
const CHANGED_CONTENT_SHA = "b".repeat(40);
const hashOf = (number: number) => String(number).repeat(64).slice(0, 64);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 정답 글에만 있는 표지 — DOM 에 실렸는지 이것으로 본다 */
const CORRECT_ANSWER_MARK = "정답표지";

function question(number: number, text: string, status: QuizQuestion["status"] = null): QuizQuestion {
  return { number, group: null, text, hash: hashOf(number), status };
}

const FIRST_QUESTION = question(1, "1. **세 방향 악수**에서 `SYN` 다음에 오는 것은?");
const SECOND_QUESTION = question(2, "2. 연결을 끊을 때 오가는 신호는?");
const THIRD_QUESTION = question(3, "3. 흐름 제어와 혼잡 제어는 어떻게 다른가?");
const QUESTIONS = [FIRST_QUESTION, SECOND_QUESTION, THIRD_QUESTION];

const correctAnswerOf = (number: number) => ({
  number, title: `${number}. 정답 제목 ${number}`, text: `${CORRECT_ANSWER_MARK}${number}: **SYN-ACK** 이 온다.`,
});

const ok = (data: unknown) => backendResponse(200, { success: true, data });
const fail = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });

function questionsResponse(overrides: Partial<QuestionsData> = {}): Response {
  return ok({
    topic: TOPIC, content_sha: CONTENT_SHA, quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: QUESTIONS, ...overrides,
  } satisfies QuestionsData);
}

const answerBodyOf = (call: BackendCall) => JSON.parse(call.body) as AnswerBody;
const gradeBodyOf = (call: BackendCall) => JSON.parse(call.body) as GradeBody;

function savedAnswer(overrides: Partial<AnswerData> = {}) {
  return (call: BackendCall): Response => {
    const body = answerBodyOf(call);
    return ok({
      saved: true, not_saved_reason: null,
      attempt: { attempt_id: body.attempt_id, topic: body.topic, question_number: body.question_number,
        submitted_at: "2026-11-25T03:00:00Z", grade: null, graded_at: null },
      correct_answer: correctAnswerOf(body.question_number), correct_answer_unavailable: false, ...overrides,
    } satisfies AnswerData);
  };
}

function notSavedAnswer(reason: NotSavedReason) {
  return (call: BackendCall): Response => ok({
    saved: false, not_saved_reason: reason, attempt: null,
    correct_answer: correctAnswerOf(answerBodyOf(call).question_number), correct_answer_unavailable: false,
  } satisfies AnswerData);
}

function gradedResponse(call: BackendCall): Response {
  const body = gradeBodyOf(call);
  return ok({ attempt: { attempt_id: body.attempt_id, topic: TOPIC, question_number: 1,
    submitted_at: "2026-11-25T03:00:00Z", grade: body.grade, graded_at: "2026-11-25T03:01:00Z" } });
}

// ---- 가짜 front 경로: 경로마다 차례대로 답한다. 준비하지 않은 호출은 적어 두고 테스트를 실패시킨다 ----
type Reply = Response | Error | ((call: BackendCall) => Response | Promise<Response>);
type Route = "questions" | "answers" | "grades" | "revisits" | "opinions";
interface RouteScript { questions?: Reply[]; answers?: Reply[]; grades?: Reply[]; revisits?: Reply[]; opinions?: Reply[] }

function routeOf(call: BackendCall): Route | null {
  if (call.method === "GET" && call.url.pathname === "/api/quiz/questions") return "questions";
  if (call.method === "POST" && call.url.pathname === "/api/quiz/answers") return "answers";
  if (call.method === "POST" && call.url.pathname === "/api/quiz/grades") return "grades";
  if (call.method === "GET" && call.url.pathname === "/api/quiz/answers") return "revisits";
  if (call.method === "POST" && call.url.pathname === "/api/quiz/opinions") return "opinions";
  return null;
}

/** 의견의 경로가 없는 옛 backend — Spring 의 기본 404 몸 */
const oldBackendOpinionNotFound = () =>
  backendResponse(404, { timestamp: "2026-11-25T03:00:00Z", status: 404, error: "Not Found", path: "/api/quiz/opinions" });

let unexpectedCalls: string[] = [];

function quizRoutes(script: RouteScript) {
  const { calls } = fakeFrontRoutes(async (call) => {
    const route = routeOf(call);
    // 의견(조각 3)은 이 파일이 보지 않는다 — 준비하지 않았으면 옛 backend 의 404(가장 조용한 답)
    const reply = route === null ? undefined : script[route]?.shift() ?? (route === "opinions" ? oldBackendOpinionNotFound() : undefined);
    if (reply === undefined) {
      unexpectedCalls.push(`${call.method} ${call.url.pathname}${call.url.search}`);
      return fail(500, "unexpected_call_in_test");
    }
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(call) : reply;
  });
  const callsOf = (route: Route) => calls.filter((call) => routeOf(call) === route);
  return {
    calls,
    questionCalls: () => callsOf("questions"),
    answerCalls: () => callsOf("answers"),
    gradeCalls: () => callsOf("grades"),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

const unreachable = () => new TypeError("Failed to fetch");

beforeEach(() => {
  unexpectedCalls = [];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 경로를 불렀다").toEqual([]);
});

// ---- 화면을 찾는 도우미 ----
function renderQuiz(script: RouteScript) {
  const routes = quizRoutes(script);
  const user = userEvent.setup();
  const view = render(<QuizPanel topic={TOPIC} />);
  return { ...routes, user, view };
}

const answerBox = () => screen.getByRole("textbox", { name: ANSWER_BOX_NAME });
const submitButton = () => screen.getByRole("button", { name: SUBMIT_BUTTON_NAME });
const correctAnswerHeading = () => screen.getByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });
const correctAnswerRegion = () => screen.getByRole("region", { name: CORRECT_ANSWER_HEADING_NAME });
const myAnswerRegion = () => screen.getByRole("region", { name: MY_ANSWER_REGION_NAME });
const gradeButton = (name: string) => screen.getByRole("button", { name });
const pageHtml = () => document.body.innerHTML;
const pageText = () => document.body.textContent ?? "";

const waitForAnswerBox = () => screen.findByRole("textbox", { name: ANSWER_BOX_NAME });
const waitForCorrectAnswerHeading = () => screen.findByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });

/** 지금 질문에 답을 써서 단추로 낸다 */
async function writeAndSubmit(user: UserEvent, text = "SYN-ACK 이 온다") {
  await user.type(await waitForAnswerBox(), text);
  await user.click(submitButton());
}

/** 알림(role="alert") 가운데 하나의 글이 pattern 에 맞을 때까지 기다린다 */
async function expectAlert(pattern: RegExp) {
  await waitFor(() => {
    const alertTexts = screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "");
    expect(alertTexts.some((text) => pattern.test(text)), `role="alert" 가운데 ${pattern} 이 없다 — ${JSON.stringify(alertTexts)}`).toBe(true);
  });
}

const alertTexts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "").join(" | ");

/** 늦게 나갈지 모르는 요청 · 그리기가 끝나게 한 박자 기다린다 */
const settleNetwork = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Tab 을 눌러 target 에 초점이 갈 때까지 간다(키보드만으로 닿는지) */
async function tabUntil(user: UserEvent, target: () => HTMLElement, maxTabs = 25) {
  for (let pressed = 0; pressed < maxTabs && document.activeElement !== target(); pressed++) await user.tab();
  expect(target()).toHaveFocus();
}

/** 첫 질문에 답을 내 정답을 보는 상태까지 */
async function reviewingFirstQuestion(script: Partial<RouteScript> = {}) {
  const rendered = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer()], ...script });
  await writeAndSubmit(rendered.user);
  await waitForCorrectAnswerHeading();
  return rendered;
}

describe("QuizPanel — 계약", () => {
  it("props 는 주제 값 하나다 — 정답 글을 받는 칸이 없다", () => {
    expectTypeOf<keyof QuizPanelProps>().toEqualTypeOf<"topic">();
    expectTypeOf<QuizPanelProps["topic"]>().toEqualTypeOf<string>();
  });
});

describe("QuizPanel — 처음", () => {
  it("질문 글의 링크는 새 탭에서 열린다 — 쓰던 답이 남는다", async () => {
    renderQuiz({ questions: [questionsResponse({ questions: [question(1, "1. [정리 글](2-summary.md)의 두 모드는?")] })] });
    await waitForAnswerBox();
    const link = screen.getByRole("link", { name: "정리 글" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("질문 목록을 부르는 동안 '불러오는 중'이 role=status 로 보조 기술에 알려진다", async () => {
    const pending = deferred<Response>();
    renderQuiz({ questions: [() => pending.promise] });
    expect(await screen.findByRole("status")).toHaveTextContent(/불러오는 중/);
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();
    pending.resolve(questionsResponse());
    await waitForAnswerBox();
  });

  it("받으면 지금 질문의 글이 마크다운으로 그려지고(굵은 글 · 코드), '몇 번째 / 전체'와 빈 답 칸 · 답 내기 단추가 있다", async () => {
    const { view } = renderQuiz({ questions: [questionsResponse()] });
    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText("세 방향 악수", { selector: "strong" })).toBeVisible();
    expect(screen.getByText("SYN", { selector: "code" })).toBeVisible();
    expect(view.container.textContent).toMatch(/1\s*\/\s*3/);
    expect(view.container.textContent).not.toContain("연결을 끊을 때");   // 한 번에 한 질문
    expect(submitButton()).toBeEnabled();
  });

  it("질문 목록 요청은 /api/quiz/questions?topic=<주제 값> 으로 한 번 나간다 — 받는 쪽이 주제 값을 글자 그대로 읽는다", async () => {
    const { calls, questionCalls } = renderQuiz({ questions: [questionsResponse()] });
    await waitForAnswerBox();
    await settleNetwork();
    expect(calls).toHaveLength(1);
    const [call] = questionCalls();
    expect(call.method).toBe("GET");
    expect(call.url.pathname).toBe("/api/quiz/questions");
    expect([...call.url.searchParams.keys()]).toEqual(["topic"]);
    expect(call.url.searchParams.get("topic")).toBe(TOPIC);
  });

  it("'몇 번째 / 전체'는 풀 차례를 따른다 — 복습일이 된 질문이 먼저이고, 풀었고 복습일이 아닌 질문은 세지 않는다", async () => {
    const unanswered = { answered: false, awaiting_grade: false, stage: null, next_review_on: null, due: false, has_outdated_attempts: false };
    const due = { ...unanswered, answered: true, stage: "ONE_DAY", next_review_on: "2026-11-25", due: true };
    const learned = { ...due, next_review_on: "2026-12-01", due: false };
    const { view } = renderQuiz({
      questions: [questionsResponse({
        progress: "loaded",
        questions: [question(1, FIRST_QUESTION.text, unanswered), question(2, SECOND_QUESTION.text, due), question(3, THIRD_QUESTION.text, learned)],
      })],
    });
    await waitForAnswerBox();
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
    expect(view.container.textContent).not.toContain("세 방향 악수");
    expect(view.container.textContent).toMatch(/1\s*\/\s*2/);
  });
});

describe("QuizPanel — 정답은 답을 낸 뒤에만", () => {
  it("답을 내기 전에는 정답 글이 DOM 에 없고(숨긴 채로도), 낸 응답이 온 뒤에야 보인다", async () => {
    const pendingAnswer = deferred<Response>();
    const { user, answerCalls } = renderQuiz({
      questions: [questionsResponse()],
      answers: [() => pendingAnswer.promise],
      // 다시 보기 경로가 불리면 정답을 내준다(이미 답한 방문자의 경우) — 화면이 미리 받아 두면 아래의 단언이 잡는다
      revisits: [ok({ correct_answer: correctAnswerOf(1) })],
    });
    await waitForAnswerBox();
    await settleNetwork();
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);

    await user.type(answerBox(), "SYN-ACK 이 온다");
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);
    await user.click(submitButton());
    await waitFor(() => expect(answerCalls()).toHaveLength(1));
    await settleNetwork();
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);   // 내는 중에도 없다

    pendingAnswer.resolve(savedAnswer()(answerCalls()[0]));
    await waitForCorrectAnswerHeading();
    expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
    expect(within(correctAnswerRegion()).getByText("SYN-ACK", { selector: "strong" })).toBeVisible();
  });
});

describe("QuizPanel — 답 내기", () => {
  it("답을 쓰고 내면 POST /api/quiz/answers 가 한 번 나가고 본문에 받은 값이 그대로 실린다(시도 번호는 UUID)", async () => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer()] });
    await writeAndSubmit(user, "SYN-ACK 이 온다");
    await waitForCorrectAnswerHeading();
    expect(answerCalls()).toHaveLength(1);
    const body = answerBodyOf(answerCalls()[0]);
    expect(Object.keys(body).sort()).toEqual(["answer", "attempt_id", "content_sha", "question_hash", "question_number", "topic"]);
    expect(body.attempt_id).toMatch(UUID_PATTERN);
    expect(body).toEqual({
      attempt_id: body.attempt_id, topic: TOPIC, question_number: 1, answer: "SYN-ACK 이 온다",
      content_sha: CONTENT_SHA, question_hash: hashOf(1),
    });
  });

  it("내는 동안 답 내기 단추는 눌리지 않고 글 상자를 고칠 수 없다 — 두 번 눌러도 요청은 하나", async () => {
    const pendingAnswer = deferred<Response>();
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [() => pendingAnswer.promise] });
    await user.type(await waitForAnswerBox(), "SYN-ACK");
    await user.dblClick(submitButton());
    await user.click(submitButton());
    await settleNetwork();
    expect(submitButton()).toBeDisabled();
    await user.type(answerBox(), " 더 씀");
    expect(answerBox()).toHaveValue("SYN-ACK");
    expect(answerCalls()).toHaveLength(1);

    pendingAnswer.resolve(savedAnswer()(answerCalls()[0]));
    await waitForCorrectAnswerHeading();
    await settleNetwork();
    expect(answerCalls()).toHaveLength(1);
  });

  it("빈 답 · 공백뿐인 답으로는 요청이 나가지 않는다", async () => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()] });
    await waitForAnswerBox();
    await user.click(submitButton());
    await user.type(answerBox(), "   ");
    await user.click(submitButton());
    await settleNetwork();
    expect(answerCalls()).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME })).toBeNull();
    expect(answerBox()).toHaveValue("   ");
  });

  it("키보드만으로 — 글 상자의 Enter 는 줄바꿈이고(Ctrl+Enter 도 내지 않는다), Tab 한 번으로 간 답 내기 단추에서 Enter 로 낸다", async () => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer()] });
    await waitForAnswerBox();
    await tabUntil(user, answerBox);
    await user.keyboard("첫 줄{Enter}둘째 줄");
    expect(answerBox()).toHaveValue("첫 줄\n둘째 줄");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await settleNetwork();
    expect(answerCalls()).toHaveLength(0);

    await user.tab();
    expect(submitButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitForCorrectAnswerHeading();
    expect(answerCalls()).toHaveLength(1);
    expect(answerBodyOf(answerCalls()[0]).answer.startsWith("첫 줄\n둘째 줄")).toBe(true);
  });

  it("키보드만으로 — 답 내기 단추에서 Space 로도 낸다", async () => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer()] });
    await waitForAnswerBox();
    await tabUntil(user, answerBox);
    await user.keyboard("SYN-ACK");
    await user.tab();
    expect(submitButton()).toHaveFocus();
    await user.keyboard(" ");
    await waitForCorrectAnswerHeading();
    expect(answerCalls()).toHaveLength(1);
    expect(answerBodyOf(answerCalls()[0]).answer).toBe("SYN-ACK");
  });
});

describe("QuizPanel — 정답 보기", () => {
  it("응답이 오면 정답 글(마크다운)과 내가 쓴 답이 함께 보이고, 채점 단추 셋이 글로 된 이름으로 구분된다", async () => {
    await reviewingFirstQuestion();
    const correctAnswer = correctAnswerRegion();
    expect(correctAnswer).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
    expect(correctAnswer).toHaveTextContent("정답 제목 1");
    expect(within(correctAnswer).getByText("SYN-ACK", { selector: "strong" })).toBeVisible();
    expect(myAnswerRegion()).toHaveTextContent("SYN-ACK 이 온다");
    for (const { name } of GRADE_BUTTONS) {
      expect(gradeButton(name)).toBeEnabled();
      expect(gradeButton(name)).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("정답을 보이면 초점이 정답 영역의 제목으로 옮겨진다", async () => {
    await reviewingFirstQuestion();
    await waitFor(() => expect(correctAnswerHeading()).toHaveFocus());
    expect(correctAnswerRegion()).toContainElement(correctAnswerHeading());
  });
});

describe("QuizPanel — 스스로 채점", () => {
  it.each(GRADE_BUTTONS)("'$name' 을 누르면 POST /api/quiz/grades 에 {attempt_id, grade: $grade} 가 한 번 나가고, 고른 채점이 표시되며 다음 질문 단추가 있다", async ({ name, grade }) => {
    const { user, answerCalls, gradeCalls } = await reviewingFirstQuestion({ grades: [gradedResponse] });
    const attemptId = answerBodyOf(answerCalls()[0]).attempt_id;
    await user.click(gradeButton(name));
    await waitFor(() => expect(gradeButton(name)).toHaveAttribute("aria-pressed", "true"));
    await settleNetwork();
    expect(gradeCalls()).toHaveLength(1);
    expect(gradeCalls()[0].url.search).toBe("");
    expect(gradeBodyOf(gradeCalls()[0])).toEqual({ attempt_id: attemptId, grade });
    for (const other of GRADE_BUTTONS.filter((button) => button.name !== name)) {
      expect(gradeButton(other.name)).toHaveAttribute("aria-pressed", "false");
    }
    expect(screen.getByRole("button", { name: NEXT_BUTTON_NAME })).toBeEnabled();
    expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
  });

  it.each([
    { what: "503", failure: () => fail(503, "storage_unavailable") as Reply },
    { what: "500", failure: () => fail(500, "internal") as Reply },
    { what: "닿지 못함", failure: () => unreachable() as Reply },
  ])("채점이 실패하면($what) 정답 글은 남고 '채점이 기록되지 않았습니다' 알림과 함께 다시 채점할 수 있다", async ({ failure }) => {
    const { user, answerCalls, gradeCalls } = await reviewingFirstQuestion({ grades: [failure(), gradedResponse] });
    const attemptId = answerBodyOf(answerCalls()[0]).attempt_id;
    await user.click(gradeButton("맞음"));
    await expectAlert(/채점이 기록되지 않았/);
    expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
    expect(gradeButton("맞음")).toHaveAttribute("aria-pressed", "false");

    await user.click(gradeButton("틀림"));
    await waitFor(() => expect(gradeButton("틀림")).toHaveAttribute("aria-pressed", "true"));
    expect(gradeCalls()).toHaveLength(2);
    expect(gradeBodyOf(gradeCalls()[1])).toEqual({ attempt_id: attemptId, grade: "WRONG" });
  });
});

describe("QuizPanel — 다음 질문", () => {
  it("채점한 뒤 다음 질문을 누르면 다음 차례의 질문이 보이고, 글 상자가 비며, 앞 질문의 정답 글과 내 답이 DOM 에서 사라진다", async () => {
    const { user, view } = await reviewingFirstQuestion({ grades: [gradedResponse] });
    await user.click(gradeButton("맞음"));
    await waitFor(() => expect(gradeButton("맞음")).toHaveAttribute("aria-pressed", "true"));
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));

    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
    expect(view.container.textContent).toMatch(/2\s*\/\s*3/);
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);
    expect(pageText()).not.toContain("SYN-ACK 이 온다");
    expect(screen.queryByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME })).toBeNull();
    expect(screen.queryByRole("button", { name: "맞음" })).toBeNull();
  });

  it("채점하지 않고도 넘어갈 수 있다 — 정답을 보는 동안 다음 질문 단추가 있고, 누르면 채점 요청 없이 다음 질문이다", async () => {
    const { user, gradeCalls } = await reviewingFirstQuestion();
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
    await settleNetwork();
    expect(gradeCalls()).toHaveLength(0);
  });

  it("마지막 질문 뒤에는 '다 풀었습니다' 끝 화면이고 더 부르지 않는다", async () => {
    const { user, calls } = await reviewingFirstQuestion({ questions: [questionsResponse({ questions: [FIRST_QUESTION] })] });
    const callCount = calls.length;
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    await waitFor(() => expect(pageText()).toMatch(/다 풀었/));
    await settleNetwork();
    expect(calls).toHaveLength(callCount);
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);
  });

  it("키보드만으로 답 쓰기 · 내기 · 채점 · 다음 질문이 된다", async () => {
    const { user, answerCalls, gradeCalls } = renderQuiz({
      questions: [questionsResponse()], answers: [savedAnswer()], grades: [gradedResponse],
    });
    await waitForAnswerBox();
    await tabUntil(user, answerBox);
    await user.keyboard("SYN-ACK");
    await tabUntil(user, submitButton);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(correctAnswerHeading()).toHaveFocus());
    expect(answerCalls()).toHaveLength(1);

    await tabUntil(user, () => gradeButton("부분"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(gradeButton("부분")).toHaveAttribute("aria-pressed", "true"));
    expect(gradeBodyOf(gradeCalls()[0]).grade).toBe("PARTIAL");

    await tabUntil(user, () => screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    await user.keyboard("{Enter}");
    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
  });
});

describe("QuizPanel — 기록되지 않음", () => {
  const REASON_WORDS: ReadonlyArray<{ reason: NotSavedReason; word: RegExp }> = [
    { reason: "storage_unavailable", word: /장애/ },
    { reason: "new_visitor_rate_limited", word: /몰려/ },
    { reason: "daily_limit_reached", word: /하루/ },
  ];

  it.each(REASON_WORDS)("saved:false 가 두 번($reason)이면 같은 시도 번호로 두 번 내고, '기록되지 않았습니다'와 까닭을 알아들을 말로 알리며, 정답은 보이고 채점 단추는 없다", async ({ reason, word }) => {
    const { user, answerCalls } = renderQuiz({
      questions: [questionsResponse()], answers: [notSavedAnswer(reason), notSavedAnswer(reason)],
    });
    await writeAndSubmit(user);
    await expectAlert(/기록되지 않았습니다/);
    await expectAlert(word);
    for (const other of REASON_WORDS.filter((item) => item.reason !== reason)) expect(alertTexts()).not.toMatch(other.word);
    expect(pageText()).not.toContain(reason);

    expect(answerCalls()).toHaveLength(2);
    expect(answerBodyOf(answerCalls()[1])).toEqual(answerBodyOf(answerCalls()[0]));

    expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
    for (const { name } of GRADE_BUTTONS) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByRole("button", { name: NEXT_BUTTON_NAME })).toBeEnabled();
  });

  it("쓸 수 있는 양을 모두 썼으면 저절로 다시 내지 않고, 지우면 다시 쓸 수 있다고 알리며, 쓴 답과 정답은 보인다", async () => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [notSavedAnswer("record_full")] });
    await writeAndSubmit(user);
    await expectAlert(/저장할 수 있는 양\(50MB\)을 모두 써서 저장하지 못했습니다\. '내 기록 지우기'로 지우면 다시 쓸 수 있습니다\./);
    await settleNetwork();
    expect(answerCalls()).toHaveLength(1);
    expect(screen.getByRole("region", { name: "내 답" })).toHaveTextContent(answerBodyOf(answerCalls()[0]).answer);
    expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);
  });

  it.each(["brand_new_reason", "toString"])("모르는 까닭(%s)이 와도 빈 글자나 낱말을 보이지 않는다", async (reason) => {
    const unknownReason = notSavedAnswer(reason as NotSavedReason);
    const { user } = renderQuiz({ questions: [questionsResponse()], answers: [unknownReason, unknownReason] });
    await writeAndSubmit(user);
    await expectAlert(/기록되지 않았습니다 — 이번 답은 저장하지 못했습니다\. 정답은 아래에서/);
    expect(pageText()).not.toMatch(/undefined|function|brand_new_reason/);
  });
});

describe("QuizPanel — 그 밖의 갈래", () => {
  it("쪼갤 수 없는 주제(quiz_available:false)는 '이 주제에는 퀴즈가 없습니다' — 까닭의 이름을 그대로 내보이지 않는다", async () => {
    renderQuiz({
      questions: [questionsResponse({ quiz_available: false, unavailable_reason: "DUPLICATE_QUESTION_NUMBER", questions: [] })],
    });
    await waitFor(() => expect(pageText()).toMatch(/퀴즈가 없습니다/));
    expect(pageText()).not.toContain("DUPLICATE_QUESTION_NUMBER");
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();
  });

  it("없는 주제(404 not_found)도 '이 주제에는 퀴즈가 없습니다' — 오류 코드를 그대로 내보이지 않는다", async () => {
    renderQuiz({ questions: [fail(404, "not_found")] });
    await waitFor(() => expect(pageText()).toMatch(/퀴즈가 없습니다/));
    expect(pageText()).not.toContain("not_found");
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();
  });

  it("질문 목록이 503 이면 '잠시 뒤 다시' 알림과 다시 불러오기 단추 — 누르면 다시 부른다", async () => {
    const { user, questionCalls } = renderQuiz({ questions: [fail(503, "content_unavailable"), questionsResponse()] });
    await expectAlert(/잠시 뒤 다시/);
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();
    await user.click(screen.getByRole("button", { name: RELOAD_BUTTON_NAME }));
    await waitForAnswerBox();
    expect(questionCalls()).toHaveLength(2);
    expect(questionCalls()[1].url.searchParams.get("topic")).toBe(TOPIC);
  });

  it("답 내기가 503 이면 '잠시 뒤 다시' 알림 — 쓴 답이 글 상자에 남고 다시 낼 수 있다", async () => {
    const { user, answerCalls } = renderQuiz({
      questions: [questionsResponse()], answers: [fail(503, "content_unavailable"), savedAnswer()],
    });
    await writeAndSubmit(user, "SYN-ACK 이 온다");
    await expectAlert(/잠시 뒤 다시/);
    expect(answerBox()).toHaveValue("SYN-ACK 이 온다");
    expect(submitButton()).toBeEnabled();
    await user.click(submitButton());
    await waitForCorrectAnswerHeading();
    expect(answerCalls()).toHaveLength(2);
  });

  it("question_changed 면 '질문이 바뀌었습니다' 알림과 함께 질문 목록을 다시 부르고 쓴 답이 남는다 — 다시 내면 새로 받은 판으로 낸다", async () => {
    const { user, questionCalls, answerCalls } = renderQuiz({
      questions: [questionsResponse(), questionsResponse({ content_sha: CHANGED_CONTENT_SHA })],
      answers: [fail(409, "question_changed"), savedAnswer()],
    });
    await writeAndSubmit(user, "SYN-ACK 이 온다");
    await expectAlert(/질문이 바뀌었습니다/);
    await waitFor(() => expect(questionCalls()).toHaveLength(2));
    expect(await waitForAnswerBox()).toHaveValue("SYN-ACK 이 온다");
    await waitFor(() => expect(submitButton()).toBeEnabled());
    await user.click(submitButton());
    await waitForCorrectAnswerHeading();
    expect(answerBodyOf(answerCalls()[1]).content_sha).toBe(CHANGED_CONTENT_SHA);
  });

  it("저장됐지만 정답을 지금 불러올 수 없으면(correct_answer_unavailable:true) 그렇게 알리고, 다시 시도를 누르면 같은 본문이 다시 나가 정답이 보인다", async () => {
    const { user, answerCalls } = renderQuiz({
      questions: [questionsResponse()],
      answers: [savedAnswer({ correct_answer: null, correct_answer_unavailable: true }), savedAnswer()],
    });
    await writeAndSubmit(user);
    await expectAlert(/정답을 지금 불러올 수 없/);
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);
    await user.click(screen.getByRole("button", { name: CORRECT_ANSWER_RETRY_BUTTON_NAME }));
    await waitFor(() => expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`));
    expect(answerCalls()).toHaveLength(2);
    expect(answerBodyOf(answerCalls()[1])).toEqual(answerBodyOf(answerCalls()[0]));
    expect(screen.queryByRole("button", { name: CORRECT_ANSWER_RETRY_BUTTON_NAME })).toBeNull();
  });

  it("저장됐지만 질문이 바뀌어 정답이 없으면(correct_answer_unavailable:false) '질문이 바뀌어 정답을 보일 수 없습니다' — 다시 시도 단추는 없다", async () => {
    const { user } = renderQuiz({
      questions: [questionsResponse()],
      answers: [savedAnswer({ correct_answer: null, correct_answer_unavailable: false })],
    });
    await writeAndSubmit(user);
    await expectAlert(/질문이 바뀌어 정답을 보일 수 없/);
    expect(screen.queryByRole("button", { name: CORRECT_ANSWER_RETRY_BUTTON_NAME })).toBeNull();
    expect(pageHtml()).not.toContain(CORRECT_ANSWER_MARK);
  });

  it("답이 너무 길면(422 answer_too_long) 알아들을 글로 알리고 쓴 답이 남는다 — 오류 코드를 그대로 내보이지 않는다", async () => {
    const { user } = renderQuiz({ questions: [questionsResponse()], answers: [fail(422, "answer_too_long")] });
    await writeAndSubmit(user, "아주 긴 답");
    await expectAlert(/너무 (길|깁)/);
    expect(pageText()).not.toContain("answer_too_long");
    expect(answerBox()).toHaveValue("아주 긴 답");
    expect(submitButton()).toBeEnabled();
  });

  it("기록을 불러올 수 없으면(progress:unavailable) '기록을 불러올 수 없습니다' 한 줄이 보이고 퀴즈는 풀 수 있다", async () => {
    const { user } = renderQuiz({ questions: [questionsResponse({ progress: "unavailable" })], answers: [savedAnswer()] });
    await waitForAnswerBox();
    expect(pageText()).toMatch(/기록을 불러올 수 없/);
    await writeAndSubmit(user);
    await waitForCorrectAnswerHeading();
  });
});

describe("QuizPanel — 기록이 됐다고 단정하지 않는다", () => {
  /** 기록이 됐다(될 것이다)고 장담하는 말 */
  const RECORDED_CLAIM = /기록됩니다|기록될 것|기록이 남습니다|기록됐습니다|기록되었습니다/;

  it("기록을 불러올 수 없을 때(progress:unavailable) 그 한 줄은 이번에 푼 것이 기록된다고 장담하지 않는다", async () => {
    renderQuiz({ questions: [questionsResponse({ progress: "unavailable" })] });
    await waitForAnswerBox();
    expect(pageText()).toMatch(/기록을 불러올 수 없/);
    expect(pageText()).not.toMatch(RECORDED_CLAIM);
  });

  it("기록을 불러올 수 없고 답도 저장되지 않았으면 '기록되지 않았습니다'만 있고 '기록됩니다'와 엇갈리는 말이 없다", async () => {
    const { user } = renderQuiz({
      questions: [questionsResponse({ progress: "unavailable" })],
      answers: [notSavedAnswer("storage_unavailable"), notSavedAnswer("storage_unavailable")],
    });
    await writeAndSubmit(user);
    await expectAlert(/기록되지 않았습니다/);
    expect(pageText()).not.toMatch(RECORDED_CLAIM);
  });

  it("저장되지 않은 답(saved:false)의 화면 어디에도 기록됐다는 말이 없다", async () => {
    const { user } = renderQuiz({
      questions: [questionsResponse({ progress: "loaded" })],
      answers: [notSavedAnswer("daily_limit_reached"), notSavedAnswer("daily_limit_reached")],
    });
    await writeAndSubmit(user);
    await expectAlert(/기록되지 않았습니다/);
    expect(pageText()).not.toMatch(/기록됐|기록되었|기록됩니다/);
  });

  it("답을 내지 못했을 때(503) 쓴 답이 기록됐다고 말하지 않는다", async () => {
    const { user } = renderQuiz({ questions: [questionsResponse({ progress: "unavailable" })], answers: [fail(503, "content_unavailable")] });
    await writeAndSubmit(user);
    await expectAlert(/잠시 뒤/);
    expect(pageText()).not.toMatch(RECORDED_CLAIM);
  });
});

describe("QuizPanel — 기록을 이어 갈 수 없는 브라우저", () => {
  it.each(["visitor_unknown", "attempt_not_found"])(
    "채점이 404 %s 로 거절되면 '기록을 이어 갈 수 없습니다'를 알리고 '다시 골라 주세요'는 없으며, 채점 단추가 막혀 다시 눌러도 요청이 나가지 않는다",
    async (code) => {
      const { user, gradeCalls } = await reviewingFirstQuestion({ grades: [fail(404, code)] });
      await user.click(gradeButton("맞음"));
      await expectAlert(new RegExp(RECORDS_NOT_CONTINUABLE_TEXT));
      expect(alertTexts()).not.toMatch(/다시 골라 주세요/);
      expect(pageText()).not.toContain(code);
      expect(correctAnswerRegion()).toHaveTextContent(`${CORRECT_ANSWER_MARK}1`);

      for (const { name } of GRADE_BUTTONS) {
        expect(gradeButton(name)).toBeDisabled();
        expect(gradeButton(name)).toHaveAttribute("aria-pressed", "false");
      }
      for (const { name } of GRADE_BUTTONS) await user.click(gradeButton(name));
      await settleNetwork();
      expect(gradeCalls()).toHaveLength(1);
      expect(screen.getByRole("button", { name: NEXT_BUTTON_NAME })).toBeEnabled();
    },
  );

  it("막힌 뒤에도 다음 질문으로 갈 수 있고, 새 질문에서는 그 알림이 없고 평소대로 채점한다", async () => {
    const { user, answerCalls, gradeCalls } = await reviewingFirstQuestion({
      answers: [savedAnswer(), savedAnswer()],
      grades: [fail(404, "visitor_unknown"), gradedResponse],
    });
    await user.click(gradeButton("맞음"));
    await expectAlert(new RegExp(RECORDS_NOT_CONTINUABLE_TEXT));

    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
    expect(pageText()).not.toContain(RECORDS_NOT_CONTINUABLE_TEXT);

    await writeAndSubmit(user, "FIN");
    await waitForCorrectAnswerHeading();
    for (const { name } of GRADE_BUTTONS) expect(gradeButton(name)).toBeEnabled();
    await user.click(gradeButton("부분"));
    await waitFor(() => expect(gradeButton("부분")).toHaveAttribute("aria-pressed", "true"));
    expect(gradeCalls()).toHaveLength(2);
    expect(gradeBodyOf(gradeCalls()[1])).toEqual({ attempt_id: answerBodyOf(answerCalls()[1]).attempt_id, grade: "PARTIAL" });
    expect(pageText()).not.toContain(RECORDS_NOT_CONTINUABLE_TEXT);
  });
});

describe("QuizPanel — 질문 목록을 불러오지 못함", () => {
  it.each([
    { what: "429", failure: () => fail(429, "rate_limited") as Reply },
    { what: "403", failure: () => fail(403, "forbidden") as Reply },
    { what: "모르는 4xx 코드", failure: () => fail(418, "unknown_code") as Reply },
    { what: "500", failure: () => fail(500, "internal") as Reply },
    { what: "503", failure: () => fail(503, "backend_unreachable") as Reply },
    { what: "네트워크 실패", failure: () => unreachable() as Reply },
  ])("목록이 $what 로 실패하면 '퀴즈가 없습니다'가 아니라 '불러오지 못했습니다'와 다시 불러오기 — 눌러 성공하면 질문이 나온다", async ({ failure }) => {
    const { user, questionCalls } = renderQuiz({ questions: [failure(), questionsResponse()] });
    await expectAlert(/불러오지 못했습니다/);
    expect(pageText()).not.toMatch(/퀴즈가 없습니다/);
    expect(screen.queryByRole("textbox", { name: ANSWER_BOX_NAME })).toBeNull();

    await user.click(screen.getByRole("button", { name: RELOAD_BUTTON_NAME }));
    expect(await waitForAnswerBox()).toHaveValue("");
    expect(screen.getByText("세 방향 악수", { selector: "strong" })).toBeVisible();
    expect(questionCalls()).toHaveLength(2);
    expect(pageText()).not.toMatch(/불러오지 못했습니다/);
  });
});

describe("QuizPanel — 빈 답", () => {
  it.each([
    { what: "빈 답", draft: "" },
    { what: "공백뿐인 답", draft: "  \n " },
  ])("$what 으로 답 내기를 누르면 '답을 써 주세요'를 알리고 요청은 나가지 않으며, 답을 쓰면 알림이 사라진다", async ({ draft }) => {
    const { user, answerCalls } = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer()] });
    await waitForAnswerBox();
    if (draft !== "") await user.type(answerBox(), draft);
    await user.click(submitButton());
    await expectAlert(new RegExp(ANSWER_REQUIRED_TEXT));
    await settleNetwork();
    expect(answerCalls()).toHaveLength(0);

    await user.type(answerBox(), "SYN");
    await waitFor(() => expect(alertTexts()).not.toMatch(new RegExp(ANSWER_REQUIRED_TEXT)));
    await user.click(submitButton());
    await waitForCorrectAnswerHeading();
    expect(answerCalls()).toHaveLength(1);
  });
});

describe("QuizPanel — 초점이 화면 밖으로 떨어지지 않는다", () => {
  it.each([
    { what: "정답을 지금 불러올 수 없음", overrides: { correct_answer: null, correct_answer_unavailable: true } },
    { what: "질문이 바뀌어 정답을 보일 수 없음", overrides: { correct_answer: null, correct_answer_unavailable: false } },
  ])("저장됐지만 정답이 없으면($what) 키보드로 낸 뒤 초점이 '다음 질문' 단추에 있다", async ({ overrides }) => {
    const { user } = renderQuiz({ questions: [questionsResponse()], answers: [savedAnswer(overrides)] });
    await waitForAnswerBox();
    await tabUntil(user, answerBox);
    await user.keyboard("SYN");
    await user.tab();
    expect(submitButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    await expectAlert(/정답을/);
    await waitFor(() => expect(screen.getByRole("button", { name: NEXT_BUTTON_NAME })).toHaveFocus());
    expect(document.activeElement).not.toBe(document.body);
  });

  it("마지막 질문에서 '다음 질문'을 누르면 초점이 '다 풀었습니다' 끝 안내에 있다", async () => {
    const { user } = await reviewingFirstQuestion({ questions: [questionsResponse({ questions: [FIRST_QUESTION] })] });
    await tabUntil(user, () => screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(pageText()).toMatch(/다 풀었습니다/));
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.textContent ?? "").toMatch(/다 풀었습니다/);
  });
});

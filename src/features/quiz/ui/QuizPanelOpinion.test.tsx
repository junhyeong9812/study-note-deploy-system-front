// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { AnswerBody, AnswerData, GradeBody, NotSavedReason, QuestionsData, QuizQuestion } from "@/features/quiz/lib/quizFlow";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import {
  freshOpinionEvents, manualOpinionStream, opinionSse, opinionText, storedOpinionEvents,
} from "@/features/quiz/lib/quizOpinion.testing";
import QuizPanel from "./QuizPanel";

/*
 * 조각 3 · T5a — 퀴즈의 "모델의 의견" 칸(명세 2026-12-06 learning-path "조각 3 의 계약 — T5a front" · "설계 선검증의 반영" 3 · 11).
 *
 * 이 파일이 고정하는 계약:
 * - 답이 저장되고(saved) 정답이 보이면, 정답 아래 "모델의 의견" 칸(region)이 스스로 `POST /api/quiz/opinions` 를
 *   본문 `{"attempt_id"}`(낸 답의 시도 번호) · `Accept: text/event-stream` 으로 한 번 부른다. 토큰이 오는 대로 글이 는다.
 * - 의견은 채점을 고르지 않는다 — 채점 단추는 의견을 기다리지 않고 누를 수 있고, 의견이 무엇을 권해도 어느 단추도 눌려 있지 않다.
 * - 끝나면(done) 마지막 줄 `[권하는 채점: X]` 은 원문으로 보이지 않고, "모델의 의견은 틀릴 수 있습니다" 안내가 보인다.
 *   측정(12-07): 권하는 채점은 보이지 않는다 — 로컬 모델의 권하는 채점이 정확하지 않았다("권하는 채점: X" 를 그리지 않는다).
 * - 저장되지 않은 답 · 정답을 얻지 못한 답에는 청하지 않는다(칸도 없다).
 * - 실패(error 사건 · 거절 · 닿지 못함 · 끝 표시 없이 닫힘)는 칸 안의 조용한 한 줄(role="status") "의견을 받지 못했습니다" — 알림(alert)이 아니고 퀴즈의 흐름은 그대로.
 *   503 `busy` · 409 `in_progress` 는 "의견 다시 청하기" 단추 — 누르면 같은 시도 번호로 다시 부른다.
 * - 다음 질문으로 가거나 화면이 사라지면 앞 질문의 의견 · 스트림이 남지 않는다(요청을 끊고, 늦게 온 토큰을 붙이지 않는다).
 * - 의견의 글은 HTML 로 해석되지 않는다(채팅의 답과 같다).
 * - 잠금: `/api/quiz/opinions` 가 없는 옛 backend(404)에서도 채점 · 다음 질문이 그대로.
 */

// ---- 화면이 지키는 이름 · 글 ----
const OPINION_REGION_NAME = "모델의 의견";
const OPINION_RETRY_BUTTON_NAME = "의견 다시 청하기";
const OPINION_FAILED_TEXT = /의견을 받지 못했습니다/;
const OPINION_DISCLAIMER = /모델의 의견은 틀릴 수 있습니다/;
const ANSWER_BOX_NAME = "답";
const SUBMIT_BUTTON_NAME = "답 내기";
const NEXT_BUTTON_NAME = "다음 질문";
const CORRECT_ANSWER_HEADING_NAME = "정답";
const GRADE_BUTTON_NAMES = ["맞음", "부분", "틀림"];

// ---- 가짜 front 경로의 값 ----
const TOPIC = "cs/network/tcp-handshake";
const CONTENT_SHA = "a".repeat(40);
const hashOf = (number: number) => String(number).repeat(64).slice(0, 64);

function question(number: number, text: string): QuizQuestion {
  return { number, group: null, text, hash: hashOf(number), status: null };
}
const QUESTIONS = [question(1, "1. 세 방향 악수에서 SYN 다음에 오는 것은?"), question(2, "2. 연결을 끊을 때 오가는 신호는?")];

const ok = (data: unknown) => backendResponse(200, { success: true, data });
const fail = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });

const questionsResponse = () => ok({
  topic: TOPIC, content_sha: CONTENT_SHA, quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
  progress: "none", questions: QUESTIONS,
} satisfies QuestionsData);

const answerBodyOf = (call: BackendCall) => JSON.parse(call.body) as AnswerBody;
const correctAnswerOf = (number: number) => ({ number, title: `${number}. 정답`, text: `정답 글 ${number}: SYN-ACK 이 온다.` });

function savedAnswer(overrides: Partial<AnswerData> = {}) {
  return (call: BackendCall): Response => {
    const body = answerBodyOf(call);
    return ok({
      saved: true, not_saved_reason: null,
      attempt: { attempt_id: body.attempt_id, topic: body.topic, question_number: body.question_number,
        submitted_at: "2026-12-06T11:00:00Z", grade: null, graded_at: null },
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
  const body = JSON.parse(call.body) as GradeBody;
  return ok({ attempt: { attempt_id: body.attempt_id, topic: TOPIC, question_number: 1,
    submitted_at: "2026-12-06T11:00:00Z", grade: body.grade, graded_at: "2026-12-06T11:01:00Z" } });
}

// ---- 가짜 front 경로: 경로마다 차례대로 답한다. 준비하지 않은 호출은 적어 두고 테스트를 실패시킨다 ----
type Reply = Response | Error | ((call: BackendCall) => Response | Promise<Response>);
type Route = "questions" | "answers" | "grades" | "opinions";
type RouteScript = Partial<Record<Route, Reply[]>>;

function routeOf(call: BackendCall): Route | null {
  if (call.method === "GET" && call.url.pathname === "/api/quiz/questions") return "questions";
  if (call.method === "POST" && call.url.pathname === "/api/quiz/answers") return "answers";
  if (call.method === "POST" && call.url.pathname === "/api/quiz/grades") return "grades";
  if (call.url.pathname === "/api/quiz/opinions") return "opinions";
  return null;
}

let unexpectedCalls: string[] = [];

function quizRoutes(script: RouteScript) {
  const { calls } = fakeFrontRoutes(async (call) => {
    const route = routeOf(call);
    const reply = route === null ? undefined : script[route]?.shift();
    if (reply === undefined) {
      unexpectedCalls.push(`${call.method} ${call.url.pathname}${call.url.search}`);
      return fail(500, "unexpected_call_in_test");
    }
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(call) : reply;
  });
  const callsOf = (route: Route) => calls.filter((call) => routeOf(call) === route);
  return { answerCalls: () => callsOf("answers"), gradeCalls: () => callsOf("grades"), opinionCalls: () => callsOf("opinions") };
}

beforeEach(() => { unexpectedCalls = []; });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(unexpectedCalls, "준비하지 않은 경로를 불렀다").toEqual([]);
});

// ---- 화면을 찾는 도우미 ----
function renderQuiz(script: RouteScript) {
  const routes = quizRoutes({ questions: [questionsResponse()], ...script });
  const user = userEvent.setup();
  const view = render(<QuizPanel topic={TOPIC} />);
  return { ...routes, user, view };
}

const settleNetwork = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const opinionRegion = () => screen.getByRole("region", { name: OPINION_REGION_NAME });
const findOpinionRegion = () => screen.findByRole("region", { name: OPINION_REGION_NAME });
const queryOpinionRegion = () => screen.queryByRole("region", { name: OPINION_REGION_NAME });
const gradeButton = (name: string) => screen.getByRole("button", { name });
const alertTexts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "").join(" | ");

async function writeAndSubmit(user: UserEvent, text = "SYN-ACK 이 온다") {
  await user.type(await screen.findByRole("textbox", { name: ANSWER_BOX_NAME }), text);
  await user.click(screen.getByRole("button", { name: SUBMIT_BUTTON_NAME }));
}

/** 첫 질문에 답을 내 정답을 보는 데까지 — 의견의 경로에는 `opinions` 의 답이 쓰인다 */
async function reviewingFirstQuestion(script: RouteScript = {}) {
  const rendered = renderQuiz({ answers: [savedAnswer()], ...script });
  await writeAndSubmit(rendered.user);
  await screen.findByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });
  return rendered;
}

/** 의견의 요청이 나갈 때까지 기다려 그 요청을 */
async function waitForOpinionCall(opinionCalls: () => BackendCall[], count = 1): Promise<BackendCall> {
  await waitFor(() => expect(opinionCalls(), "의견을 청하지 않았다").toHaveLength(count));
  return opinionCalls()[count - 1];
}

/** 칸 안의 조용한 실패 한 줄을 기다린다 — role="status" 이고 alert 가 아니다 */
async function expectQuietFailure() {
  const region = await findOpinionRegion();
  await waitFor(() => {
    const statusTexts = within(region).queryAllByRole("status").map((status) => status.textContent ?? "");
    expect(statusTexts.some((text) => OPINION_FAILED_TEXT.test(text)), `칸 안의 status 에 실패 한 줄이 없다 — ${JSON.stringify(statusTexts)}`).toBe(true);
  });
  expect(alertTexts()).not.toMatch(/의견/);
}

// =====================================================================================
describe("QuizPanel 의 모델의 의견 — 스스로 한 번 청한다", () => {
  it("답이 저장되고 정답이 보이면 POST /api/quiz/opinions 를 그 시도 번호 하나만 실어 스트림으로 한 번 부른다", async () => {
    const { opinionCalls, answerCalls } = await reviewingFirstQuestion({ opinions: [opinionSse(freshOpinionEvents(opinionText("맞은 점: SYN-ACK.", "맞음")))] });
    const call = await waitForOpinionCall(opinionCalls);
    expect(call.method).toBe("POST");
    expect(JSON.parse(call.body)).toEqual({ attempt_id: answerBodyOf(answerCalls()[0]).attempt_id });
    expect(call.headers.get("accept")).toContain("text/event-stream");
    expect(call.headers.get("content-type")).toContain("application/json");
    await settleNetwork();
    expect(opinionCalls()).toHaveLength(1);
  });

  it("채점을 고른 뒤에도 의견을 다시 청하지 않는다 — 한 질문에 한 번", async () => {
    const { user, opinionCalls, gradeCalls } = await reviewingFirstQuestion({
      opinions: [opinionSse(freshOpinionEvents(opinionText("맞은 점: SYN-ACK.", "맞음")))], grades: [gradedResponse],
    });
    await waitForOpinionCall(opinionCalls);
    await user.click(gradeButton("맞음"));
    await waitFor(() => expect(gradeCalls()).toHaveLength(1));
    await settleNetwork();
    expect(opinionCalls()).toHaveLength(1);
  });

  it("토큰이 오는 대로 '모델의 의견' 칸의 글이 는다", async () => {
    const stream = manualOpinionStream();
    const { opinionCalls } = await reviewingFirstQuestion({ opinions: [stream.response] });
    await waitForOpinionCall(opinionCalls);
    await stream.send("start");
    await stream.send("token", { text: "맞은 점: SYN-ACK 을 짚었다." });
    expect(opinionRegion()).toHaveTextContent("맞은 점: SYN-ACK 을 짚었다.");
    await stream.send("token", { text: " 빠진 점: 마지막 ACK." });
    expect(opinionRegion()).toHaveTextContent("맞은 점: SYN-ACK 을 짚었다. 빠진 점: 마지막 ACK.");
    await stream.send("token", { text: "\n[권하는 채점: 부분]" });
    await stream.send("done");
    // 측정(12-07): 권하는 채점은 보이지 않는다
    expect(within(opinionRegion()).queryByText("권하는 채점: 부분")).toBeNull();
    expect(opinionRegion().textContent).not.toContain("[권하는 채점");
  });

  it("의견이 오는 중에도 채점 단추를 누를 수 있고, 누르면 채점이 나간다", async () => {
    const stream = manualOpinionStream();
    const { user, opinionCalls, gradeCalls } = await reviewingFirstQuestion({ opinions: [stream.response], grades: [gradedResponse] });
    await waitForOpinionCall(opinionCalls);
    await stream.send("queued", { position: 2 });
    for (const name of GRADE_BUTTON_NAMES) expect(gradeButton(name)).toBeEnabled();
    await user.click(gradeButton("부분"));
    await waitFor(() => expect(gradeCalls()).toHaveLength(1));
    expect(JSON.parse(gradeCalls()[0].body)).toMatchObject({ grade: "PARTIAL" });
  });

  it("의견의 요청이 아직 답하지 않아도(응답 전) 채점 단추를 누를 수 있다", async () => {
    let releaseOpinion!: (response: Response) => void;
    const pendingOpinion = new Promise<Response>((settle) => { releaseOpinion = settle; });
    const { user, opinionCalls, gradeCalls } = await reviewingFirstQuestion({ opinions: [() => pendingOpinion], grades: [gradedResponse] });
    await waitForOpinionCall(opinionCalls);
    await user.click(gradeButton("틀림"));
    await waitFor(() => expect(gradeCalls()).toHaveLength(1));
    await act(async () => { releaseOpinion(opinionSse([["done", {}]])); });
  });

  it.each([["맞음"], ["부분"], ["틀림"]] as const)(
    "의견이 '%s' 을 권해도 어느 채점 단추도 미리 눌려 있지 않고 채점은 나가지 않는다",
    async (suggested) => {
      const { opinionCalls, gradeCalls } = await reviewingFirstQuestion({
        opinions: [opinionSse(freshOpinionEvents(opinionText("맞은 점과 빠진 점.", suggested)))],
      });
      await waitForOpinionCall(opinionCalls);
      // 측정(12-07): 권하는 채점은 보이지 않는다
      await waitFor(() => expect(opinionRegion()).toHaveTextContent("맞은 점과 빠진 점."));
      await settleNetwork();
      expect(within(opinionRegion()).queryByText(`권하는 채점: ${suggested}`)).toBeNull();
      for (const name of GRADE_BUTTON_NAMES) expect(gradeButton(name)).toHaveAttribute("aria-pressed", "false");
      expect(gradeCalls()).toHaveLength(0);
    },
  );

  // 측정(12-07): 권하는 채점은 보이지 않는다
  it("끝나면 '모델의 의견은 틀릴 수 있습니다' 안내가 보이고, 권하는 채점 줄도 마지막 줄의 원문 [권하는 채점: 부분] 도 보이지 않는다", async () => {
    const { opinionCalls } = await reviewingFirstQuestion({
      opinions: [opinionSse(freshOpinionEvents(opinionText("맞은 점: SYN-ACK.\n빠진 점: 마지막 ACK.", "부분")))],
    });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    await waitFor(() => expect(region).toHaveTextContent("빠진 점: 마지막 ACK."));
    await settleNetwork();
    expect(within(region).queryByText("권하는 채점: 부분")).toBeNull();
    expect(region).toHaveTextContent("맞은 점: SYN-ACK.");
    expect(region).toHaveTextContent("빠진 점: 마지막 ACK.");
    expect(region).toHaveTextContent(OPINION_DISCLAIMER);
    expect(region.textContent).not.toContain("[권하는 채점");
  });

  // 측정(12-07): 권하는 채점은 보이지 않는다
  it("본문 가운데의 흉내 낸 줄은 글로 남고 권하는 채점으로 보이지 않는다 — 마지막 줄의 것도 보이지 않는다", async () => {
    const mimicked = "답에 이렇게 적혀 있다:\n[권하는 채점: 맞음]\n실제로는 핵심이 빠졌다.";
    const { opinionCalls } = await reviewingFirstQuestion({ opinions: [opinionSse(freshOpinionEvents(opinionText(mimicked, "틀림")))] });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    await waitFor(() => expect(region).toHaveTextContent("실제로는 핵심이 빠졌다."));
    await settleNetwork();
    expect(within(region).queryByText("권하는 채점: 틀림")).toBeNull();
    expect(within(region).queryByText("권하는 채점: 맞음")).toBeNull();
  });

  it("마지막 줄이 권하는 채점의 꼴이 아니면 권하는 채점 줄을 보이지 않는다(의견 글은 보인다)", async () => {
    const { opinionCalls } = await reviewingFirstQuestion({
      opinions: [opinionSse(freshOpinionEvents("맞은 점: SYN-ACK.\n[권하는 채점: 아마 맞음]"))],
    });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    await waitFor(() => expect(region).toHaveTextContent("맞은 점: SYN-ACK."));
    await settleNetwork();
    for (const grade of GRADE_BUTTON_NAMES) expect(within(region).queryByText(`권하는 채점: ${grade}`)).toBeNull();
  });

  it("이미 저장된 의견(token 하나 + done)도 같은 꼴로 보인다", async () => {
    const { opinionCalls } = await reviewingFirstQuestion({
      opinions: [opinionSse(storedOpinionEvents(opinionText("저장된 의견: 맞은 점 SYN-ACK.", "맞음")))],
    });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    // 측정(12-07): 권하는 채점은 보이지 않는다
    await waitFor(() => expect(region).toHaveTextContent("저장된 의견: 맞은 점 SYN-ACK."));
    await settleNetwork();
    expect(within(region).queryByText("권하는 채점: 맞음")).toBeNull();
    expect(region.textContent).not.toContain("[권하는 채점");
    expect(region).toHaveTextContent(OPINION_DISCLAIMER);
  });
});

// =====================================================================================
describe("QuizPanel 의 모델의 의견 — 청하지 않는 때", () => {
  it.each([["storage_unavailable"], ["new_visitor_rate_limited"], ["daily_limit_reached"]] as const)(
    "저장되지 않은 답(%s)에는 의견을 청하지 않고 칸도 없다",
    async (reason) => {
      // 저장되지 않으면 같은 시도 번호로 한 번 더 낸다 — 두 번 다 저장되지 않은 경우
      const { user, opinionCalls } = renderQuiz({ answers: [notSavedAnswer(reason), notSavedAnswer(reason)] });
      await writeAndSubmit(user);
      await screen.findByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });
      await settleNetwork();
      expect(opinionCalls()).toHaveLength(0);
      expect(queryOpinionRegion()).toBeNull();
    },
  );

  it.each([
    ["정답을 지금 불러올 수 없음", { correct_answer: null, correct_answer_unavailable: true }],
    ["질문이 바뀌어 정답을 보일 수 없음", { correct_answer: null, correct_answer_unavailable: false }],
  ] as const)("저장됐지만 정답을 얻지 못한 답(%s)에는 의견을 청하지 않는다", async (_label, overrides) => {
    const { user, opinionCalls, answerCalls } = renderQuiz({ answers: [savedAnswer(overrides)] });
    await writeAndSubmit(user);
    await waitFor(() => expect(answerCalls()).toHaveLength(1));
    await screen.findByRole("button", { name: NEXT_BUTTON_NAME });
    await settleNetwork();
    expect(opinionCalls()).toHaveLength(0);
    expect(queryOpinionRegion()).toBeNull();
  });

  it("정답을 다시 받아 보이게 되면 그때 한 번 청한다", async () => {
    const { user, opinionCalls, answerCalls } = renderQuiz({
      answers: [savedAnswer({ correct_answer: null, correct_answer_unavailable: true }), savedAnswer()],
      opinions: [opinionSse(freshOpinionEvents(opinionText("의견", "맞음")))],
    });
    await writeAndSubmit(user);
    await user.click(await screen.findByRole("button", { name: "다시 시도" }));
    await screen.findByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });
    const call = await waitForOpinionCall(opinionCalls);
    expect(JSON.parse(call.body)).toEqual({ attempt_id: answerBodyOf(answerCalls()[0]).attempt_id });
    await settleNetwork();
    expect(opinionCalls()).toHaveLength(1);
  });
});

// =====================================================================================
describe("QuizPanel 의 모델의 의견 — 실패는 조용한 한 줄이고 퀴즈는 그대로", () => {
  const nonJsonNotFound = () => new Response("<html>404</html>", { status: 404, headers: { "content-type": "text/html" } });
  it.each([
    ["error 사건(unavailable — 넘김 불가)", () => opinionSse([["start", {}], ["error", { code: "unavailable" }]])],
    ["답 글자 뒤의 error 사건", () => opinionSse([["start", {}], ["token", { text: "맞은 점" }], ["error", { code: "internal" }]])],
    ["끝 표시 없이 닫힌 스트림", () => opinionSse([["start", {}], ["token", { text: "맞은 점" }]])],
    ["404 not_found", () => fail(404, "not_found")],
    ["409 question_changed", () => fail(409, "question_changed")],
    ["422 꼴이 틀림", () => fail(422, "invalid_request")],
    ["429 daily_limit", () => fail(429, "daily_limit")],
    ["503 backend_unreachable(중계가 닿지 못함)", () => fail(503, "backend_unreachable")],
    ["JSON 이 아닌 404", nonJsonNotFound],
    ["닿지 못함(fetch 거절)", () => new TypeError("Failed to fetch")],
  ] as const)("%s → 칸 안에 '의견을 받지 못했습니다' 한 줄 · 다시 청하기 단추 없음 · 채점 · 다음 질문은 그대로", async (_label, reply) => {
    const made = reply();
    const { user, opinionCalls, gradeCalls } = await reviewingFirstQuestion({
      opinions: [made instanceof Error ? made : () => made], grades: [gradedResponse],
    });
    await waitForOpinionCall(opinionCalls);
    await expectQuietFailure();
    expect(screen.queryByRole("button", { name: OPINION_RETRY_BUTTON_NAME })).toBeNull();
    expect(screen.getByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME })).toBeVisible();

    await user.click(gradeButton("맞음"));
    await waitFor(() => expect(gradeCalls()).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    expect(await screen.findByRole("textbox", { name: ANSWER_BOX_NAME })).toHaveValue("");
    expect(screen.getByText(/연결을 끊을 때/)).toBeVisible();
    await settleNetwork();
    expect(opinionCalls()).toHaveLength(1);
  });

  it.each([
    ["503 busy(인스턴스의 의견 자리가 참)", () => fail(503, "busy")],
    ["409 in_progress(같은 시도의 의견을 만드는 중)", () => fail(409, "in_progress")],
  ] as const)("%s → '의견 다시 청하기' 단추 — 누르면 같은 시도 번호로 다시 부르고 의견이 보인다", async (_label, reply) => {
    const { user, opinionCalls, answerCalls } = await reviewingFirstQuestion({
      opinions: [reply(), opinionSse(freshOpinionEvents(opinionText("다시 청한 의견", "부분")))],
    });
    await waitForOpinionCall(opinionCalls);
    const retry = await screen.findByRole("button", { name: OPINION_RETRY_BUTTON_NAME });
    expect(alertTexts()).not.toMatch(/의견/);
    for (const name of GRADE_BUTTON_NAMES) expect(gradeButton(name)).toBeEnabled();

    await user.click(retry);
    const second = await waitForOpinionCall(opinionCalls, 2);
    expect(JSON.parse(second.body)).toEqual({ attempt_id: answerBodyOf(answerCalls()[0]).attempt_id });
    await waitFor(() => expect(opinionRegion()).toHaveTextContent("다시 청한 의견"));
    // 측정(12-07): 권하는 채점은 보이지 않는다
    expect(within(opinionRegion()).queryByText("권하는 채점: 부분")).toBeNull();
    expect(screen.queryByRole("button", { name: OPINION_RETRY_BUTTON_NAME })).toBeNull();
  });
});

// =====================================================================================
describe("QuizPanel 의 모델의 의견 — 질문을 넘기거나 화면이 사라지면 남지 않는다", () => {
  it("다음 질문으로 가면 앞 질문의 의견 칸이 사라지고 요청이 끊기며, 늦게 온 토큰은 새 질문의 칸에 붙지 않는다", async () => {
    const firstStream = manualOpinionStream();
    const secondStream = manualOpinionStream();
    const { user, opinionCalls, answerCalls } = await reviewingFirstQuestion({
      answers: [savedAnswer(), savedAnswer()], opinions: [firstStream.response, secondStream.response],
    });
    const firstCall = await waitForOpinionCall(opinionCalls);
    await firstStream.send("start");
    await firstStream.send("token", { text: "첫 질문의 의견" });
    expect(opinionRegion()).toHaveTextContent("첫 질문의 의견");

    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    await screen.findByRole("textbox", { name: ANSWER_BOX_NAME });
    expect(queryOpinionRegion()).toBeNull();
    await waitFor(() => expect(firstCall.signal.aborted, "앞 질문의 의견 요청이 끊기지 않았다").toBe(true));

    await firstStream.send("token", { text: "늦게온토큰" });
    expect(document.body.textContent).not.toContain("늦게온토큰");

    await writeAndSubmit(user, "FIN 과 ACK");
    await screen.findByRole("heading", { name: CORRECT_ANSWER_HEADING_NAME });
    const secondCall = await waitForOpinionCall(opinionCalls, 2);
    expect(JSON.parse(secondCall.body)).toEqual({ attempt_id: answerBodyOf(answerCalls()[1]).attempt_id });
    await firstStream.send("token", { text: "더늦은토큰" });
    await firstStream.send("done");
    await secondStream.send("start");
    await secondStream.send("token", { text: "둘째 질문의 의견" });
    const region = opinionRegion();
    expect(region).toHaveTextContent("둘째 질문의 의견");
    expect(region.textContent).not.toContain("첫 질문의 의견");
    expect(region.textContent).not.toContain("늦게온토큰");
    expect(region.textContent).not.toContain("더늦은토큰");
  });

  it("다음 질문으로 간 뒤 앞 질문의 거절(503 busy)이 늦게 와도 새 질문에 '의견 다시 청하기'가 생기지 않는다", async () => {
    let releaseFirst!: (response: Response) => void;
    const firstReply = new Promise<Response>((settle) => { releaseFirst = settle; });
    const { user, opinionCalls } = await reviewingFirstQuestion({ opinions: [() => firstReply] });
    await waitForOpinionCall(opinionCalls);
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    await screen.findByRole("textbox", { name: ANSWER_BOX_NAME });
    await act(async () => { releaseFirst(fail(503, "busy")); });
    await settleNetwork();
    expect(screen.queryByRole("button", { name: OPINION_RETRY_BUTTON_NAME })).toBeNull();
    expect(queryOpinionRegion()).toBeNull();
    expect(document.body.textContent).not.toMatch(OPINION_FAILED_TEXT);
  });

  it("의견을 받는 중에 화면이 사라지면 요청이 끊기고, 뒤에 온 사건으로 오류가 나지 않는다", async () => {
    const stream = manualOpinionStream();
    const { opinionCalls, view } = await reviewingFirstQuestion({ opinions: [stream.response] });
    const call = await waitForOpinionCall(opinionCalls);
    await stream.send("start");
    await stream.send("token", { text: "받는 중" });
    const consoleErrors = vi.spyOn(console, "error").mockImplementation(() => {});
    view.unmount();
    await waitFor(() => expect(call.signal.aborted, "의견 요청이 끊기지 않았다").toBe(true));
    await stream.send("token", { text: "사라진 뒤의 토큰" });
    await stream.send("done");
    await settleNetwork();
    expect(consoleErrors).not.toHaveBeenCalled();
  });
});

// =====================================================================================
describe("QuizPanel 의 모델의 의견 — 글은 HTML 로 해석되지 않는다", () => {
  afterEach(() => { delete (window as { opinionInjected?: unknown }).opinionInjected; });

  it("<img onerror> · <script> 가 든 의견은 글자로 보이고 그 요소가 DOM 에 생기지 않는다", async () => {
    const hostile = '맞은 점 <img src="x" onerror="window.opinionInjected=1"> 그리고 <script>window.opinionInjected=2</script> 끝';
    const { opinionCalls } = await reviewingFirstQuestion({ opinions: [opinionSse(freshOpinionEvents(opinionText(hostile, "틀림")))] });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    // 측정(12-07): 권하는 채점은 보이지 않는다 — 끝을 글로 기다린다
    await waitFor(() => expect(region).toHaveTextContent(OPINION_DISCLAIMER));
    await settleNetwork();
    expect(region.textContent).not.toContain("[권하는 채점");
    expect(region.querySelector("img, script")).toBeNull();
    expect(region.textContent).toContain('<img src="x" onerror="window.opinionInjected=1">');
    expect(region.textContent).toContain("<script>window.opinionInjected=2</script>");
    await settleNetwork();
    expect((window as { opinionInjected?: unknown }).opinionInjected).toBeUndefined();
  });

  // 측정(12-07): 권하는 채점은 보이지 않는다
  it("아주 긴 의견(2만 자)도 잘리지 않고 다 보이며 마지막 줄의 권하는 채점은 떼어 낸다", async () => {
    const longBody = `처음표지 ${"가나다라마바사 ".repeat(2_500)}끝표지`;
    const { opinionCalls } = await reviewingFirstQuestion({ opinions: [opinionSse(freshOpinionEvents(opinionText(longBody, "부분")))] });
    await waitForOpinionCall(opinionCalls);
    const region = await findOpinionRegion();
    await waitFor(() => expect(region.textContent).toContain("끝표지"));
    await settleNetwork();
    expect(region.textContent).not.toContain("[권하는 채점");
    expect(within(region).queryByText("권하는 채점: 부분")).toBeNull();
    expect(region.textContent).toContain("처음표지");
    expect(region.textContent).toContain("끝표지");
    expect((region.textContent ?? "").length).toBeGreaterThanOrEqual(longBody.length);
  });
});

// =====================================================================================
describe("잠금 — /api/quiz/opinions 가 없는 옛 backend 에서도 퀴즈의 흐름이 그대로", () => {
  it("의견의 경로가 404(봉투가 아닌 Spring 의 기본 몸)여도 정답 · 채점 · 다음 질문이 그대로이고 알림이 없다", async () => {
    const springNotFound = backendResponse(404, { timestamp: "2026-12-06T11:00:00Z", status: 404, error: "Not Found", path: "/api/quiz/opinions" });
    const { user, gradeCalls } = await reviewingFirstQuestion({ opinions: [springNotFound], grades: [gradedResponse] });
    expect(screen.getByText("정답 글 1: SYN-ACK 이 온다.")).toBeVisible();
    await user.click(gradeButton("부분"));
    await waitFor(() => expect(gradeCalls()).toHaveLength(1));
    await waitFor(() => expect(gradeButton("부분")).toHaveAttribute("aria-pressed", "true"));
    await user.click(screen.getByRole("button", { name: NEXT_BUTTON_NAME }));
    expect(await screen.findByRole("textbox", { name: ANSWER_BOX_NAME })).toHaveValue("");
    expect(alertTexts()).toBe("");
  });
});

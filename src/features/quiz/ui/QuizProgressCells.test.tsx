// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnswerBody, ProgressLoad, QuestionStatus } from "@/features/quiz/lib/quizFlow";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import QuizPanel from "./QuizPanel";
import { QuizRecordContext } from "./QuizRecordContext";

/* 퀴즈 머리의 칸 — 질문마다 상태 하나와 낱말, "지금"과 "오늘 복습"이 그 위에 겹친다. 채점(last_grade)이 오면 맞음 · 부분 · 틀림, 없으면 답했는지까지만 말한다 */

const TOPIC = "cs/os/process";
const FRESH: QuestionStatus = { answered: false, awaiting_grade: false, stage: null, next_review_on: null, due: false, has_outdated_attempts: false };
const ANSWERED = { ...FRESH, answered: true };
const envelope = (data: unknown) => backendResponse(200, { success: true, data });

function renderQuiz(statuses: (QuestionStatus | null)[], options: { progress?: ProgressLoad; gradeFails?: boolean; answerArrives?: Promise<void>; gradeArrives?: Promise<void>; listArrives?: Promise<void>; beside?: ReactNode } = {}) {
  const loadQuestions = vi.fn(() => envelope({
    topic: TOPIC, content_sha: "a".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: options.progress ?? "loaded",
    questions: statuses.map((status, index) => ({ number: index + 1, group: null, text: `질문 글 ${index + 1}`, hash: "b".repeat(64), status })),
  }));
  fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/quiz/questions") return options.listArrives ? options.listArrives.then(loadQuestions) : loadQuestions();
    if (call.url.pathname === "/api/quiz/grades") {
      if (options.gradeFails) return backendRejection(503, "storage_unavailable");
      return options.gradeArrives ? options.gradeArrives.then(() => envelope({})) : envelope({});
    }
    if (call.url.pathname === "/api/quiz/answers") {
      const body = JSON.parse(call.body) as AnswerBody;
      const answer = () => envelope({
        saved: true, not_saved_reason: null, attempt: { attempt_id: body.attempt_id, topic: TOPIC, question_number: body.question_number, submitted_at: "", grade: null, graded_at: null },
        correct_answer: { number: body.question_number, title: "제목", text: "정답 글" }, correct_answer_unavailable: false,
      });
      return options.answerArrives ? options.answerArrives.then(answer) : answer();
    }
    return backendRejection(503, "busy");
  });
  const report = vi.fn();
  render(<QuizRecordContext.Provider value={report}><QuizPanel topic={TOPIC} />{options.beside}</QuizRecordContext.Provider>);
  return { report, loadQuestions };
}

const cellNames = async () => within(await screen.findByRole("list", { name: "질문마다의 상태" })).getAllByRole("img").map((cell) => cell.getAttribute("aria-label"));
async function answerCurrent() {
  await userEvent.type(await screen.findByRole("textbox", { name: "답" }), "내 답");
  await userEvent.click(screen.getByRole("button", { name: "답 내기" }));
  await screen.findByRole("heading", { name: "정답" });
}
const next = () => userEvent.click(screen.getByRole("button", { name: "다음 질문" }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("퀴즈의 칸", () => {
  it("답함 · 채점 안 함 · 아직과 겹치는 지금 — 칸마다 낱말이 있고, 곁의 범례가 있는 상태의 수를 적는다", async () => {
    renderQuiz([ANSWERED, { ...ANSWERED, awaiting_grade: true }, FRESH, FRESH, FRESH]);
    expect(await cellNames()).toEqual(["1번 답함", "2번 채점 안 함", "3번 아직, 지금", "4번 아직", "5번 아직"]);
    expect(screen.getByText("5개 가운데 2개 답함")).toBeVisible();
    for (const word of ["답함 1", "채점 안 함 1", "지금", "아직 3"]) expect(screen.getByText(word)).toBeVisible();
    expect(screen.queryByText(/주황 표/)).toBeNull();
  });

  it("마지막 채점이 오면 맞음 · 부분 · 틀림 — 채점을 기다리면 '채점 안 함'이 앞서고, 모르는 낱말은 '답함'", async () => {
    renderQuiz([
      { ...ANSWERED, last_grade: "CORRECT", due: true }, { ...ANSWERED, last_grade: "PARTIAL" }, { ...ANSWERED, last_grade: "WRONG" },
      { ...ANSWERED, last_grade: "CORRECT", awaiting_grade: true }, { ...ANSWERED, last_grade: "EXCELLENT" as "CORRECT" }, { ...ANSWERED, last_grade: null }, FRESH,
    ]);
    expect(await cellNames()).toEqual(["1번 맞음, 지금, 오늘 복습", "2번 부분", "3번 틀림", "4번 채점 안 함", "5번 답함", "6번 답함", "7번 아직"]);
    for (const word of ["맞음 1", "부분 1", "틀림 1", "답함 2", "채점 안 함 1", "아직 1"]) expect(screen.getByText(word)).toBeVisible();
  });

  it("다시 푼 답은 채점할 때까지 '채점 안 함', 채점하면 새 채점이 전의 것을 대신한다", async () => {
    renderQuiz([{ ...ANSWERED, last_grade: "CORRECT", due: true }]);
    await answerCurrent();
    expect(await cellNames()).toEqual(["1번 채점 안 함, 지금"]);
    await userEvent.click(screen.getByRole("button", { name: "부분" }));
    await vi.waitFor(async () => expect(await cellNames()).toEqual(["1번 부분, 지금"]));
  });

  it("채점 단추에는 저마다의 칸이 곁에 있고 이름은 낱말 그대로다", async () => {
    renderQuiz([FRESH]);
    await answerCurrent();
    const marks = within(screen.getByRole("group", { name: "스스로 채점" })).getAllByRole("button").map((choice) => [choice.textContent, choice.querySelector("[data-state]")?.getAttribute("data-state")]);
    expect(marks).toEqual([["맞음", "done"], ["부분", "part"], ["틀림", "bad"]]);
  });

  it("오늘 복습할 질문은 상태에 겹친다 — 지금 푸는 질문도 표와 수에 든다", async () => {
    renderQuiz([ANSWERED, { ...ANSWERED, due: true }, { ...ANSWERED, due: true }]);
    expect(await cellNames()).toEqual(["1번 답함", "2번 답함, 지금, 오늘 복습", "3번 답함, 오늘 복습"]);
    expect(screen.getByText("주황 표 = 오늘 복습할 질문 2")).toBeVisible();
  });

  it("낸 답은 바로 세고, 채점하지 않고 넘어가면 '채점 안 함', 채점하면 그 채점 — 목록을 다시 묻지 않는다", async () => {
    const { report, loadQuestions } = renderQuiz([FRESH, FRESH, FRESH]);
    await answerCurrent();
    expect(screen.getByText("3개 가운데 1개 답함")).toBeVisible();
    expect(await cellNames()).toEqual(["1번 채점 안 함, 지금", "2번 아직", "3번 아직"]);
    await next();
    expect(await cellNames()).toEqual(["1번 채점 안 함", "2번 아직, 지금", "3번 아직"]);
    await answerCurrent();
    await userEvent.click(screen.getByRole("button", { name: "틀림" }));
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "맞음" })).toBeDisabled());
    await next();
    expect(await cellNames()).toEqual(["1번 채점 안 함", "2번 틀림", "3번 아직, 지금"]);
    expect(report).toHaveBeenLastCalledWith(expect.any(Boolean), { answered: 2, total: 3 });
    expect(loadQuestions).toHaveBeenCalledTimes(1);
  });

  it("채점이 저장되지 않으면 '채점 안 함' 그대로", async () => {
    renderQuiz([FRESH, FRESH], { gradeFails: true });
    await answerCurrent();
    await userEvent.click(screen.getByRole("button", { name: "맞음" }));
    await screen.findByText(/채점이 기록되지 않았습니다/);
    await next();
    expect(await cellNames()).toEqual(["1번 채점 안 함", "2번 아직, 지금"]);
  });

  it("다시 푼 복습은 '오늘 복습'에서 빠진다", async () => {
    renderQuiz([{ ...ANSWERED, due: true }, { ...ANSWERED, due: true }]);
    await answerCurrent();
    await next();
    expect(await cellNames()).toEqual(["1번 채점 안 함", "2번 답함, 지금, 오늘 복습"]);
  });

  it("기록을 읽지 못했으면 답한 수도 '아직'도 말하지 않는다", async () => {
    const { report } = renderQuiz([null, null], { progress: "unavailable" });
    expect(await cellNames()).toEqual(["1번 기록 모름, 지금", "2번 기록 모름"]);
    expect(screen.queryByText(/개 답함/)).toBeNull();
    expect(report).toHaveBeenLastCalledWith(false, null);
  });

  it("기록을 지우면 칸도 '아직'으로 돌아가고, 지운 뒤에 낸 답부터 다시 센다", async () => {
    const { report } = renderQuiz([{ ...ANSWERED, last_grade: "CORRECT" }, FRESH, FRESH, FRESH]);
    await answerCurrent();
    await next();
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    expect(await cellNames()).toEqual(["1번 아직", "2번 아직", "3번 아직, 지금", "4번 아직"]);
    expect(report).toHaveBeenLastCalledWith(false, { answered: 0, total: 4 });
    await answerCurrent();
    expect(screen.getByText("4개 가운데 1개 답함")).toBeVisible();
  });

  it("다 풀어도 칸은 남는다", async () => {
    renderQuiz([ANSWERED]);
    await screen.findByText(/지금 풀 질문이 없습니다/);
    expect(await cellNames()).toEqual(["1번 답함"]);
  });

  it("의견은 정답 아래 — 늦게 와도 읽던 정답을 밀지 않는다. 채점 줄은 맨 뒤", async () => {
    renderQuiz([FRESH]);
    await answerCurrent();
    const order = [screen.getByRole("region", { name: "내 답" }), screen.getByRole("region", { name: "정답" }), screen.getByRole("region", { name: "모델의 의견" }), screen.getByRole("group", { name: "스스로 채점" })];
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe("답이 온 때의 초점", () => {
  async function submitAndWait(beside: ReactNode, meanwhile: () => Promise<void>) {
    let arrive = () => {};
    renderQuiz([FRESH], { answerArrives: new Promise((resolve) => { arrive = resolve; }), beside });
    await userEvent.type(await screen.findByRole("textbox", { name: "답" }), "내 답");
    await userEvent.click(screen.getByRole("button", { name: "답 내기" }));
    await meanwhile();
    await act(async () => { arrive(); });
    return screen.findByRole("heading", { name: "정답" });
  }

  it("기다리고 있었으면 정답으로 옮긴다", async () => {
    expect(await submitAndWait(null, async () => {})).toHaveFocus();
  });

  it("퀴즈 밖의 입력 칸에 쓰고 있으면 옮기지 않는다", async () => {
    await submitAndWait(<input aria-label="질문" />, async () => { await userEvent.type(screen.getByRole("textbox", { name: "질문" }), "왜"); });
    expect(screen.getByRole("textbox", { name: "질문" })).toHaveFocus();
  });

  it("시트가 열려 있으면 그 안의 단추에 있어도 옮기지 않는다", async () => {
    await submitAndWait(<div role="dialog" aria-modal="true"><button>닫기</button></div>, async () => { act(() => screen.getByRole("button", { name: "닫기" }).focus()); });
    expect(screen.getByRole("button", { name: "닫기" })).toHaveFocus();
  });
});

describe("기록을 지우기 전에 보낸 요청의 늦은 응답", () => {
  const deleteRecords = () => act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
  function gate() {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    return { opened, open: () => act(async () => { open(); }) };
  }

  it("답 — 정답은 보이고 칸은 '아직' 그대로, 지운 뒤에 낸 다음 답은 센다", async () => {
    const { opened, open } = gate();
    renderQuiz([FRESH, FRESH], { answerArrives: opened });
    await userEvent.type(await screen.findByRole("textbox", { name: "답" }), "내 답");
    await userEvent.click(screen.getByRole("button", { name: "답 내기" }));
    deleteRecords();
    await open();
    expect(await screen.findByRole("heading", { name: "정답" })).toBeVisible();
    expect(await cellNames()).toEqual(["1번 아직, 지금", "2번 아직"]);
    await next();
    await answerCurrent();
    expect(await cellNames()).toEqual(["1번 아직", "2번 채점 안 함, 지금"]);
  });

  it("채점 — 고른 단추는 그대로이고 칸은 칠하지 않는다", async () => {
    const { opened, open } = gate();
    renderQuiz([FRESH, FRESH], { gradeArrives: opened });
    await answerCurrent();
    await userEvent.click(screen.getByRole("button", { name: "맞음" }));
    deleteRecords();
    await open();
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "부분" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "맞음" })).toHaveAttribute("aria-pressed", "true");
    expect(await cellNames()).toEqual(["1번 아직, 지금", "2번 아직"]);
  });

  it("질문 목록 — 지우기 전의 상태로 그리지 않는다", async () => {
    const { opened, open } = gate();
    renderQuiz([{ ...ANSWERED, last_grade: "CORRECT" }, FRESH], { listArrives: opened });
    deleteRecords();
    await open();
    expect(await cellNames()).toEqual(["1번 아직", "2번 아직, 지금"]);
  });
});

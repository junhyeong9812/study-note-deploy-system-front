// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnswerBody, QuestionStatus, QuizQuestion } from "@/features/quiz/lib/quizFlow";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { opinionSse } from "@/features/quiz/lib/quizOpinion.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import QuizPanel from "./QuizPanel";
import CsTopicView from "./CsTopicView";

/*
 * 조각 3 · T5a — 질문 칸의 안내 글자가 돌아오는 때(리뷰 반영 12-06):
 * - 기록을 지우면(푸터의 사건) "질문 입력"으로 돌아오고, 같은 화면에서 다시 낸 답이 저장되면 다시 바뀐다.
 * - 다른 주제로 옮기면(같은 화면 컴포넌트에 다른 정리 글) 돌아오고, 앞 주제의 상태로 새 주제에 기록이 있다고 알리지 않는다(한순간도).
 */

// 부하가 큰 기계에서(다른 빌드와 함께) 기다림이 5초까지 갈 수 있다 — 테스트 하나의 기한은 그 몇 배로
vi.setConfig({ testTimeout: 20_000 });

const AWARE_PLACEHOLDER = "이 주제의 내 답과 진행을 알고 답합니다";
const DEFAULT_PLACEHOLDER = "질문 입력";
const TOPIC = "cs/os/process";
const OTHER_TOPIC = "cs/os/thread";
const summaryOf = (topic: string) => `${topic}/2-summary.md`;
const hashOf = (number: number) => String(number).repeat(64).slice(0, 64);

const ANSWERED: QuestionStatus = { answered: true, awaiting_grade: false, stage: "ONE_DAY", next_review_on: "2026-12-07", due: false, has_outdated_attempts: false };
const UNANSWERED: QuestionStatus = { answered: false, awaiting_grade: false, stage: null, next_review_on: null, due: false, has_outdated_attempts: false };

function question(number: number, status: QuestionStatus | null): QuizQuestion {
  return { number, group: null, text: `${number}. 질문 ${number}`, hash: hashOf(number), status };
}

/** 주제마다 질문 목록(없으면 답하지 않고 기다린다) */
let questionsByTopic: Record<string, QuizQuestion[] | undefined>;

function questionsResponse(topic: string, questions: QuizQuestion[]) {
  return backendResponse(200, { success: true, data: {
    topic, content_sha: "c".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "loaded", questions,
  } });
}

beforeEach(() => {
  questionsByTopic = { [TOPIC]: [question(1, UNANSWERED), question(2, ANSWERED)] };
  window.localStorage.clear();
  fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/quiz/questions": {
        const topic = call.url.searchParams.get("topic") ?? "";
        const questions = questionsByTopic[topic];
        return questions === undefined ? new Promise<Response>(() => {}) : questionsResponse(topic, questions);
      }
      case "/api/quiz/answers": {
        const body = JSON.parse(call.body) as AnswerBody;
        return backendResponse(200, { success: true, data: {
          saved: true, not_saved_reason: null,
          attempt: { attempt_id: body.attempt_id, topic: body.topic, question_number: body.question_number,
            submitted_at: "2026-12-06T11:00:00Z", grade: null, graded_at: null },
          correct_answer: { number: body.question_number, title: "정답", text: "정답 글" }, correct_answer_unavailable: false,
        } });
      }
      case "/api/quiz/opinions": return opinionSse([["token", { text: "의견\n[권하는 채점: 맞음]" }], ["done", {}]]);
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/history/doc": return backendResponse(200, { success: true, data: { commits: [] } });
      default: return backendRejection(404, "unexpected_path");
    }
  });
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

function topicView(topic: string) {
  return (
    <CsTopicView title={topic} summary={{ path: summaryOf(topic), markdown: "## 정리\n\n정리 글" }}
                 quiz={<QuizPanel topic={topic} />} chatDocPath={summaryOf(topic)} />
  );
}

const chatInput = () => within(screen.getByRole("region", { name: "문서에게 질문" })).getByRole("textbox");
const deleteRecords = () => act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });

async function submitAnswer() {
  const user = userEvent.setup();
  await user.type(await screen.findByRole("textbox", { name: "답" }, { timeout: 5_000 }), "실행 중인 프로그램");
  await user.click(screen.getByRole("button", { name: "답 내기" }));
  await screen.findByRole("heading", { name: "정답" }, { timeout: 5_000 });
  return user;
}

describe("기록을 지우면 안내 글자가 돌아온다", () => {
  it("답한 질문이 있어 바뀐 글자가 기록을 지우면 '질문 입력'으로 돌아온다", async () => {
    render(topicView(TOPIC));
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    await deleteRecords();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER), { timeout: 5_000 });
  });

  it("지운 뒤 같은 화면에서 낸 답이 저장되면 다시 바뀐다(받아 둔 목록의 '답함'은 지운 뒤로 세지 않는다)", async () => {
    render(topicView(TOPIC));
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    await deleteRecords();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER), { timeout: 5_000 });
    await submitAnswer();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
  });

  it("보던 답이 저장된 채로 지우면 돌아오고, 다음 질문에서 낸 답이 저장되면 다시 바뀐다", async () => {
    questionsByTopic[TOPIC] = [question(1, UNANSWERED), question(2, UNANSWERED)];
    render(topicView(TOPIC));
    const user = await submitAnswer();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    await deleteRecords();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER), { timeout: 5_000 });
    await user.click(screen.getByRole("button", { name: "다음 질문" }));
    await submitAnswer();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
  });
});

describe("다른 주제로 옮기면 돌아온다", () => {
  it("같은 화면 컴포넌트에 다른 주제(정리 글 · 퀴즈)를 그리면 '질문 입력'으로", async () => {
    questionsByTopic[OTHER_TOPIC] = [question(1, UNANSWERED)];
    const view = render(topicView(TOPIC));
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    view.rerender(topicView(OTHER_TOPIC));
    await within(screen.getByRole("region", { name: "퀴즈" })).findByText(/질문 1/, undefined, { timeout: 5_000 });
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER), { timeout: 5_000 });
  });

  it("퀴즈가 없는 다른 글로 옮겨도(알리는 퀴즈가 없다) '질문 입력'으로", async () => {
    const view = render(topicView(TOPIC));
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    view.rerender(
      <CsTopicView title="퀴즈 없는 글" summary={{ path: summaryOf(OTHER_TOPIC), markdown: "## 정리\n\n정리 글" }}
                   quiz={null} chatDocPath={summaryOf(OTHER_TOPIC)} />,
    );
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER), { timeout: 5_000 });
  });

  it("옮긴 순간에도 앞 주제의 상태로 새 주제에 기록이 있다고 알리지 않는다(안내 글자가 한 번도 바뀌지 않는다)", async () => {
    const view = render(topicView(TOPIC));
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
    // 바뀌기 전의 값을 모은다 — 첫 값은 옮기기 전의 글자(바뀐 글자)이고, 그 뒤의 값이 옮기는 동안 거친 글자다
    const before: (string | null)[] = [];
    const input = chatInput();
    const observer = new MutationObserver((records) => { for (const record of records) before.push(record.oldValue); });
    observer.observe(input, { attributes: true, attributeFilter: ["placeholder"], attributeOldValue: true });
    view.rerender(topicView(OTHER_TOPIC));   // 새 주제의 질문 목록은 오지 않는다 — 앞 주제의 상태가 남는 동안을 본다
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    observer.disconnect();
    expect(chatInput()).toBe(input);
    expect(input).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
    expect(before[0]).toBe(AWARE_PLACEHOLDER);
    expect(before.slice(1).filter((value) => value === AWARE_PLACEHOLDER), `옮기는 동안 거친 글자 — ${JSON.stringify(before)}`).toEqual([]);
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnswerBody, QuestionStatus, QuizQuestion } from "@/features/quiz/lib/quizFlow";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { opinionSse } from "@/features/quiz/lib/quizOpinion.testing";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import QuizPanel from "./QuizPanel";
import CsTopicView from "./CsTopicView";

/*
 * 조각 3 · T5a — 채팅이 진행을 안다(명세 2026-12-06 learning-path "조각 3 의 계약 — T5a front" 의 채팅 칸).
 * backend 는 방문자 쿠키가 있을 때만 진행을 싣는다 — front 는 이 주제의 퀴즈 기록이 있을 때로 가른다.
 *
 * 이 파일이 고정하는 계약:
 * - 주제 화면(페이지가 그리는 꼴 그대로: CsTopicView 의 퀴즈 자리에 QuizPanel · 질문 칸은 정리 글)에서 이 주제의 퀴즈 기록이 있으면
 *   질문 칸 입력의 안내 글자(placeholder)가 "이 주제의 내 답과 진행을 알고 답합니다".
 *   "기록이 있다" = 질문 목록의 어느 질문이든 `status.answered` 가 참 · 또는 이 화면에서 낸 답이 저장됨(saved).
 * - 그 밖(기록 없음 · 저장되지 않은 답 · 단일 글의 채팅)은 지금의 글자 "질문 입력" 그대로.
 * - 답을 만드는 동안의 글자("답변 생성 중…")는 그대로다(이 파일은 보지 않는다).
 */

const AWARE_PLACEHOLDER = "이 주제의 내 답과 진행을 알고 답합니다";
const DEFAULT_PLACEHOLDER = "질문 입력";
const TOPIC = "cs/os/process";
const SUMMARY_PATH = `${TOPIC}/2-summary.md`;
const hashOf = (number: number) => String(number).repeat(64).slice(0, 64);

const ANSWERED: QuestionStatus = { answered: true, awaiting_grade: false, stage: "ONE_DAY", next_review_on: "2026-12-07", due: false, has_outdated_attempts: false };
const UNANSWERED: QuestionStatus = { answered: false, awaiting_grade: false, stage: null, next_review_on: null, due: false, has_outdated_attempts: false };

function question(number: number, status: QuestionStatus | null): QuizQuestion {
  return { number, group: null, text: `${number}. 프로세스 질문 ${number}`, hash: hashOf(number), status };
}

interface Script { questions: QuizQuestion[]; progress: "none" | "loaded" | "unavailable"; saved?: boolean }
let script: Script;
let calls: BackendCall[];

beforeEach(() => {
  script = { questions: [question(1, null), question(2, null)], progress: "none", saved: true };
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/quiz/questions":
        return backendResponse(200, { success: true, data: {
          topic: TOPIC, content_sha: "c".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
          progress: script.progress, questions: script.questions,
        } });
      case "/api/quiz/answers": {
        const body = JSON.parse(call.body) as AnswerBody;
        const saved = script.saved !== false;
        return backendResponse(200, { success: true, data: {
          saved, not_saved_reason: saved ? null : "storage_unavailable",
          attempt: saved ? { attempt_id: body.attempt_id, topic: TOPIC, question_number: body.question_number,
            submitted_at: "2026-12-06T11:00:00Z", grade: null, graded_at: null } : null,
          correct_answer: { number: body.question_number, title: "정답", text: "정답 글" }, correct_answer_unavailable: false,
        } });
      }
      case "/api/quiz/opinions": return opinionSse([["token", { text: "의견\n[권하는 채점: 맞음]" }], ["done", {}]]);
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/history/doc": return backendResponse(200, { success: true, data: { commits: [] } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
});

// jsdom 에는 요소의 scrollTo 가 없다 — 채팅 패널이 새 말에 맞춰 내려 보내는 데 쓴다
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

/** 페이지가 그리는 꼴 그대로 — 퀴즈 자리에 이 주제의 QuizPanel, 질문 칸은 정리 글 */
async function renderTopicReady() {
  render(
    <CsTopicView title="프로세스" summary={{ path: SUMMARY_PATH, markdown: "## 프로세스\n\n정리 글" }}
                 quiz={<QuizPanel topic={TOPIC} />} chatDocPath={SUMMARY_PATH} />,
  );
  await within(screen.getByRole("region", { name: "퀴즈" })).findByRole("textbox", { name: "답" }, { timeout: 5_000 });
}

const chatInput = () => within(screen.getByRole("region", { name: "문서에게 질문" })).getByRole("textbox");
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("질문 칸의 안내 글자 — 이 주제의 퀴즈 기록이 있으면 진행을 안다고 알린다", () => {
  it("질문 목록에 답한 질문이 하나라도 있으면 안내 글자가 '이 주제의 내 답과 진행을 알고 답합니다'", async () => {
    script = { ...script, progress: "loaded", questions: [question(1, UNANSWERED), question(2, ANSWERED), question(3, UNANSWERED)] };
    await renderTopicReady();
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
  });

  it("이 화면에서 낸 답이 저장되면 그때부터 안내 글자가 바뀐다", async () => {
    await renderTopicReady();
    expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "답" }), "실행 중인 프로그램");
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    await screen.findByRole("heading", { name: "정답" }, { timeout: 5_000 });
    await waitFor(() => expect(chatInput()).toHaveAttribute("placeholder", AWARE_PLACEHOLDER), { timeout: 5_000 });
  });
});

describe("잠금 — 기록이 없거나 단일 글이면 지금의 안내 글자 그대로", () => {
  it.each([
    ["방문자 쿠키가 없음(progress none · 상태 없음)", "none", [question(1, null), question(2, null)]],
    ["기록을 읽었지만 답한 질문이 없음", "loaded", [question(1, UNANSWERED), question(2, UNANSWERED)]],
    ["기록을 불러오지 못함", "unavailable", [question(1, null), question(2, null)]],
  ] as const)("%s → '질문 입력'", async (_label, progress, questions) => {
    script = { ...script, progress, questions: [...questions] };
    await renderTopicReady();
    await settle();
    expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
  });

  it("이 화면에서 낸 답이 저장되지 않았으면 '질문 입력' 그대로", async () => {
    script = { ...script, saved: false };
    await renderTopicReady();
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "답" }), "실행 중인 프로그램");
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    await screen.findByRole("heading", { name: "정답" }, { timeout: 5_000 });
    await settle();
    expect(chatInput()).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
    expect(calls.some((call) => call.url.pathname === "/api/quiz/opinions")).toBe(false);
  });

  it("단일 글의 채팅(퀴즈 없이 그린 ChatPanel)은 퀴즈 주제의 정리 글이어도 '질문 입력'", async () => {
    render(<ChatPanel docPath={SUMMARY_PATH} />);
    await settle();
    expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
  });
});

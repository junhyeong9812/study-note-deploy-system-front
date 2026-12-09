// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { reviewTodayOf, type ReviewItem, type ReviewTodayData } from "@/features/review/lib/reviewToday";
import { unfinishedReviewCount } from "@/features/review/lib/reviewTodayCount";
import {
  REVIEW_TRUTHS, giveUpOnlyItemAt, hiddenReviewMarks, reviewItemAt, reviewTodayData, submittedReviewToday,
} from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "./ReviewTodayView";

/*
 * 오늘의 복습의 새 질문 `N<k>`(명세(study-note) "조각 5 의 계약 — 새 질문 N 을 받는다"의 5 · 6 · "고침 1"의 6 · 7 · "고침 1 의 덧붙임" (나)).
 * 항목의 `question` 은 `"N1"` — front 는 이름을 불투명한 글자로 다룬다: 같은 칸으로 그리고, answers · give-ups 의 본문에 받은 이름 그대로 싣는다
 * (confirmations 의 본문은 시도 id 와 요소뿐 — 이름이 없다). 같은 주제의 Q1 과 N1 은 다른 항목이다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));

const WAIT = { timeout: 5_000 };
const NEW = REVIEW_TRUTHS.newQuestion;
const MY_ANSWER = "커널 모드에서만 쓰는 명령이다";
const PENDING_ID = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];
const ok = (data: ReviewTodayData) => backendResponse(200, { success: true, data });
const submitted = (data: ReviewTodayData) => ok(submittedReviewToday(data));
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);
const wholeText = () => document.body.textContent ?? "";

/** 서버가 받은 목록처럼 — JSON 으로 오가고 파서를 거친 것 */
const parsed = (data: ReviewTodayData) => reviewTodayOf(JSON.parse(JSON.stringify(data)));

/** 같은 주제의 N1 과 Q1(elements) — N1 이 끝나면 backend 처럼 목록의 끝으로 */
function listWithNew(first: ReviewItem): ReviewTodayData {
  const rest = [reviewItemAt("elements", "ANSWER")];
  return reviewTodayData(first.state === "DONE" ? [...rest, first] : [first, ...rest]);
}

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/review/answers"] = (call) => submitted(listWithNew(reviewItemAt("newQuestion", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
  replies["/api/review/suggestions"] = () => backendRejection(503, "suggestion_unavailable");
  replies["/api/review/confirmations"] = (call) =>
    submitted(listWithNew(reviewItemAt("newQuestion", "DONE", { attemptId: String(bodyOf(call).attempt_id), grade: "PARTIAL" })));
  replies["/api/review/give-ups"] = (call) =>
    submitted(listWithNew(reviewItemAt("newQuestion", "DONE", { attemptId: String(bodyOf(call).attempt_id), grade: "WRONG" })));
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    return reply ? reply(call) : backendRejection(404, "unexpected_path");
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderReview = (data: ReviewTodayData) => render(<ReviewTodayView initialData={parsed(data)} />);

describe("새 질문 N — 오늘의 복습의 파서 · 수", () => {
  it("question 이 'N1' 인 항목을 상태마다 받는다(ANSWER · CONFIRM · DONE · give_up_only) · 머리띠의 수에 든다", () => {
    const data = parsed(reviewTodayData([
      reviewItemAt("newQuestion", "ANSWER"), reviewItemAt("newQuestion", "CONFIRM"), reviewItemAt("newQuestion", "DONE"),
      giveUpOnlyItemAt("newQuestion", "CONFIRM", PENDING_ID),
    ]));
    expect(data!.items.map((item) => [item.question, item.state])).toEqual([["N1", "ANSWER"], ["N1", "CONFIRM"], ["N1", "DONE"], ["N1", "CONFIRM"]]);
    expect(data!.items[2].answer_text).toBe(NEW.answerText);
    expect(data!.items[3].give_up_only).toBe(true);
    expect(unfinishedReviewCount(data!)).toBe(3);
  });
});

describe("새 질문 N — 오늘의 복습 화면", () => {
  it("N1 항목이 기존 질문과 같은 칸으로 선다 — 질문 글 · 내 답 · 답 내기 · 포기 · 답 전에는 요소 · 정답 글이 없다", () => {
    renderReview(listWithNew(reviewItemAt("newQuestion", "ANSWER")));
    expect(screen.getByRole("region", { name: `복습 문제: ${NEW.topic}` }).textContent).toContain(NEW.text);
    expect(screen.getByRole("textbox", { name: "내 답" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "답 내기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "포기하고 정답 보기" })).toBeInTheDocument();
    for (const mark of hiddenReviewMarks("newQuestion")) expect(wholeText(), mark).not.toContain(mark);
  });

  it("답 → 확정 → 결과: answers 의 본문에 question: 'N1' · 확정은 시도 id 와 요소 · 결과에 정답 글(요소마다 한 줄)", async () => {
    const user = userEvent.setup();
    renderReview(listWithNew(reviewItemAt("newQuestion", "ANSWER")));
    await user.click(screen.getByRole("textbox", { name: "내 답" }));
    await user.paste(MY_ANSWER);
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(postsTo("/api/review/answers")).toHaveLength(1), WAIT);
    expect(postsTo("/api/review/answers")[0]).toMatchObject({
      question: "N1", topic: NEW.topic, question_hash: NEW.question_hash, variant: null, answer: MY_ANSWER,
    });
    const attemptId = String(postsTo("/api/review/answers")[0].attempt_id);
    await waitFor(() => expect(screen.getByRole("radiogroup", { name: NEW.elements[0] })).toBeInTheDocument(), WAIT);
    expect(screen.getAllByRole("radiogroup")).toHaveLength(NEW.elements.length);
    for (const element of NEW.elements) {
      await user.click(within(screen.getByRole("radiogroup", { name: element })).getByRole("radio", { name: "있음" }));
    }
    await user.click(screen.getByRole("button", { name: "확정하기" }));
    await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
    expect(postsTo("/api/review/confirmations")[0]).toEqual({ attempt_id: attemptId, elements: [true, true] });
    // N1 이 목록의 끝으로 옮겨져도 화면은 (주제 · 이름)으로 N1 의 결과를 보인다 — 같은 주제의 Q1 으로 넘어가지 않는다
    await waitFor(() => expect(screen.getByRole("heading", { name: /^결과 — 부분/ })).toBeInTheDocument(), WAIT);
    expect(wholeText()).toContain(NEW.text);
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.elements.text);
    const quotes = Array.from(document.querySelectorAll("blockquote")).map((element) => element.textContent);
    expect(quotes).toContain(NEW.answerText);
  });

  it("포기: give-ups 의 본문에 question: 'N1'", async () => {
    const user = userEvent.setup();
    renderReview(listWithNew(reviewItemAt("newQuestion", "ANSWER")));
    await user.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await user.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    expect(postsTo("/api/review/give-ups")[0]).toMatchObject({ question: "N1", topic: NEW.topic, question_hash: NEW.question_hash, variant: null });
    await waitFor(() => expect(screen.getByRole("heading", { name: /^결과 — 틀림/ })).toBeInTheDocument(), WAIT);
  });

  it("give_up_only 인 N1(판이 바뀐 대기 시도) — 포기 칸만 · give-ups 의 본문에 question: 'N1' 과 새 시도 id", async () => {
    const user = userEvent.setup();
    renderReview(reviewTodayData([giveUpOnlyItemAt("newQuestion", "CONFIRM", PENDING_ID), reviewItemAt("elements", "ANSWER")]));
    expect(wholeText()).toContain(NEW.text);
    expect(screen.queryByRole("textbox", { name: "내 답" })).toBeNull();
    expect(screen.queryAllByRole("radiogroup")).toHaveLength(0);
    for (const mark of hiddenReviewMarks("newQuestion")) expect(wholeText(), mark).not.toContain(mark);
    await user.click(screen.getByRole("button", { name: "포기하고 넘어가기" }));
    await user.click(screen.getByRole("button", { name: "확인: 포기하고 넘어가기" }));
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    const body = postsTo("/api/review/give-ups")[0];
    expect(body).toMatchObject({ question: "N1", topic: NEW.topic, question_hash: NEW.question_hash });
    expect(body.attempt_id).not.toBe(PENDING_ID);
  });
});

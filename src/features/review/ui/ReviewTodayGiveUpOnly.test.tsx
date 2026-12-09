// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { reviewTodayOf, type ReviewItem, type ReviewTodayData } from "@/features/review/lib/reviewToday";
import {
  REVIEW_TRUTHS, giveUpOnlyItemAt, reviewItemAt, reviewTodayData, submittedReviewToday, type ReviewKey,
} from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "./ReviewTodayView";

/*
 * 오늘의 복습 화면 — 명세(study-note) "조각 4 의 계약 — 고침 2" 의 front:
 * 2 — `give_up_only: true` 항목(풀 수 없게 된 대기 시도)은 그 문제에 포기 칸(확인 한 번 · 새 attempt_id)만 보인다.
 * 3 — 포기의 재전송이 200 · `already` 면 처음 결과를 그대로 보인다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));

const WAIT = { timeout: 5_000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING_ID = "66666666-7777-4888-8999-aaaaaaaaaaaa";

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];
const ok = (data: ReviewTodayData) => backendResponse(200, { success: true, data });
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);
const wholeText = () => document.body.textContent ?? "";
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
/** give_up_only 항목의 포기 단추 — 고침 4 의 4(다): "포기하고 넘어가기" 류(문구는 "넘어가기"를 담고 "정답 보기"는 없다) */
const skipButtons = () => screen.queryAllByRole("button").filter((button) => {
  const name = button.textContent ?? "";
  return name.includes("넘어가기") && !name.startsWith("확인");
});
const skipButton = () => {
  expect(skipButtons(), "give_up_only 의 '넘어가기' 단추가 하나여야 한다").toHaveLength(1);
  return skipButtons()[0];
};
const confirmSkipButton = () => {
  const found = screen.queryAllByRole("button").filter((button) => (button.textContent ?? "").startsWith("확인") && (button.textContent ?? "").includes("넘어가기"));
  expect(found, "확인 단추('확인: … 넘어가기')가 하나여야 한다").toHaveLength(1);
  return found[0];
};

/** 첫 항목이 give_up_only — 화면에는 서버처럼 파서를 거친 목록을 준다(파서가 꼴을 받아야 화면이 선다) */
function listWithGiveUpOnly(key: ReviewKey, state: "CONFIRM" | "GRADE"): ReviewTodayData {
  return reviewTodayOf(JSON.parse(JSON.stringify(reviewTodayData([giveUpOnlyItemAt(key, state, PENDING_ID), reviewItemAt("plain", "ANSWER")]))))
    ?? reviewTodayData([giveUpOnlyItemAt(key, state, PENDING_ID), reviewItemAt("plain", "ANSWER")]);
}
const doneAfterGiveUp = (key: ReviewKey): ReviewItem => reviewItemAt(key, "DONE", { attemptId: PENDING_ID, grade: "WRONG" });

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/review/today"] = () => ok(listWithGiveUpOnly("elements", "CONFIRM"));
  replies["/api/review/give-ups"] = () =>
    ok(submittedReviewToday(reviewTodayData([reviewItemAt("plain", "ANSWER"), doneAfterGiveUp("elements")])));
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    return reply ? reply(call) : backendRejection(404, "unexpected_path");
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("고침 2 의 2 — give_up_only 항목은 포기 칸만", () => {
  it.each([["elements", "CONFIRM"], ["self", "GRADE"]] as const)("%s %s + give_up_only — 질문과 '포기하고 넘어가기'만 · 답 칸 · 확정 칸 · 채점 단추가 없다", async (key, state) => {
    render(<ReviewTodayView initialData={listWithGiveUpOnly(key, state)} />);
    expect(wholeText()).toContain(REVIEW_TRUTHS[key].text);
    expect(skipButton()).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "내 답" })).toBeNull();
    expect(screen.queryAllByRole("radiogroup")).toEqual([]);
    expect(screen.queryByRole("button", { name: "확정하기" })).toBeNull();
    for (const word of ["맞음", "부분", "틀림"]) expect(screen.queryByRole("button", { name: word })).toBeNull();
    await settle();
    expect(postsTo("/api/review/suggestions"), "give_up_only 는 제안을 청하지 않는다").toEqual([]);
  });

  it("포기는 확인 한 번 · 새 attempt_id 의 give-ups 하나 = { attempt_id, topic, question, question_hash, variant } → 정답 글", async () => {
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={listWithGiveUpOnly("elements", "CONFIRM")} />);
    await user.click(skipButton());
    await settle();
    expect(postsTo("/api/review/give-ups")).toEqual([]);
    await user.click(confirmSkipButton());
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    const truth = REVIEW_TRUTHS.elements;
    expect(postsTo("/api/review/give-ups")[0]).toEqual({
      attempt_id: expect.stringMatching(UUID), topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0,
    });
    expect(postsTo("/api/review/give-ups")[0].attempt_id, "대기 시도의 id 가 아니라 새 id").not.toBe(PENDING_ID);
    expect(calls.filter((call) => call.method === "POST").map((call) => call.url.pathname)).toEqual(["/api/review/give-ups"]);
    await waitFor(() => expect(wholeText()).toContain(truth.answerText), WAIT);
  });
});

describe("고침 2 의 3 — 포기의 재전송이 200 · already 면 처음 결과를 보인다", () => {
  it("give-ups 의 응답이 already: true 여도 그 문제의 결과(틀림 · 정답 글)를 보인다", async () => {
    replies["/api/review/give-ups"] = () =>
      ok(submittedReviewToday(reviewTodayData([reviewItemAt("plain", "ANSWER"), doneAfterGiveUp("elements")]), true));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("plain", "ANSWER")])} />);
    await user.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await user.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
    expect(wholeText()).toContain("틀림");
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.plain.text);
  });
});

describe("고침 3 의 2 — give_up_only 포기 뒤의 알림 · 빈 목록", () => {
  /** give_up_only 항목을 포기한다(확인 한 번) */
  async function giveUpPending(user: ReturnType<typeof userEvent.setup>) {
    await user.click(skipButton());
    await user.click(confirmSkipButton());
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
  }
  const onlyGiveUpOnly = () => reviewTodayOf(JSON.parse(JSON.stringify(reviewTodayData([giveUpOnlyItemAt("elements", "CONFIRM", PENDING_ID)]))))
    ?? reviewTodayData([giveUpOnlyItemAt("elements", "CONFIRM", PENDING_ID)]);

  it("응답에서 그 항목이 빠지고 목록이 비면 '오늘 복습 끝' · '내용이 바뀐 … 위키' 알림 · 정답 글은 없다", async () => {
    replies["/api/review/give-ups"] = () => ok(submittedReviewToday(reviewTodayData([])));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={onlyGiveUpOnly()} />);
    await giveUpPending(user);
    await waitFor(() => expect(wholeText()).toContain("오늘 복습 끝"), WAIT);
    expect(wholeText()).toContain("내용이 바뀐");
    expect(wholeText()).toContain("위키");
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.elements.answerText.split(":")[0]);
    expect(wholeText()).not.toContain("정답을 보이고");
  });

  it("응답에서 그 항목만 빠지고 다른 문제가 남으면 — 일반 포기의 알림 대신 '내용이 바뀐 … 위키' 알림 · 정답 글은 없다", async () => {
    replies["/api/review/give-ups"] = () => ok(submittedReviewToday(reviewTodayData([reviewItemAt("plain", "ANSWER")])));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={listWithGiveUpOnly("elements", "CONFIRM")} />);
    await giveUpPending(user);
    await waitFor(() => expect(wholeText()).toContain("내용이 바뀐"), WAIT);
    expect(wholeText()).toContain("위키");
    expect(wholeText()).not.toContain("정답을 보이고");
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.elements.answerText.split(":")[0]);
  });
});

describe("고침 3 의 2 — 확정이 409 content_changed 뒤 확정 칸에서 포기했는데 응답에 그 항목이 없으면", () => {
  it("일반 포기의 문구가 아니라 '내용이 바뀐 … 위키' 알림 · 정답 글은 없다", async () => {
    const confirming = reviewTodayData([reviewItemAt("elements", "CONFIRM", { attemptId: PENDING_ID, suggestion: { elements: [{ present: true, quote: "예외가 난다" }, { present: false, quote: null }] } }), reviewItemAt("plain", "ANSWER")]);
    replies["/api/review/confirmations"] = () => backendRejection(409, "content_changed");
    replies["/api/review/today"] = () => ok(confirming);
    replies["/api/review/give-ups"] = () => ok(submittedReviewToday(reviewTodayData([reviewItemAt("plain", "ANSWER")])));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={confirming} />);
    await user.click(screen.getByRole("button", { name: "확정하기" }));
    await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
    await waitFor(() => expect(screen.getByRole("button", { name: "포기하고 정답 보기" })).toBeInTheDocument(), WAIT);
    await user.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await user.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    await waitFor(() => expect(wholeText()).toContain("내용이 바뀐"), WAIT);
    expect(wholeText()).toContain("위키");
    expect(wholeText()).not.toContain("정답을 보이고");
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.elements.answerText.split(":")[0]);
  });
});

describe("고침 4 의 4(다) — give_up_only 항목의 단추 · 안내문", () => {
  it.each([["elements", "CONFIRM"], ["self", "GRADE"]] as const)("%s %s — '정답 보기'가 없고 '넘어가기'를 담는다(확인 단추도)", async (key, state) => {
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={listWithGiveUpOnly(key, state)} />);
    expect(wholeText()).toContain("넘어가기");
    expect(wholeText()).not.toContain("정답 보기");
    await user.click(skipButton());
    expect(confirmSkipButton()).toBeInTheDocument();
    expect(wholeText()).not.toContain("정답 보기");
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { reviewTodayOf, type ReviewItem, type ReviewTodayData } from "@/features/review/lib/reviewToday";
import {
  REVIEW_TRUTHS, SUGGESTED_REVIEW, reviewItemAt, reviewTodayData, submittedReviewToday,
} from "@/features/review/lib/reviewFixtures.testing";
import { reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import TodayReview from "@/features/quiz/ui/TodayReview";
import ReviewTodayView from "./ReviewTodayView";

/*
 * 명세(study-note) "조각 4 의 계약 — 고침 4"(화면 확인)의 front:
 * 1 — DONE 결과 칸에 "다음 복습: <날짜> (<단계 이름>)" · 단계 이름 1일 · 3일 · 7일 · 21일 · 60일 · 180일 · MASTERED 는 날짜 없이 "익힘".
 * 2 — `my_answer`: 파서가 받고(글이 아니면 그 항목만 버린다) 확정 · 채점 · 결과 화면에 "내 답" 칸으로 응답의 값을 보인다(이 화면에서 낸 적이 없어도) · 없으면 칸이 없다.
 * 3 — 홈의 "복습 시작"은 주제 목록(ul/li) 밖의 링크 · 글자 · href 그대로.
 * 4 — (가) 알림 글이 없으면 알림 줄에 글 · 자리 표시가 없다 (나) 끝 화면에서 remaining > 0 또는 truncated 면 "모두 마쳤습니다"가 없고 "내일"(과 남은 수).
 * 표본(`review-today-contract.json`)의 `my_answer` 는 backend 테스트 워커가 더한다 — 표본에 기대는 단언은 여기 두지 않았다(표본 대조 필요).
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));

const WAIT = { timeout: 5_000 };
const MY_ANSWER_MARK = "내답표지: 예외가 나고 커널이 처리한다고 썼다";
const NEXT_DATE = "2027-03-15";
const NEXT_DATE_PATTERN = /2027-03-15|3월\s*15일|3\.\s*15/;

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];
const ok = (data: ReviewTodayData) => backendResponse(200, { success: true, data });
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);
const wholeText = () => document.body.textContent ?? "";
const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const withMyAnswer = (item: ReviewItem, myAnswer = MY_ANSWER_MARK): ReviewItem => ({ ...item, my_answer: myAnswer });
const confirmingFirst = (myAnswer?: string) => {
  const item = reviewItemAt("elements", "CONFIRM", { suggestion: SUGGESTED_REVIEW });
  return reviewTodayData([myAnswer === undefined ? item : withMyAnswer(item, myAnswer), reviewItemAt("plain", "ANSWER")]);
};
/** 확정한 뒤의 응답 — 그 항목이 DONE(끝으로 옮김) · 새 단계와 다음 복습일 */
function doneResponse(stage: string, nextReviewOn: string | null, myAnswer?: string): ReviewTodayData {
  const done: ReviewItem = { ...reviewItemAt("elements", "DONE", { grade: "CORRECT" }), stage, next_review_on: nextReviewOn };
  if (nextReviewOn === null) delete (done as Partial<ReviewItem>).next_review_on;
  return submittedReviewToday(reviewTodayData([reviewItemAt("plain", "ANSWER"), myAnswer === undefined ? done : withMyAnswer(done, myAnswer)]));
}

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/review/suggestions"] = () => ok(submittedReviewToday(confirmingFirst()));
  replies["/api/review/confirmations"] = () => ok(doneResponse("TWENTY_ONE_DAYS", NEXT_DATE));
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    return reply ? reply(call) : backendRejection(404, "unexpected_path");
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function confirmFirst(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "확정하기" }));
  await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
  await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
}

// ---- 1 ----

describe("고침 4 의 1 — 결과 칸의 다음 복습일 · 단계", () => {
  it.each([
    ["ONE_DAY", "1일"], ["THREE_DAYS", "3일"], ["SEVEN_DAYS", "7일"], ["TWENTY_ONE_DAYS", "21일"], ["SIXTY_DAYS", "60일"], ["ONE_HUNDRED_EIGHTY_DAYS", "180일"],
  ])("단계 %s 의 DONE 결과 칸에 '다음 복습: <날짜> (%s)'", async (stage, word) => {
    replies["/api/review/confirmations"] = () => ok(doneResponse(stage, NEXT_DATE));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={confirmingFirst()} />);
    await confirmFirst(user);
    const line = wholeText();
    expect(line).toContain("다음 복습");
    expect(line).toMatch(NEXT_DATE_PATTERN);
    expect(line).toMatch(new RegExp(`(^|[^0-9])${word}`));
  });

  it("MASTERED 의 DONE 결과 칸은 날짜 없이 '익힘'", async () => {
    replies["/api/review/confirmations"] = () => ok(doneResponse("MASTERED", null));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={confirmingFirst()} />);
    await confirmFirst(user);
    expect(wholeText()).toContain("익힘");
    expect(wholeText()).not.toMatch(/다음 복습:\s*\d/);
    expect(wholeText()).not.toMatch(NEXT_DATE_PATTERN);
  });
});

// ---- 2 ----

describe("고침 4 의 2 — 파서의 my_answer", () => {
  it.each(["CONFIRM", "GRADE", "DONE"] as const)("%s 항목의 my_answer(글)를 받아 남긴다", (state) => {
    const item = withMyAnswer(reviewItemAt(state === "GRADE" ? "self" : "elements", state));
    const parsed = reviewTodayOf(overTheWire(reviewTodayData([item])));
    expect(parsed?.items[0]?.my_answer).toBe(MY_ANSWER_MARK);
  });

  it("my_answer 가 글이 아니면 그 항목만 버린다", () => {
    const broken = { ...reviewItemAt("elements", "CONFIRM"), my_answer: 42 };
    const parsed = reviewTodayOf(overTheWire({ ...reviewTodayData([]), items: [broken, reviewItemAt("plain", "ANSWER")] }));
    expect(parsed).not.toBeNull();
    expect(parsed!.items.map((item) => [item.topic, item.question])).toEqual([[REVIEW_TRUTHS.plain.topic, "Q2"]]);
  });
});

describe("고침 4 의 2 — 화면의 '내 답' 칸은 응답의 my_answer", () => {
  it("새로 연 화면(이 화면에서 낸 적 없음)의 CONFIRM 항목 — '내 답' 칸에 my_answer", () => {
    render(<ReviewTodayView initialData={confirmingFirst(MY_ANSWER_MARK)} />);
    expect(screen.getByText("내 답")).toBeInTheDocument();
    expect(wholeText()).toContain(MY_ANSWER_MARK);
  });

  it("새로 연 화면의 GRADE 항목(self) — '내 답' 칸에 my_answer", () => {
    render(<ReviewTodayView initialData={reviewTodayData([withMyAnswer(reviewItemAt("self", "GRADE")), reviewItemAt("plain", "ANSWER")])} />);
    expect(screen.getByText("내 답")).toBeInTheDocument();
    expect(wholeText()).toContain(MY_ANSWER_MARK);
  });

  it("결과 화면(DONE) — '내 답' 칸에 응답의 my_answer", async () => {
    replies["/api/review/confirmations"] = () => ok(doneResponse("SEVEN_DAYS", NEXT_DATE, MY_ANSWER_MARK));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={confirmingFirst()} />);
    await confirmFirst(user);
    expect(screen.getByText("내 답")).toBeInTheDocument();
    expect(wholeText()).toContain(MY_ANSWER_MARK);
  });

  it("이 화면에서 낸 답이 아니라 응답의 my_answer 를 보인다", async () => {
    const typed = "화면에서쓴표지: 내가 칸에 친 글";
    replies["/api/review/answers"] = (call) => ok(submittedReviewToday(reviewTodayData([
      withMyAnswer(reviewItemAt("elements", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id), suggestion: SUGGESTED_REVIEW })),
      reviewItemAt("plain", "ANSWER"),
    ])));
    const user = userEvent.setup();
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("plain", "ANSWER")])} />);
    await user.click(screen.getByRole("textbox", { name: "내 답" }));
    await user.paste(typed);
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(wholeText()).toContain(MY_ANSWER_MARK), WAIT);
    expect(wholeText()).not.toContain("화면에서쓴표지");
  });

  it("my_answer 가 없으면 '내 답' 칸이 없다(CONFIRM · GRADE)", () => {
    render(<ReviewTodayView initialData={confirmingFirst()} />);
    expect(screen.queryByText("내 답")).toBeNull();
    cleanup();
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("self", "GRADE"), reviewItemAt("plain", "ANSWER")])} />);
    expect(screen.queryByText("내 답")).toBeNull();
  });
});

// ---- 4 ----

describe("고침 4 의 4(가) — 알림 글이 없으면 알림 줄은 비어 있다", () => {
  it("첫 화면(알림 없음)의 알림 줄에는 글 · 자리 표시 글자(공백 · nbsp 포함)가 없다", () => {
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER")])} />);
    for (const status of screen.queryAllByRole("status")) {
      expect(status.textContent, "빈 알림 줄의 글").toBe("");
      expect(status.children).toHaveLength(0);
    }
  });
});

describe("고침 4 의 4(나) — 끝 화면의 문구", () => {
  const allDone = () => [reviewItemAt("elements", "DONE"), reviewItemAt("self", "DONE")];

  it("remaining > 0 이면 '모두 마쳤습니다'가 없고 '내일'과 남은 수를 담는다", () => {
    render(<ReviewTodayView initialData={reviewTodayData(allDone(), { remaining: 7 })} />);
    expect(wholeText()).not.toContain("모두 마쳤습니다");
    expect(wholeText()).toContain("내일");
    expect(wholeText()).toMatch(/(^|[^0-9])7([^0-9]|$)/);
  });

  it("truncated 면 '모두 마쳤습니다'가 없고 '내일'을 담는다", () => {
    render(<ReviewTodayView initialData={reviewTodayData(allDone(), { truncated: true })} />);
    expect(wholeText()).not.toContain("모두 마쳤습니다");
    expect(wholeText()).toContain("내일");
  });

  it("(대조) 미룬 것이 없으면 '오늘 복습 끝'", () => {
    render(<ReviewTodayView initialData={reviewTodayData(allDone())} />);
    expect(wholeText()).toContain("오늘 복습 끝");
  });
});

// ---- 3 ----

describe("고침 4 의 3 — 홈의 '복습 시작'은 주제 목록 밖의 링크", () => {
  it("'복습 시작'(href /review)은 '오늘 복습할 것' 칸 안 · 주제 목록(ul/li) 밖에 있다", async () => {
    replies["/api/quiz/review"] = () => reviewResponse({ items: [reviewItem("cs/os/kernel-mode", 1), reviewItem("cs/network/tcp-handshake", 2)] });
    replies["/api/review/today"] = () => ok(reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER")]));
    render(<TodayReview />);
    const link = await screen.findByRole("link", { name: /복습 시작/ }, WAIT);
    expect(link).toHaveAttribute("href", "/review");
    expect(screen.getByRole("region", { name: "오늘 복습할 것" })).toContainElement(link);
    expect(link.closest("li"), "복습 시작이 목록의 한 줄(li) 안에 있다").toBeNull();
    expect(link.closest("ul, ol"), "복습 시작이 목록(ul) 안에 있다").toBeNull();
  });
});

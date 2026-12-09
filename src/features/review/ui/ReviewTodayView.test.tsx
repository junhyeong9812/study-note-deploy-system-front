// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { ReviewItem, ReviewTodayData } from "@/features/review/lib/reviewToday";
import {
  LEAK_FILLER_MARKS, REVIEW_TRUTHS, SUGGESTED_REVIEW, hiddenReviewMarks, leakingTruth, reviewItemAt, reviewTodayData, submittedReviewToday,
  type ReviewKey,
} from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "./ReviewTodayView";

/*
 * 오늘의 복습 화면 `/review`(S4). 정본: 명세(study-note) "조각 4 의 계약"의 front 와 "고침 1"(1 · 2 · 5 · 6 · 8).
 * - 문제 하나씩 · 진행 "오늘 M / N"(M = 오늘 끝낸 수(DONE) · N = 오늘 목록의 수) · 미룬 것이 있으면 상한 안내.
 * - 답 칸 · "답 내기" · "포기하고 정답 보기"(확인 한 번 · 요청 하나 — POST /api/review/give-ups).
 * - elements 모드: 답 → 확정 칸(3b 와 같은 칸 — 요소마다 있음 · 없음 · Claude 의 제안 · 근거 구절 · 직접 고르기) → 결과 · 정답 글 · 바꾼 질문의 답 → "다음 문제".
 * - self 모드: 답 → 정답 글 + 맞음 · 부분 · 틀림(POST /api/review/grades) → 다음.
 * - 다 끝나면 "오늘 복습 끝". 새로 고친 뒤(= 서버가 준 목록에 CONFIRM · GRADE 항목) 그 대기 항목을 이어 간다.
 * - 답 전에는 정답 · 요소 · 바꾼 질문의 답이 화면에 없다(backend 가 잘못 실어도).
 * - 409 variant_changed · question_changed · not_in_today · pending_attempt 면 목록(GET /api/review/today)을 다시 받아 그린다.
 * 화면은 받은 목록으로 서고, 낸 뒤에는 응답(= 오늘의 복습 꼴)으로 다시 그린다. backend 는 끝낸(DONE) 항목을 목록의 끝으로 옮긴다 —
 * 화면은 차례가 아니라 (주제 · 질문)으로 지금 문제를 따라가야 한다. 가짜는 브라우저가 부르는 front 의 `/api/review/…`.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));

const WAIT = { timeout: 5_000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MY_ANSWER = "예외가 나고 커널이 그 예외를 처리한다";
const [ELEMENT_A, ELEMENT_B] = REVIEW_TRUTHS.elements.elements;

type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];

const ok = (data: ReviewTodayData) => backendResponse(200, { success: true, data });
const submitted = (data: ReviewTodayData) => ok(submittedReviewToday(data));
const bodyOf = (call: BackendCall) => JSON.parse(call.body) as Record<string, unknown>;

/** 첫 목록 — elements(바꾼 질문 0) · self · plain 의 차례 */
const startList = () => reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")]);

/** 첫 문제(elements)를 그 상태로 — backend 처럼 DONE 이면 목록의 끝으로 옮긴다 */
function listWithFirst(first: ReviewItem): ReviewTodayData {
  const rest = [reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")];
  return reviewTodayData(first.state === "DONE" ? [...rest, first] : [first, ...rest]);
}

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/review/today"] = () => ok(startList());
  replies["/api/review/answers"] = (call) => submitted(listWithFirst(reviewItemAt("elements", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
  replies["/api/review/suggestions"] = (call) =>
    submitted(listWithFirst(reviewItemAt("elements", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id), suggestion: SUGGESTED_REVIEW })));
  replies["/api/review/confirmations"] = (call) =>
    submitted(listWithFirst(reviewItemAt("elements", "DONE", { attemptId: String(bodyOf(call).attempt_id), grade: "PARTIAL" })));
  replies["/api/review/give-ups"] = (call) =>
    submitted(listWithFirst(reviewItemAt("elements", "DONE", { attemptId: String(bodyOf(call).attempt_id), grade: "WRONG" })));
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    return reply ? reply(call) : backendRejection(404, "unexpected_path");
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ---- 도우미 ----

const renderReview = (data: ReviewTodayData | null) => render(<ReviewTodayView initialData={data} />);
const wholeText = () => document.body.textContent ?? "";
const answerBox = () => screen.getByRole("textbox", { name: "내 답" });
const answerButton = () => screen.getByRole("button", { name: "답 내기" });
const giveUpButton = () => screen.getByRole("button", { name: "포기하고 정답 보기" });
const confirmGiveUpButton = () => screen.getByRole("button", { name: "확인: 포기하고 정답 보기" });
const confirmButton = () => screen.getByRole("button", { name: "확정하기" });
const elementGroup = (element: string) => screen.getByRole("radiogroup", { name: element });
const elementChoice = (element: string, choice: "있음" | "없음") => within(elementGroup(element)).getByRole("radio", { name: choice });
const postsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map(bodyOf);
const getsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "GET");
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
function expectNoMarks(marks: string[]) {
  for (const mark of marks) expect(wholeText(), mark).not.toContain(mark);
}
async function typeAnswer(user: ReturnType<typeof userEvent.setup>, text = MY_ANSWER) {
  await user.click(answerBox());
  await user.paste(text);
}
/** "다음 문제"가 있으면 누른다(self 모드는 채점 뒤 곧바로 다음으로 가도 된다 — 계약 "→ 다음") */
async function goNext(user: ReturnType<typeof userEvent.setup>) {
  const next = screen.queryByRole("button", { name: "다음 문제" });
  if (next) await user.click(next);
}
/** "오늘 M / N" 의 두 수 */
function progressNumbers(): [number, number] {
  const match = wholeText().match(/오늘\s*(\d+)\s*\/\s*(\d+)/);
  expect(match, "진행 '오늘 M / N' 이 없다").not.toBeNull();
  return [Number(match![1]), Number(match![2])];
}
/** elements 문제에 답해 확정 칸이 설 때까지 */
async function answerFirst(user: ReturnType<typeof userEvent.setup>) {
  await typeAnswer(user);
  await user.click(answerButton());
  await waitFor(() => expect(postsTo("/api/review/answers")).toHaveLength(1), WAIT);
  await waitFor(() => expect(elementGroup(ELEMENT_A)).toBeInTheDocument(), WAIT);
}

// ---- 문제 하나씩 ----

describe("오늘의 복습 — 문제 하나씩", () => {
  it("첫 문제의 질문(바꾼 질문이면 그 글)과 '내 답' · '답 내기' · '포기하고 정답 보기'가 있고, 다음 문제의 질문은 아직 없다", () => {
    renderReview(startList());
    expect(wholeText()).toContain(REVIEW_TRUTHS.elements.text);
    expect(answerBox()).toHaveValue("");
    expect(answerButton()).toBeInTheDocument();
    expect(giveUpButton()).toBeInTheDocument();
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.self.text);
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.plain.text);
  });

  it("진행 '오늘 M / N' — 끝낸 것이 없으면 0 / 3 · 하나를 끝낸 목록이면 1 / 3", () => {
    renderReview(startList());
    expect(progressNumbers()).toEqual([0, 3]);
    cleanup();
    renderReview(listWithFirst(reviewItemAt("elements", "DONE")));
    expect(progressNumbers()).toEqual([1, 3]);
  });

  it("상한 밖으로 미룬 것이 있으면(remaining > 0) 하루 상한(20)과 미룬 수 · 내일을 알린다", () => {
    renderReview(reviewTodayData([reviewItemAt("elements", "ANSWER")], { remaining: 4 }));
    expect(wholeText()).toMatch(/20/);
    expect(wholeText()).toMatch(/4/);
    expect(wholeText()).toMatch(/내일/);
  });

  it("답 칸이 비면 '답 내기'가 잠긴다", () => {
    renderReview(startList());
    expect(answerButton()).toBeDisabled();
  });
});

describe("오늘의 복습 — 답 전에는 정답 · 요소 · 바꾼 질문의 답이 화면에 없다", () => {
  it("첫 화면에 어느 문제의 요소 · 정답 글 · 바꾼 질문의 답도 없다", () => {
    renderReview(startList());
    expect(wholeText(), "빈 화면에서 거저 통과하지 않게 — 질문이 먼저 있어야 한다").toContain(REVIEW_TRUTHS.elements.text);
    expectNoMarks([...hiddenReviewMarks("elements"), ...hiddenReviewMarks("self"), ...hiddenReviewMarks("plain")]);
  });

  it("backend 가 ANSWER 항목에 요소 · 정답 글 · 바꾼 질문의 답 · 제안을 잘못 실어도 화면은 상태로 걸러 그리지 않는다", () => {
    const leaky = reviewTodayData((["elements", "self", "plain"] as ReviewKey[]).map((key) => leakingTruth(reviewItemAt(key, "ANSWER"))));
    renderReview(leaky);
    expect(wholeText()).toContain(REVIEW_TRUTHS.elements.text);
    expectNoMarks([...hiddenReviewMarks("elements"), ...hiddenReviewMarks("self"), ...hiddenReviewMarks("plain"), ...LEAK_FILLER_MARKS]);
  });

  it("elements 모드는 확정 칸(CONFIRM)에서도 정답 글 · 바꾼 질문의 답을 보이지 않는다(잘못 실어도)", () => {
    renderReview(reviewTodayData([leakingTruth(reviewItemAt("elements", "CONFIRM", { suggestion: SUGGESTED_REVIEW })), reviewItemAt("self", "ANSWER")]));
    expect(elementGroup(ELEMENT_A)).toBeInTheDocument();
    expectNoMarks([REVIEW_TRUTHS.elements.answerText.split(":")[0], REVIEW_TRUTHS.elements.variantAnswer!.split(":")[0]]);
  });
});

// ---- elements 모드 ----

describe("오늘의 복습 — elements 모드(답 → 확정 → 결과)", () => {
  it("답을 내면 POST /api/review/answers = { attempt_id(UUID), topic, question, question_hash, variant, answer } · 확정 칸에 요소마다 '있음' · '없음'", async () => {
    const user = userEvent.setup();
    renderReview(startList());
    await answerFirst(user);
    const truth = REVIEW_TRUTHS.elements;
    expect(postsTo("/api/review/answers")[0]).toEqual({
      attempt_id: expect.stringMatching(UUID), topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0, answer: MY_ANSWER,
    });
    for (const element of truth.elements) {
      expect(elementChoice(element, "있음")).toBeInTheDocument();
      expect(elementChoice(element, "없음")).toBeInTheDocument();
    }
    expect(postsTo("/api/study/answers"), "복습은 제 경로를 쓴다(고침 1 의 1)").toEqual([]);
  });

  it("확정 칸이 서면 그 시도의 attempt_id 로 제안을 한 번 청한다(POST /api/review/suggestions = { attempt_id })", async () => {
    const user = userEvent.setup();
    renderReview(startList());
    await answerFirst(user);
    await waitFor(() => expect(postsTo("/api/review/suggestions")).toHaveLength(1), WAIT);
    await settle();
    expect(postsTo("/api/review/suggestions")).toEqual([{ attempt_id: postsTo("/api/review/answers")[0].attempt_id }]);
    expect(postsTo("/api/study/suggestions")).toEqual([]);
  });

  it("제안이 오면 칸을 채우고 근거 구절을 보인다", async () => {
    const user = userEvent.setup();
    renderReview(startList());
    await answerFirst(user);
    await waitFor(() => expect(elementChoice(ELEMENT_A, "있음")).toBeChecked(), WAIT);
    expect(elementChoice(ELEMENT_B, "없음")).toBeChecked();
    expect(elementGroup(ELEMENT_A).textContent).toContain("예외가 난다");
  });

  it("제안이 실패하면(503 · error.manual) 칸은 비고 직접 골라 확정할 수 있다 — 다 고르기 전에는 '확정하기'가 잠긴다", async () => {
    replies["/api/review/suggestions"] = () => backendResponse(503, { success: false, error: { code: "claude_busy", manual: true } });
    const user = userEvent.setup();
    renderReview(startList());
    await answerFirst(user);
    await waitFor(() => expect(postsTo("/api/review/suggestions")).toHaveLength(1), WAIT);
    await settle();
    expect(elementChoice(ELEMENT_A, "있음")).not.toBeChecked();
    expect(confirmButton()).toBeDisabled();
    await user.click(elementChoice(ELEMENT_A, "없음"));
    expect(confirmButton()).toBeDisabled();
    await user.click(elementChoice(ELEMENT_B, "있음"));
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
    expect(postsTo("/api/review/confirmations")[0]).toEqual({ attempt_id: postsTo("/api/review/answers")[0].attempt_id, elements: [false, true] });
  });

  it("확정하면 POST /api/review/confirmations = { attempt_id, elements } · 결과(부분) · 정답 글 · 바꾼 질문의 답 · '다음 문제'", async () => {
    const user = userEvent.setup();
    renderReview(startList());
    await answerFirst(user);
    await waitFor(() => expect(elementChoice(ELEMENT_A, "있음")).toBeChecked(), WAIT);
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
    expect(postsTo("/api/review/confirmations")[0]).toEqual({ attempt_id: postsTo("/api/review/answers")[0].attempt_id, elements: [true, false] });
    expect(postsTo("/api/study/confirmations")).toEqual([]);
    // backend 는 끝낸 항목을 목록의 끝으로 옮긴다 — 화면은 방금 끝낸 문제의 결과를 그대로 보인다
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
    expect(wholeText()).toContain(REVIEW_TRUTHS.elements.variantAnswer!);
    expect(wholeText()).toContain("부분");
    expect(screen.getByRole("button", { name: "다음 문제" })).toBeInTheDocument();
    expect(wholeText()).not.toContain(REVIEW_TRUTHS.self.text);
  });

  it("'다음 문제'를 누르면 다음 문제(self)의 질문과 빈 답 칸 — 끝낸 문제의 정답 글은 사라진다", async () => {
    const user = userEvent.setup();
    renderReview(listWithFirst(reviewItemAt("elements", "DONE", { grade: "PARTIAL" })));
    // 새로 고친 뒤처럼 끝낸 것만 남은 첫 화면이면 곧바로 다음 문제다 — 결과를 거쳐 가는 흐름은 바로 위 테스트에서 본다
    if (screen.queryByRole("button", { name: "다음 문제" })) await user.click(screen.getByRole("button", { name: "다음 문제" }));
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.self.text), WAIT);
    expect(answerBox()).toHaveValue("");
    expectNoMarks([REVIEW_TRUTHS.elements.answerText.split(":")[0], ...hiddenReviewMarks("self")]);
  });
});

// ---- self 모드 ----

describe("오늘의 복습 — self 모드(답 → 정답 글 + 맞음 · 부분 · 틀림)", () => {
  const selfFirst = (item: ReviewItem) => reviewTodayData(item.state === "DONE"
    ? [reviewItemAt("plain", "ANSWER"), item] : [item, reviewItemAt("plain", "ANSWER")]);

  it("답을 내면 POST /api/review/answers(variant: null) · 정답 글과 맞음 · 부분 · 틀림 단추 · 요소 확정 칸은 없다", async () => {
    replies["/api/review/answers"] = (call) => submitted(selfFirst(reviewItemAt("self", "GRADE", { attemptId: String(bodyOf(call).attempt_id) })));
    const user = userEvent.setup();
    renderReview(selfFirst(reviewItemAt("self", "ANSWER")));
    await typeAnswer(user, "SYN 과 ACK 를 함께 보낸다");
    await user.click(answerButton());
    await waitFor(() => expect(postsTo("/api/review/answers")).toHaveLength(1), WAIT);
    const truth = REVIEW_TRUTHS.self;
    expect(postsTo("/api/review/answers")[0]).toEqual({
      attempt_id: expect.stringMatching(UUID), topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: null,
      answer: "SYN 과 ACK 를 함께 보낸다",
    });
    await waitFor(() => expect(wholeText()).toContain(truth.answerText), WAIT);
    for (const word of ["맞음", "부분", "틀림"]) expect(screen.getByRole("button", { name: word })).toBeInTheDocument();
    expect(screen.queryAllByRole("radiogroup")).toEqual([]);
    await settle();
    expect(postsTo("/api/review/suggestions"), "self 모드는 Claude 를 부르지 않는다").toEqual([]);
  });

  it.each([["맞음", "CORRECT"], ["부분", "PARTIAL"], ["틀림", "WRONG"]] as const)(
    "'%s'를 누르면 POST /api/review/grades = { attempt_id, grade: %s } · 다음 문제로 간다",
    async (word, grade) => {
      replies["/api/review/grades"] = (call) => submitted(selfFirst(reviewItemAt("self", "DONE", { attemptId: String(bodyOf(call).attempt_id), grade })));
      const user = userEvent.setup();
      renderReview(selfFirst(reviewItemAt("self", "GRADE", { attemptId: "33333333-4444-4555-8666-777777777777" })));
      await user.click(screen.getByRole("button", { name: word }));
      await waitFor(() => expect(postsTo("/api/review/grades")).toHaveLength(1), WAIT);
      expect(postsTo("/api/review/grades")[0]).toEqual({ attempt_id: "33333333-4444-4555-8666-777777777777", grade });
      expect(postsTo("/api/quiz/grades")).toEqual([]);
      await settle();
      await goNext(user);
      await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.plain.text), WAIT);
    },
  );
});

// ---- 끝 ----

describe("오늘의 복습 — 다 끝나면 '오늘 복습 끝'", () => {
  it("마지막 문제를 끝내고 다음으로 가면 '오늘 복습 끝'", async () => {
    const only = (item: ReviewItem) => reviewTodayData([item]);
    replies["/api/review/answers"] = (call) => submitted(only(reviewItemAt("elements", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id) })));
    replies["/api/review/suggestions"] = (call) =>
      submitted(only(reviewItemAt("elements", "CONFIRM", { attemptId: String(bodyOf(call).attempt_id), suggestion: SUGGESTED_REVIEW })));
    replies["/api/review/confirmations"] = (call) => submitted(only(reviewItemAt("elements", "DONE", { attemptId: String(bodyOf(call).attempt_id) })));
    const user = userEvent.setup();
    renderReview(only(reviewItemAt("elements", "ANSWER")));
    expect(wholeText()).not.toContain("오늘 복습 끝");
    await answerFirst(user);
    await waitFor(() => expect(elementChoice(ELEMENT_A, "있음")).toBeChecked(), WAIT);
    await user.click(confirmButton());
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
    await goNext(user);
    await waitFor(() => expect(wholeText()).toContain("오늘 복습 끝"), WAIT);
  });

  it("목록이 모두 DONE 이면 처음부터 '오늘 복습 끝' — 답 칸이 없다", () => {
    renderReview(reviewTodayData([reviewItemAt("elements", "DONE"), reviewItemAt("self", "DONE")]));
    expect(wholeText()).toContain("오늘 복습 끝");
    expect(screen.queryByRole("textbox", { name: "내 답" })).toBeNull();
  });
});

// ---- 새로 고친 뒤 ----

describe("오늘의 복습 — 새로 고친 뒤 대기(CONFIRM · GRADE) 항목을 이어 간다", () => {
  it("첫 항목이 CONFIRM 이면 답 칸 없이 확정 칸이 서고, 저장된 제안이 없으면 그 attempt_id 로 제안을 청한다", async () => {
    renderReview(listWithFirst(reviewItemAt("elements", "CONFIRM", { attemptId: "44444444-5555-4666-8777-888888888888" })));
    expect(elementGroup(ELEMENT_A)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "내 답" })).toBeNull();
    await waitFor(() => expect(postsTo("/api/review/suggestions")).toEqual([{ attempt_id: "44444444-5555-4666-8777-888888888888" }]), WAIT);
  });

  it("저장된 제안이 있는 CONFIRM 이면 제안을 다시 청하지 않고 칸을 채운다", async () => {
    renderReview(listWithFirst(reviewItemAt("elements", "CONFIRM", { suggestion: SUGGESTED_REVIEW })));
    expect(elementChoice(ELEMENT_A, "있음")).toBeChecked();
    await settle();
    expect(postsTo("/api/review/suggestions")).toEqual([]);
  });

  it("첫 항목이 GRADE(self)면 답 칸 없이 정답 글과 맞음 · 부분 · 틀림", () => {
    renderReview(reviewTodayData([reviewItemAt("self", "GRADE"), reviewItemAt("plain", "ANSWER")]));
    expect(wholeText()).toContain(REVIEW_TRUTHS.self.answerText);
    for (const word of ["맞음", "부분", "틀림"]) expect(screen.getByRole("button", { name: word })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "내 답" })).toBeNull();
  });
});

// ---- 포기 ----

describe("오늘의 복습 — 포기(확인 한 번 · 요청 하나)", () => {
  it("'포기하고 정답 보기'는 먼저 확인을 묻고(요청 없음) · 확인하면 POST /api/review/give-ups 하나 = { attempt_id(UUID), topic, question, question_hash, variant }", async () => {
    const user = userEvent.setup();
    renderReview(startList());
    await user.click(giveUpButton());
    await settle();
    expect(calls.filter((call) => call.method === "POST")).toEqual([]);
    await user.click(confirmGiveUpButton());
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    const truth = REVIEW_TRUTHS.elements;
    expect(postsTo("/api/review/give-ups")[0]).toEqual({
      attempt_id: expect.stringMatching(UUID), topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0,
    });
    await settle();
    expect(calls.filter((call) => call.method === "POST").map((call) => call.url.pathname), "포기는 한 요청").toEqual(["/api/review/give-ups"]);
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
    expect(wholeText()).toContain("틀림");
  });

  it("확정이 409 content_changed 면 그 확정 칸에 포기의 길 — 포기는 새 attempt_id 로 give-ups 하나(서버가 대기 시도에 틀림을 채점)", async () => {
    const attemptId = "55555555-6666-4777-8888-999999999999";
    const confirming = listWithFirst(reviewItemAt("elements", "CONFIRM", { attemptId, suggestion: SUGGESTED_REVIEW }));
    replies["/api/review/confirmations"] = () => backendRejection(409, "content_changed");
    replies["/api/review/today"] = () => ok(confirming);
    const user = userEvent.setup();
    renderReview(confirming);
    await user.click(confirmButton());
    await waitFor(() => expect(postsTo("/api/review/confirmations")).toHaveLength(1), WAIT);
    await waitFor(() => expect(screen.getByRole("button", { name: "포기하고 정답 보기" })).toBeInTheDocument(), WAIT);
    await user.click(giveUpButton());
    await user.click(confirmGiveUpButton());
    await waitFor(() => expect(postsTo("/api/review/give-ups")).toHaveLength(1), WAIT);
    const truth = REVIEW_TRUTHS.elements;
    expect(postsTo("/api/review/give-ups")[0]).toEqual({
      attempt_id: expect.stringMatching(UUID), topic: truth.topic, question: truth.question, question_hash: truth.question_hash, variant: 0,
    });
    expect(postsTo("/api/review/give-ups")[0].attempt_id, "대기 시도의 id 가 아니라 새 id").not.toBe(attemptId);
    await waitFor(() => expect(wholeText()).toContain(REVIEW_TRUTHS.elements.answerText), WAIT);
  });
});

// ---- 409 → 목록을 다시 받는다 ----

describe("오늘의 복습 — 409 면 목록을 다시 받는다", () => {
  const REFRESHED_TEXT = "새목록표지: 다시 받은 목록의 첫 질문";
  it.each(["variant_changed", "question_changed", "not_in_today", "pending_attempt"])(
    "답이 409 %s 면 GET /api/review/today 로 목록을 다시 받아 그 첫 문제를 그린다",
    async (code) => {
      replies["/api/review/answers"] = () => backendRejection(409, code);
      replies["/api/review/today"] = () => ok(reviewTodayData([{ ...reviewItemAt("plain", "ANSWER"), text: REFRESHED_TEXT }]));
      const user = userEvent.setup();
      renderReview(startList());
      expect(getsTo("/api/review/today")).toHaveLength(0);
      await typeAnswer(user);
      await user.click(answerButton());
      await waitFor(() => expect(postsTo("/api/review/answers")).toHaveLength(1), WAIT);
      await waitFor(() => expect(getsTo("/api/review/today")).toHaveLength(1), WAIT);
      await waitFor(() => expect(wholeText()).toContain(REFRESHED_TEXT), WAIT);
      expect(wholeText()).not.toContain(REVIEW_TRUTHS.elements.text);
    },
  );
});

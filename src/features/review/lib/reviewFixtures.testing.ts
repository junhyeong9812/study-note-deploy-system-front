/** 테스트 전용 — 오늘의 복습(S4)의 가짜 backend 가 주는 `GET /api/review/today` 의 `data`(POST 응답도 같은 꼴 + `already`).
 *  꼴의 정본: 명세(study-note) "조각 4 의 계약"과 "고침 1"(2 · 4 · 5 · 13). 칸 이름이 계약에 없는 곳(progress · truncated)은 지금 `GET /api/quiz/review` 의 꼴을 따랐다.
 *  문제마다 질문 · 요소 · 정답 글 · 바꾼 질문의 답에 그것에만 있는 표지 글자가 있다 — 답 전의 화면 · HTML 에 없어야 하는 글자를 그 글자로 본다.
 *  문제 셋: elements(단계 주제 · 바꾼 질문 0 을 보인다) · self(스스로 채점 · 바꾼 질문 없음) · plain(단계 주제 · 원래 질문). */
import type { StudyGrade, StudySuggestion } from "@/features/study/lib/studyTopic";
import type { ReviewItem, ReviewItemState, ReviewTodayData } from "@/features/review/lib/reviewToday";

export const REVIEW_ATTEMPT_ID = "22222222-3333-4444-8555-666666666666";

export interface ReviewTruth {
  topic: string; question: string; question_hash: string; text: string; variant: number | null; mode: "elements" | "self";
  elements: string[]; answerText: string; variantAnswer: string | null;
}

/** newQuestion = 새 질문 `N1`(조각 5 — elements 모드 · 바꾼 질문 없음 · 정답 글은 요소의 `- <요소>` 목록) — elements 와 같은 주제 */
export type ReviewKey = "elements" | "self" | "plain" | "newQuestion";

const NEW_QUESTION_ELEMENTS = ["새복습요소표지가: 커널 모드에서만 실행된다.", "새복습요소표지나: 사용자 모드에서 쓰면 예외가 난다."];

export const REVIEW_TRUTHS: Record<ReviewKey, ReviewTruth> = {
  elements: {
    topic: "cs/os/kernel-mode", question: "Q1", question_hash: "a".repeat(64),
    text: "복습질문표지1: 바꿔 물으면 — 사용자 프로그램이 디스크를 직접 읽으려 하면?", variant: 0, mode: "elements",
    elements: ["복습요소표지1가: CPU 가 예외를 낸다.", "복습요소표지1나: 커널이 그 예외를 처리한다."],
    answerText: "복습정답표지1: 특권 명령은 사용자 모드에서 예외가 되고 커널이 처리한다.",
    variantAnswer: "바꾼답표지1: 디스크 접근도 특권 명령이라 예외가 나고 커널이 대신 읽는다.",
  },
  self: {
    topic: "cs/network/tcp-handshake", question: "Q2", question_hash: "b".repeat(64),
    text: "복습질문표지2: 세 방향 악수에서 두 번째 조각은 무엇을 싣는가?", variant: null, mode: "self",
    elements: [],
    answerText: "복습정답표지2: SYN 과 ACK 를 함께 싣는다.",
    variantAnswer: null,
  },
  plain: {
    topic: "cs/os/kernel-mode", question: "Q2", question_hash: "c".repeat(64),
    text: "복습질문표지3: 프로그램이 커널의 일을 부탁하는 정해진 길은?", variant: null, mode: "elements",
    elements: ["복습요소표지3가: 정해진 명령으로 커널에 들어간다.", "복습요소표지3나: 번호로 할 일을 고른다."],
    answerText: "복습정답표지3: 시스템 호출 명령으로 커널에 들어가 번호로 처리기를 고른다.",
    variantAnswer: null,
  },
  newQuestion: {
    topic: "cs/os/kernel-mode", question: "N1", question_hash: "d".repeat(64),
    text: "N1. (개념) 새복습질문표지: 특권 명령이란 무엇인가?", variant: null, mode: "elements",
    elements: NEW_QUESTION_ELEMENTS,
    answerText: NEW_QUESTION_ELEMENTS.map((element) => `- ${element}`).join("\n"),
    variantAnswer: null,
  },
};

/** 표지 글자(`:` 앞) — 화면 · HTML 에서 찾는 짧은 글자 */
const markOf = (text: string) => text.split(":")[0];

interface ItemOptions { attemptId?: string; suggestion?: StudySuggestion; grade?: StudyGrade }

/** 그 상태의 항목 — 계약(고침 1 의 2)의 상태마다의 칸만 */
export function reviewItemAt(key: ReviewKey, state: ReviewItemState, options: ItemOptions = {}): ReviewItem {
  const truth = REVIEW_TRUTHS[key];
  const item: ReviewItem = {
    topic: truth.topic, question: truth.question, question_hash: truth.question_hash, text: truth.text, variant: truth.variant,
    mode: truth.mode, stage: "SEVEN_DAYS", next_review_on: "2026-12-09", state,
  };
  if (state === "ANSWER") return item;
  const attempt = { attempt_id: options.attemptId ?? REVIEW_ATTEMPT_ID };
  if (state === "CONFIRM") return { ...item, ...attempt, elements: truth.elements, ...(options.suggestion ? { suggestion: options.suggestion } : {}) };
  if (state === "GRADE") return { ...item, ...attempt, answer_text: truth.answerText };
  return {
    ...item, ...attempt, answer_text: truth.answerText, grade: options.grade ?? "CORRECT",
    ...(truth.mode === "elements" ? { elements: truth.elements } : {}),
    ...(truth.variantAnswer !== null ? { variant_answer: truth.variantAnswer } : {}),
  };
}

/** 오늘의 복습 — 항목은 준 차례 그대로(backend 는 끝낸 DONE 을 목록의 끝에 둔다 — 고침 1 의 2) */
export function reviewTodayData(items: ReviewItem[], overrides: Partial<ReviewTodayData> = {}): ReviewTodayData {
  const done = items.filter((item) => item.state === "DONE").length;
  // backend 의 꼴(TESTING-study-review.md): done_today = 오늘 DONE 항목 수 · 빠진 수 셋은 지금 `review` 와 같은 칸
  return {
    progress: "loaded", items, done_today: done, cap: 20, remaining: 0, truncated: false,
    missing_topics: 0, unsplittable_topics: 0, missing_questions: 0, ...overrides,
  } as ReviewTodayData;
}

/** POST 의 응답 `data` — 오늘의 복습 + `already` */
export function submittedReviewToday(data: ReviewTodayData, already = false): ReviewTodayData {
  return { ...data, already };
}

/** backend 가 잘못 실은 항목 — 상태와 상관없이 요소 · 정답 글 · 바꾼 질문의 답 · 제안을 모두 싣는다(받는 쪽이 상태로 거르는지 보려고) */
export function leakingTruth(item: ReviewItem): ReviewItem {
  const truth = Object.values(REVIEW_TRUTHS).find((candidate) => candidate.topic === item.topic && candidate.question === item.question)!;
  return {
    ...item, elements: truth.elements.length > 0 ? truth.elements : ["새요소표지: 없어야 할 요소"], answer_text: truth.answerText,
    variant_answer: truth.variantAnswer ?? "새바꾼답표지: 없어야 할 바꾼 답", suggestion: { elements: [{ present: true, quote: "새근거표지" }, { present: false, quote: null }] },
  };
}

/** 답 전(ANSWER)의 그 문제에서 화면 · HTML 에 없어야 하는 표지 — 요소 · 정답 글 · 바꾼 질문의 답 */
export function hiddenReviewMarks(key: ReviewKey): string[] {
  const truth = REVIEW_TRUTHS[key];
  return [...truth.elements.map(markOf), markOf(truth.answerText), ...(truth.variantAnswer ? [markOf(truth.variantAnswer)] : [])];
}
/** `leakingTruth` 가 truth 에 없는 칸을 채울 때 쓴 표지 */
export const LEAK_FILLER_MARKS = ["새요소표지", "새바꾼답표지", "새근거표지"];

export const SUGGESTED_REVIEW: StudySuggestion = {
  elements: [{ present: true, quote: "예외가 난다" }, { present: false, quote: null }],
};

/** 고침 2 의 2 — 풀 수 없게 된 대기 시도: CONFIRM(또는 GRADE) + `give_up_only: true` · 요소 · 정답 글 · 제안 없음 */
export function giveUpOnlyItemAt(key: ReviewKey, state: "CONFIRM" | "GRADE", attemptId = REVIEW_ATTEMPT_ID): ReviewItem {
  const { elements: _elements, answer_text: _answerText, suggestion: _suggestion, ...rest } = reviewItemAt(key, state, { attemptId });
  return { ...rest, give_up_only: true };
}

/** 고침 2 의 7 — 익힘(MASTERED)의 DONE: `next_review_on` 칸이 없다(backend 는 없는 칸을 싣지 않는다) */
export function masteredDoneItemAt(key: ReviewKey): Omit<ReviewItem, "next_review_on"> {
  const { next_review_on: _next, ...rest } = reviewItemAt(key, "DONE", { grade: "CORRECT" });
  return { ...rest, stage: "MASTERED" };
}

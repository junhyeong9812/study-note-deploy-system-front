/** 오늘의 복습(S4) — backend `GET /api/review/today` 의 `data` 와 `POST /api/review/*` 의 응답(같은 꼴 + `already`)의 꼴.
 *  정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md` 의 "조각 4 의 계약"과 "고침 1"(2 · 5 · 13).
 *  서버(쪽 `/review`)와 브라우저(화면 — 낸 뒤의 응답)가 함께 쓴다 — 서버 쪽 모듈을 끌어오지 않는다. */
import { filteredSuggestion, type StudyGrade, type StudySuggestion } from "@/features/study/lib/studyTopic";

/** elements = 단계 주제(요소 대조 — 확정이 채점) · self = 스스로 채점(콘텐츠 · 요소가 없는 주제 — 바꾼 질문 없음) */
export type ReviewMode = "elements" | "self";
/** ANSWER = 아직 답하지 않음 · CONFIRM = 요소 확정 대기(elements) · GRADE = 스스로 채점 대기(self) · DONE = 오늘 끝냄 */
export type ReviewItemState = "ANSWER" | "CONFIRM" | "GRADE" | "DONE";

/** 단계의 이름(고침 4 의 1) — 응답의 `stage`. 차례와 날 수는 backend `ReviewSchedule` 의 단계(맞힐 때마다 다음 것 · 아니면 처음) */
export const STAGE_WORDS: Record<string, string> = {
  ONE_DAY: "1일", THREE_DAYS: "3일", SEVEN_DAYS: "7일", TWENTY_ONE_DAYS: "21일", SIXTY_DAYS: "60일", ONE_HUNDRED_EIGHTY_DAYS: "180일",
};

/** 오늘의 복습 항목 하나 — 상태마다 칸이 더해진다(고침 1 의 2):
 *  attempt_id(CONFIRM · GRADE · DONE) · elements(CONFIRM 이후) · suggestion(CONFIRM) · answer_text(GRADE 이후 — elements 모드는 DONE 에서만) ·
 *  variant_answer(DONE 에서만) · grade(DONE) */
export interface ReviewItem {
  topic: string;
  question: string;        // "Q<n>"
  question_hash: string;
  text: string;            // 보일 질문 — 바꾼 질문 또는 원래 질문
  variant: number | null;
  mode: ReviewMode;
  stage: string | null;
  next_review_on?: string | null;   // 익힘(MASTERED)의 DONE 은 없다(고침 2 의 7)
  state: ReviewItemState;
  attempt_id?: string;
  elements?: string[];
  suggestion?: StudySuggestion;
  answer_text?: string;
  variant_answer?: string;
  grade?: StudyGrade;
  /** 고침 2 의 2 — 풀 수 없게 된 대기 시도(CONFIRM · GRADE · 요소 · 정답 글 없음): 화면은 포기 칸만 보인다(껍데기: 타입만 — 테스트 워커) */
  give_up_only?: true;
  /** 고침 4 의 2 — 그 시도에 방문자가 쓴 글(CONFIRM · GRADE · DONE — 포기 · give_up_only · ANSWER 에는 없다) */
  my_answer?: string;
}

export interface ReviewTodayData {
  progress: "none" | "loaded" | "unavailable";
  items: ReviewItem[];
  done_today: number;
  cap: number;
  remaining: number;
  truncated: boolean;
  already?: boolean;
}

const MODES: readonly unknown[] = ["elements", "self"];
const STATES: readonly unknown[] = ["ANSWER", "CONFIRM", "GRADE", "DONE"];
const GRADES: readonly unknown[] = ["CORRECT", "PARTIAL", "WRONG"];
const PROGRESSES: readonly unknown[] = ["none", "loaded", "unavailable"];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isFilledText = (value: unknown): value is string => isText(value) && value !== "";
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** 항목 하나를 상태로 거른다 — 그 상태가 가질 칸만 골라 새로 만든다(backend 가 답 전 항목에 요소 · 정답 글 · 바꾼 질문의 답을 잘못 실어도 싣지 않는다).
 *  그 상태에 있어야 할 칸(CONFIRM = 시도 id · 요소 · GRADE = 시도 id · 정답 글)의 꼴이 틀리면 null */
function filteredItem(value: unknown): ReviewItem | null {
  if (!isObject(value) || !isFilledText(value.topic) || !isFilledText(value.question) || !isFilledText(value.question_hash) || !isText(value.text)) return null;
  if (!MODES.includes(value.mode) || !STATES.includes(value.state)) return null;
  if (!(value.variant === null || isCount(value.variant)) || !isTextOrNull(value.stage)) return null;
  if (value.next_review_on !== undefined && !isTextOrNull(value.next_review_on)) return null;
  const state = value.state as ReviewItemState;
  const item: ReviewItem = {
    topic: value.topic, question: value.question, question_hash: value.question_hash, text: value.text, variant: value.variant as number | null,
    mode: value.mode as ReviewMode, stage: value.stage, ...(value.next_review_on !== undefined ? { next_review_on: value.next_review_on } : {}), state,
  };
  if (state === "ANSWER") return item;
  // 내 답(고침 4 의 2) — 있으면 글이어야 한다(아니면 그 항목만 버린다) · give_up_only 에는 싣지 않는다
  if (value.my_answer !== undefined && !isText(value.my_answer)) return null;
  const mine = isText(value.my_answer) ? { my_answer: value.my_answer } : {};
  const attempt = isFilledText(value.attempt_id) ? { attempt_id: value.attempt_id } : null;
  // 풀 수 없게 된 대기 시도(고침 2 의 2) — 질문과 포기 칸만: 요소 · 정답 글 · 제안은 받았어도 싣지 않는다
  if ((state === "CONFIRM" || state === "GRADE") && value.give_up_only === true) return { ...item, ...(attempt ?? {}), give_up_only: true };
  if (state === "CONFIRM") {
    // 확정 칸은 시도 id · 요소가 있어야 설 수 있다 — 정답 글 · 바꾼 질문의 답 · 채점은 아직 없다
    if (attempt === null || !isTextList(value.elements)) return null;
    const elements = value.elements;
    return {
      ...item, ...attempt, elements, ...mine,
      ...(value.suggestion === undefined || value.suggestion === null ? {} : { suggestion: filteredSuggestion(value.suggestion, elements.length) }),
    };
  }
  if (state === "GRADE") {
    // 스스로 채점 대기 — 정답 글만(바꾼 질문의 답 · 채점은 아직 없다)
    if (attempt === null || !isText(value.answer_text)) return null;
    return { ...item, ...attempt, answer_text: value.answer_text, ...mine };
  }
  // DONE — 결과의 칸은 없어도 된다(받은 것만)
  return {
    ...item, ...(attempt ?? {}), ...mine,
    ...(isTextList(value.elements) ? { elements: value.elements } : {}),
    ...(isText(value.answer_text) ? { answer_text: value.answer_text } : {}),
    ...(isText(value.variant_answer) ? { variant_answer: value.variant_answer } : {}),
    ...(GRADES.includes(value.grade) ? { grade: value.grade as StudyGrade } : {}),
  };
}

/** 답의 `data` → 화면이 그릴 오늘의 복습(상태가 가질 칸만 · 차례는 받은 그대로). 목록의 꼴이 틀리면 null ·
 *  항목 하나의 꼴이 틀리면(모르는 상태 · 그 상태에 있어야 할 칸이 없음) 그 항목만 버린다(고침 2 의 2) */
export function reviewTodayOf(data: unknown): ReviewTodayData | null {
  if (!isObject(data) || !Array.isArray(data.items)) return null;
  if (!isCount(data.done_today) || !isCount(data.cap) || !isCount(data.remaining)) return null;
  const items: ReviewItem[] = [];
  for (const value of data.items) {
    const item = filteredItem(value);
    if (item !== null) items.push(item);
  }
  return {
    progress: PROGRESSES.includes(data.progress) ? data.progress as ReviewTodayData["progress"] : "loaded",
    items, done_today: data.done_today, cap: data.cap, remaining: data.remaining, truncated: data.truncated === true,
    ...(typeof data.already === "boolean" ? { already: data.already } : {}),
  };
}

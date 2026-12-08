/** 오늘의 복습(S4) — backend `GET /api/review/today` 의 `data` 와 `POST /api/review/*` 의 응답(같은 꼴 + `already`)의 꼴.
 *  정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md` 의 "조각 4 의 계약"과 "고침 1"(2 · 5 · 13).
 *  껍데기(테스트 워커 — 컴파일용): 타입과 빈 파서만. 구현 워커가 채운다. */
import type { StudyGrade, StudySuggestion } from "@/features/study/lib/studyTopic";

/** elements = 단계 주제(요소 대조 — 확정이 채점) · self = 스스로 채점(콘텐츠 · 요소가 없는 주제 — 바꾼 질문 없음) */
export type ReviewMode = "elements" | "self";
/** ANSWER = 아직 답하지 않음 · CONFIRM = 요소 확정 대기(elements) · GRADE = 스스로 채점 대기(self) · DONE = 오늘 끝냄 */
export type ReviewItemState = "ANSWER" | "CONFIRM" | "GRADE" | "DONE";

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
  next_review_on: string | null;
  state: ReviewItemState;
  attempt_id?: string;
  elements?: string[];
  suggestion?: StudySuggestion;
  answer_text?: string;
  variant_answer?: string;
  grade?: StudyGrade;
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

/** 답의 `data` → 화면이 그릴 오늘의 복습(상태가 가질 칸만) · 꼴이 틀리면 null. 껍데기 — 아직 늘 null */
export function reviewTodayOf(_data: unknown): ReviewTodayData | null {
  return null;
}

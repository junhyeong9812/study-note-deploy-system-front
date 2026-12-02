/** 제출의 상태 전이 — 퀴즈(`quizFlow`)의 꼴: `submissionTransition(상태, 사건) → { 상태, 할 일[] }`.
 *  모름(판정이 나지 않음)과 실패와 통과를 가른다(명세 ⑭ §2 · §24 "제출"). 뼈대(P4-1) — 계약: `TESTING-practice.md` "제출". */
import type { PracticeApi, PracticeApiResponse, SubmissionBody, SubmissionResultData } from "./practiceContract";

/** 판정이 나지 않은 까닭 — 저마다 다른 알림(`notJudgedText`) */
export type NotJudgedReason =
  | "runner_busy" | "runner_limit_reached" | "runner_unavailable" | "runner_timeout" | "problem_broken"
  | "invalid_submission" | "language_not_supported" | "backend_unreachable"
  | "network_error"      // fetch 의 거절 — 브라우저가 front 에 닿지 못함(또는 기다리다 끊김)
  | "unreadable_response" // JSON 이 아닌 몸 · 봉투가 아닌 몸 · 판정이 아닌 성공 몸
  | "submit_failed";     // 그 밖의 거절

/** 응답 하나의 해석 */
export type SubmissionReading =
  | { kind: "verdict"; result: SubmissionResultData }
  | { kind: "not_judged"; reason: NotJudgedReason; detail: string | null }
  | { kind: "owner_only" };

export type SubmissionNotice = { kind: "not_judged"; reason: NotJudgedReason; detail: string | null };

export interface SubmissionState {
  phase: "idle" | "submitting";
  /** 마지막 판정 — 판정이 나지 않은 응답은 이것을 지우지 않는다 */
  result: SubmissionResultData | null;
  notice: SubmissionNotice | null;
  /** backend 가 `owner_only` 로 거절했다 — 화면은 방문자의 것으로 */
  ownerRevoked: boolean;
}

export type SubmissionEffect = { type: "submit"; body: SubmissionBody };
export type SubmissionEvent =
  | { type: "submit_requested"; body: SubmissionBody }
  | { type: "submission_response"; response: PracticeApiResponse }
  | { type: "submission_unreachable" };

export interface SubmissionStep { state: SubmissionState; effects: SubmissionEffect[] }

export function startSubmission(): SubmissionState { throw new Error("P4"); }

/** 응답을 읽는다 — 200 · 성공 봉투 · 여섯 판정 가운데 하나만 판정 */
export function readSubmissionResponse(response: PracticeApiResponse): SubmissionReading { void response; throw new Error("P4"); }

export function submissionTransition(state: SubmissionState, event: SubmissionEvent): SubmissionStep {
  void state; void event; throw new Error("P4");
}

/** 할 일을 돌려 사건을 낸다 — api 가 던지면(fetch 의 거절) `submission_unreachable` */
export async function runSubmissionEffect(effect: SubmissionEffect, api: PracticeApi): Promise<SubmissionEvent> {
  void effect; void api; throw new Error("P4");
}

/** 판정이 나지 않은 까닭의 문구(화면의 글자) — "실패" · "통과"라는 낱말과 backend 의 코드명이 없다 */
export function notJudgedText(reason: NotJudgedReason): string { void reason; throw new Error("P4"); }

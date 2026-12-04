/** 제출의 상태 전이 — 퀴즈(`quizFlow`)의 꼴: `submissionTransition(상태, 사건) → { 상태, 할 일[] }`.
 *  모름(판정이 나지 않음)과 실패와 통과를 가른다(명세 ⑭ §2 · §24 "제출"). 계약: `TESTING-practice.md` "제출". */
import {
  VERDICTS, type PracticeApi, type PracticeApiResponse, type SubmissionBody, type SubmissionDetailData, type SubmissionResultData,
  type SubmissionSummary,
} from "./practiceContract";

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

export function startSubmission(): SubmissionState {
  return { phase: "idle", result: null, notice: null, ownerRevoked: false };
}

/** backend 의 코드 가운데 판정이 나지 않은 까닭으로 그대로 옮기는 것 — 그 밖의 코드는 `submit_failed` */
const NOT_JUDGED_CODES: readonly NotJudgedReason[] = [
  "runner_busy", "runner_limit_reached", "runner_unavailable", "runner_timeout", "problem_broken",
  "invalid_submission", "language_not_supported", "backend_unreachable",
];

/** 판정을 모르는 채로 끝난 까닭 — 제출이 닿아 기록됐을 수 있어 화면이 기록을 한 번 다시 부른다.
 *  그 밖의 까닭(확실히 채점되지 않은 거절)은 기록에 새 줄이 없다 */
export const UNKNOWN_OUTCOME_REASONS: readonly NotJudgedReason[] = ["runner_timeout", "network_error", "unreadable_response"];

// ---- 받은 몸의 꼴 — 계약(`practiceContract`)의 칸을 다 갖춘 것만 그린다(빠진 칸으로 화면이 그리다 죽지 않게) ----
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown) => value === null || isText(value);
const isNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isTextList = (value: unknown) => Array.isArray(value) && value.every(isText);
const isVerdict = (value: unknown) => isText(value) && (VERDICTS as readonly string[]).includes(value);

const isTestResult = (value: unknown) =>
  isRecord(value) && isText(value.name) && isText(value.outcome) && isTextOrNull(value.message) && isNumber(value.duration_seconds);

/** 제출의 결과 — `SubmissionResultData` 의 칸을 다 갖췄는가 */
export function isSubmissionResult(value: unknown): value is SubmissionResultData {
  return isRecord(value) && isVerdict(value.status) && Array.isArray(value.tests) && value.tests.every(isTestResult)
    && isText(value.output) && typeof value.output_truncated === "boolean"
    && isTextList(value.overwritten_paths) && isTextList(value.rejected_paths) && isNumber(value.duration_ms)
    && isTextOrNull(value.reason) && isTextOrNull(value.submission_id) && isTextOrNull(value.runtime)
    && typeof value.recorded === "boolean" && isText(value.problem_path) && isText(value.content_sha) && isText(value.submitted_at);
}

/** 지난 제출 한 건 — 결과의 칸 + `files` 가 `{ path, content }` 의 배열 */
export function isSubmissionDetail(value: unknown): value is SubmissionDetailData {
  return isRecord(value) && Array.isArray(value.files) && value.files.every((file) => isRecord(file) && isText(file.path) && isText(file.content))
    && isSubmissionResult(value);
}

/** 기록의 한 줄 — `SubmissionSummary` 의 칸 */
export function isSubmissionSummary(value: unknown): value is SubmissionSummary {
  return isRecord(value) && isVerdict(value.status) && isNumber(value.passed_count) && isNumber(value.total_count)
    && isNumber(value.duration_ms) && isText(value.submission_id) && isText(value.submitted_at);
}

const notJudged = (reason: NotJudgedReason, detail: string | null = null): SubmissionReading => ({ kind: "not_judged", reason, detail });

/** 응답을 읽는다 — 2xx · 성공 봉투 · 결과의 칸을 다 갖춘 것(판정은 여섯 가운데 하나)만 판정. 그렇지 않은 성공은 결과로 그리지 않는다(모름) */
export function readSubmissionResponse(response: PracticeApiResponse): SubmissionReading {
  const body = response.body as { success?: unknown; data?: unknown; error?: { code?: unknown; detail?: unknown } | null } | null;
  if (typeof body !== "object" || body === null) return notJudged("unreadable_response");
  if (body.success === true) {
    const isSuccessStatus = response.status >= 200 && response.status < 300;
    if (isSuccessStatus && isSubmissionResult(body.data)) return { kind: "verdict", result: body.data };
    return notJudged("unreadable_response");
  }
  if (body.success !== false || typeof body.error?.code !== "string") return notJudged("unreadable_response");
  const code = body.error.code;
  if (code === "owner_only") return { kind: "owner_only" };
  if (!(NOT_JUDGED_CODES as readonly string[]).includes(code)) return notJudged("submit_failed");
  return notJudged(code as NotJudgedReason, typeof body.error.detail === "string" ? body.error.detail : null);
}

export function submissionTransition(state: SubmissionState, event: SubmissionEvent): SubmissionStep {
  switch (event.type) {
    case "submit_requested":
      // 채점 중에 또 누른 것 — 할 일을 내지 않는다(같은 풀이를 두 번 돌리지 않게)
      if (state.phase === "submitting") return { state, effects: [] };
      return { state: { ...state, phase: "submitting", notice: null }, effects: [{ type: "submit", body: event.body }] };
    case "submission_response": {
      if (state.phase !== "submitting") return { state, effects: [] };   // 기다리지 않던 응답 — 버린다
      const reading = readSubmissionResponse(event.response);
      if (reading.kind === "verdict") return { state: { ...state, phase: "idle", result: reading.result, notice: null }, effects: [] };
      if (reading.kind === "owner_only") return { state: { ...state, phase: "idle", ownerRevoked: true }, effects: [] };
      // 판정이 나지 않음 — 앞선 결과는 그대로 두고 알림만(모름을 실패로 그리지 않는다)
      return { state: { ...state, phase: "idle", notice: reading }, effects: [] };
    }
    case "submission_unreachable":
      if (state.phase !== "submitting") return { state, effects: [] };
      return { state: { ...state, phase: "idle", notice: { kind: "not_judged", reason: "network_error", detail: null } }, effects: [] };
  }
}

/** 할 일을 돌려 사건을 낸다 — api 가 던지면(fetch 의 거절) `submission_unreachable` */
export async function runSubmissionEffect(effect: SubmissionEffect, api: PracticeApi): Promise<SubmissionEvent> {
  try {
    return { type: "submission_response", response: await api.submit(effect.body) };
  } catch {
    return { type: "submission_unreachable" };
  }
}

const NOT_JUDGED_TEXT: Record<NotJudgedReason, string> = {
  runner_busy: "다른 채점이 돌고 있습니다 — 잠시 뒤 다시 제출해 주세요.",
  runner_limit_reached: "오늘 돌릴 수 있는 채점의 수를 다 썼습니다 — 내일 다시 제출해 주세요.",
  runner_unavailable: "채점 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요.",
  runner_timeout: "채점을 기다리다 멈췄습니다 — 채점이 끝났는지 알 수 없습니다. 잠시 뒤 제출 기록에서 확인해 주세요.",
  problem_broken: "이 문제는 지금 채점할 수 없습니다 — 문제 자체에 탈이 있습니다(모범 답안이 테스트에 맞지 않음).",
  invalid_submission: "제출한 파일이 규칙에 맞지 않아 채점하지 않았습니다.",
  language_not_supported: "이 문제의 언어는 아직 채점할 수 없습니다.",
  backend_unreachable: "사이트의 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요.",
  network_error: "네트워크가 끊겼습니다 — 제출이 닿았는지 알 수 없습니다. 제출 기록에서 확인해 주세요.",
  unreadable_response: "응답을 읽을 수 없습니다 — 채점이 됐는지 알 수 없습니다. 제출 기록에서 확인해 주세요.",
  submit_failed: "제출을 처리하지 못했습니다 — 채점되지 않았습니다.",
};

/** 판정이 나지 않은 까닭의 문구(화면의 글자) — "실패" · "통과"라는 낱말과 backend 의 코드명이 없다.
 *  `invalid_submission` 의 `detail` 은 화면이 이 문구 뒤에 글자로 붙인다 */
export function notJudgedText(reason: NotJudgedReason): string {
  return NOT_JUDGED_TEXT[reason];
}

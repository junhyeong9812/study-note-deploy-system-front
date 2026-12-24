import { describe, expect, it, vi } from "vitest";
import type { PracticeApi, PracticeApiResponse, SubmissionBody, Verdict } from "./practiceContract";
import {
  notJudgedText, readSubmissionResponse, runSubmissionEffect, startSubmission, submissionTransition,
  type NotJudgedReason, type SubmissionState,
} from "./submissionFlow";
import { PROBLEM_PATH, STARTER, verdictResult } from "./practiceFixtures.testing";

/*
 * 제출의 상태기계(명세 ⑭ §2 "모름과 실패와 통과를 가른다" · §24 "제출") — 지키는 줄(TESTING-practice.md "제출"):
 * - 도는 동안 다시 낼 수 없다(할 일이 나가지 않는다).
 * - 200 · 성공 봉투 · 여섯 판정 가운데 하나만 "결과"다. 그 밖은 판정이 나지 않은 것 — 까닭마다 다른 알림이고 앞선 결과를 지우지 않는다.
 * - 403 owner_only 는 방문자의 화면으로(ownerRevoked).
 * - fetch 의 거절은 network_error · JSON 이 아닌 몸 · 판정이 아닌 성공 몸은 unreadable_response.
 * - 판정이 나지 않은 까닭의 문구에는 "실패" · "통과"와 backend 의 코드명이 없다.
 */

const BODY: SubmissionBody = { path: PROBLEM_PATH, files: STARTER };
const VERDICTS: Verdict[] = ["passed", "failed", "incomplete", "timeout", "memory_exceeded", "rejected"];

const envelope = (status: number, body: unknown): PracticeApiResponse => ({ status, body });
const verdictResponse = (status: Verdict) => envelope(200, { success: true, data: verdictResult(status) });
const rejection = (status: number, code: string, detail?: string) =>
  envelope(status, { success: false, error: detail === undefined ? { code } : { code, detail } });

function submitting(state: SubmissionState = startSubmission()): SubmissionState {
  return submissionTransition(state, { type: "submit_requested", body: BODY }).state;
}

/** 앞선 결과(failed)가 있는 채로 다시 내는 중 */
function submittingWithPreviousResult(): SubmissionState {
  const judged = submissionTransition(submitting(), { type: "submission_response", response: verdictResponse("failed") }).state;
  return submitting(judged);
}

/** backend 가 답하는 판정이 나지 않은 것 — (상태, 코드) → 까닭 */
const NOT_JUDGED_RESPONSES: ReadonlyArray<[number, string, NotJudgedReason]> = [
  [429, "runner_busy", "runner_busy"],
  [429, "runner_limit_reached", "runner_limit_reached"],
  [503, "runner_unavailable", "runner_unavailable"],
  [504, "runner_timeout", "runner_timeout"],
  [502, "problem_broken", "problem_broken"],
  [422, "invalid_submission", "invalid_submission"],
  [422, "language_not_supported", "language_not_supported"],
  [503, "backend_unreachable", "backend_unreachable"],
  [413, "request_body_too_large", "submit_failed"],
  [404, "problem_not_found", "submit_failed"],
  [503, "storage_unavailable", "submit_failed"],
];

describe("제출 — 시작과 내기", () => {
  it("처음은 쉬는 중 · 결과 없음 · 알림 없음 · 주인 거절 없음", () => {
    expect(startSubmission()).toEqual({ phase: "idle", result: null, notice: null, ownerRevoked: false });
  });

  it("내면 채점 중이 되고 받은 몸 그대로 제출 할 일이 하나 나간다", () => {
    const step = submissionTransition(startSubmission(), { type: "submit_requested", body: BODY });
    expect(step.state.phase).toBe("submitting");
    expect(step.effects).toEqual([{ type: "submit", body: BODY }]);
  });

  it("채점 중에 다시 내면 아무 일도 없다 — 할 일이 나가지 않고 상태도 그대로", () => {
    const state = submitting();
    const step = submissionTransition(state, { type: "submit_requested", body: { path: PROBLEM_PATH, files: [] } });
    expect(step.effects).toEqual([]);
    expect(step.state).toEqual(state);
  });

  it("다시 내면 앞선 알림은 지우되 앞선 결과는 남긴다", () => {
    const judged = submissionTransition(submitting(), { type: "submission_response", response: verdictResponse("failed") }).state;
    const busy = submissionTransition(submitting(judged), { type: "submission_response", response: rejection(429, "runner_busy") }).state;
    expect(busy.notice).not.toBeNull();
    const again = submissionTransition(busy, { type: "submit_requested", body: BODY }).state;
    expect(again.notice).toBeNull();
    expect(again.result?.status).toBe("failed");
  });
});

describe("제출 — 판정 여섯은 결과다", () => {
  it.each(VERDICTS)("%s 는 결과로 · 알림 없음 · 쉬는 중으로", (status) => {
    const step = submissionTransition(submitting(), { type: "submission_response", response: verdictResponse(status) });
    expect(step.state).toEqual({ phase: "idle", result: verdictResult(status), notice: null, ownerRevoked: false });
    expect(step.effects).toEqual([]);
    expect(readSubmissionResponse(verdictResponse(status))).toEqual({ kind: "verdict", result: verdictResult(status) });
  });

  it("recorded: false 의 판정도 결과다(기록에 남지 않았다는 것은 결과가 싣는다)", () => {
    const notRecorded = verdictResult("passed", { recorded: false, submission_id: null });
    const step = submissionTransition(submitting(), { type: "submission_response", response: envelope(200, { success: true, data: notRecorded }) });
    expect(step.state.result).toEqual(notRecorded);
  });

  it("새 판정은 앞선 결과를 바꾼다", () => {
    const step = submissionTransition(submittingWithPreviousResult(), { type: "submission_response", response: verdictResponse("passed") });
    expect(step.state.result?.status).toBe("passed");
  });
});

describe("제출 — 판정이 나지 않은 것은 알림이다(결과가 아니다)", () => {
  it.each(NOT_JUDGED_RESPONSES)("%i %s → 까닭 %s · 앞선 결과를 지우지 않는다", (status, code, reason) => {
    const before = submittingWithPreviousResult();
    const step = submissionTransition(before, { type: "submission_response", response: rejection(status, code) });
    expect(step.state.phase).toBe("idle");
    expect(step.state.notice).toEqual({ kind: "not_judged", reason, detail: null });
    expect(step.state.result, "앞선 결과가 지워졌다").toEqual(before.result);
    expect(step.state.ownerRevoked).toBe(false);
    expect(readSubmissionResponse(rejection(status, code))).toEqual({ kind: "not_judged", reason, detail: null });
  });

  it("앞선 결과가 없을 때 판정이 나지 않으면 결과는 여전히 없다(실패로 그리지 않는다)", () => {
    const step = submissionTransition(submitting(), { type: "submission_response", response: rejection(429, "runner_busy") });
    expect(step.state.result).toBeNull();
    expect(step.state.notice?.reason).toBe("runner_busy");
  });

  it("제출이 틀림(invalid_submission)의 까닭(detail)은 알림에 함께 실린다", () => {
    const detail = "경로 조각은 [A-Za-z0-9._-] 이고 . 으로 시작하지 않는다: 풀이.py";
    const step = submissionTransition(submitting(), { type: "submission_response", response: rejection(422, "invalid_submission", detail) });
    expect(step.state.notice).toEqual({ kind: "not_judged", reason: "invalid_submission", detail });
  });

  it("fetch 의 거절은 network_error — 앞선 결과를 지우지 않는다", () => {
    const before = submittingWithPreviousResult();
    const step = submissionTransition(before, { type: "submission_unreachable" });
    expect(step.state.phase).toBe("idle");
    expect(step.state.notice).toEqual({ kind: "not_judged", reason: "network_error", detail: null });
    expect(step.state.result).toEqual(before.result);
  });

  it.each([
    ["JSON 이 아닌 몸(엣지의 오류 화면)", envelope(502, null)],
    ["JSON 이 아닌 몸(200)", envelope(200, null)],
    ["봉투가 아닌 JSON", envelope(200, { status: "passed" })],
    ["판정이 아닌 상태 글자", envelope(200, { success: true, data: { ...verdictResult("passed"), status: "error" } })],
    ["data 가 없음", envelope(200, { success: true })],
    ["성공 봉투인데 상태 코드가 2xx 가 아님", envelope(500, { success: true, data: verdictResult("passed") })],
  ])("%s 는 unreadable_response — 결과로 그리지 않는다", (_label, response) => {
    const before = submittingWithPreviousResult();
    const step = submissionTransition(before, { type: "submission_response", response });
    expect(step.state.notice).toEqual({ kind: "not_judged", reason: "unreadable_response", detail: null });
    expect(step.state.result).toEqual(before.result);
    expect(readSubmissionResponse(response)).toEqual({ kind: "not_judged", reason: "unreadable_response", detail: null });
  });
});

describe("제출 — 꼴을 다 갖춘 것만 결과다(practiceContract 의 SubmissionResultData 칸)", () => {
  const passed = verdictResult("passed");
  it.each([
    ["status 만 있음(tests 등 없음)", { status: "failed" }],
    ["tests 가 없음", { ...passed, tests: undefined }],
    ["tests 가 배열이 아님", { ...passed, tests: "2 passed" }],
    ["테스트 항목이 null", { ...passed, tests: [null] }],
    ["테스트 항목의 name 이 없음", { ...passed, tests: [{ outcome: "passed", message: null, duration_seconds: 0.1 }] }],
    ["테스트 항목의 outcome 이 글자가 아님", { ...passed, tests: [{ name: "t", outcome: 1, message: null, duration_seconds: 0.1 }] }],
    ["duration_ms 가 수가 아님", { ...passed, duration_ms: "1234" }],
    ["output 이 없음", { ...passed, output: undefined }],
    ["output_truncated 가 참거짓이 아님", { ...passed, output_truncated: "no" }],
    ["overwritten_paths 가 없음", { ...passed, overwritten_paths: undefined }],
    ["rejected_paths 가 글자의 배열이 아님", { ...passed, rejected_paths: [1] }],
    ["recorded 가 없음", { ...passed, recorded: undefined }],
    ["reason 이 글자도 null 도 아님", { ...passed, reason: 3 }],
  ])("200 성공 몸의 data 가 %s 이면 unreadable_response — 앞선 결과를 지우지 않는다", (_label, data) => {
    const response = envelope(200, { success: true, data });
    expect(readSubmissionResponse(response)).toEqual({ kind: "not_judged", reason: "unreadable_response", detail: null });
    const before = submittingWithPreviousResult();
    const step = submissionTransition(before, { type: "submission_response", response });
    expect(step.state.notice).toEqual({ kind: "not_judged", reason: "unreadable_response", detail: null });
    expect(step.state.result).toEqual(before.result);
  });

  it("칸을 다 갖춘 판정(message 가 null · submission_id 가 null · runtime 이 null 이어도)은 결과다", () => {
    const complete = verdictResult("failed", { submission_id: null, runtime: null, recorded: false });
    expect(readSubmissionResponse(envelope(200, { success: true, data: complete }))).toEqual({ kind: "verdict", result: complete });
  });
});

describe("제출 — 주인이 아니라는 거절", () => {
  it("403 owner_only 는 ownerRevoked — 쉬는 중으로 · 알림 없음", () => {
    const step = submissionTransition(submitting(), { type: "submission_response", response: rejection(403, "owner_only") });
    expect(step.state.ownerRevoked).toBe(true);
    expect(step.state.phase).toBe("idle");
    expect(step.state.notice).toBeNull();
    expect(readSubmissionResponse(rejection(403, "owner_only"))).toEqual({ kind: "owner_only" });
  });
});

describe("제출 — 때가 아닌 응답", () => {
  it("쉬는 중에 온 응답은 버린다(상태 그대로)", () => {
    const idle = startSubmission();
    expect(submissionTransition(idle, { type: "submission_response", response: verdictResponse("passed") }).state).toEqual(idle);
    expect(submissionTransition(idle, { type: "submission_unreachable" }).state).toEqual(idle);
  });
});

describe("제출 — 할 일 돌리기", () => {
  function fakeApi(submit: PracticeApi["submit"]): PracticeApi {
    const unused = vi.fn(() => Promise.reject(new Error("이 테스트에서 부르지 않는다")));
    return {
      loadProblems: unused, loadProblem: unused, loadSolution: unused, submit, loadSubmissions: unused, loadSubmission: unused,
      loadReview: unused, requestReview: unused,
      checkOwner: vi.fn(() => Promise.resolve(false)),
    };
  }

  it("제출 할 일은 api.submit 을 받은 몸 그대로 한 번 부르고 그 응답을 사건으로 낸다", async () => {
    const response = verdictResponse("passed");
    const submit = vi.fn(() => Promise.resolve(response));
    const event = await runSubmissionEffect({ type: "submit", body: BODY }, fakeApi(submit));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(BODY);
    expect(event).toEqual({ type: "submission_response", response });
  });

  it("api.submit 이 던지면(fetch 의 거절) submission_unreachable", async () => {
    const event = await runSubmissionEffect({ type: "submit", body: BODY }, fakeApi(() => Promise.reject(new TypeError("Failed to fetch"))));
    expect(event).toEqual({ type: "submission_unreachable" });
  });
});

describe("제출 — 판정이 나지 않은 까닭의 문구", () => {
  const REASONS: NotJudgedReason[] = [
    "runner_busy", "runner_limit_reached", "runner_unavailable", "runner_timeout", "problem_broken", "invalid_submission",
    "language_not_supported", "backend_unreachable", "network_error", "unreadable_response", "submit_failed",
  ];

  it("까닭마다 다른 문구다", () => {
    expect(new Set(REASONS.map(notJudgedText)).size).toBe(REASONS.length);
  });

  it.each(REASONS)("%s 의 문구는 비어 있지 않고 '실패' · '통과' · 코드명이 없다", (reason) => {
    const text = notJudgedText(reason);
    expect(text.trim()).not.toBe("");
    expect(text).not.toContain("실패");
    expect(text).not.toContain("통과");
    expect(text).not.toMatch(/[a-z]+_[a-z_]+/);
  });
});

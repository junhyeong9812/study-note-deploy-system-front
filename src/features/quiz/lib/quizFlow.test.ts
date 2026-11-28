import { describe, expect, it, vi } from "vitest";
import {
  currentQuestion, quizTransition, runQuizEffect, startQuiz,
  type AnswerBody, type AnswerData, type GradeBody, type QuestionsData, type QuizApi, type QuizApiResponse,
  type QuizEvent, type QuizFlowDeps, type QuizQuestion, type QuizState, type QuizStep,
} from "./quizFlow";

const TOPIC = "cs/network/tcp-handshake";
const SHA_FIRST = "1".repeat(40);
const SHA_SECOND = "2".repeat(40);
const hashOf = (seed: string) => seed.repeat(64).slice(0, 64);

function question(number: number, status: QuizQuestion["status"] = null, hash = hashOf(String(number))): QuizQuestion {
  return { number, group: null, text: `${number}. 질문 ${number}`, hash, status };
}

function status(answered: boolean, due: boolean): NonNullable<QuizQuestion["status"]> {
  return { answered, awaiting_grade: false, stage: answered ? "ONE_DAY" : null, next_review_on: null, due, has_outdated_attempts: false };
}

function questionsData(questions: QuizQuestion[], overrides: Partial<QuestionsData> = {}): QuestionsData {
  return {
    topic: TOPIC, content_sha: SHA_FIRST, quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions, ...overrides,
  };
}

const ok = (data: unknown): QuizApiResponse => ({ status: 200, body: { success: true, data } });
const fail = (status: number, code: string): QuizApiResponse => ({ status, body: { success: false, error: { code } } });

const correctAnswerOf = (number: number) => ({ number, title: `${number}. 정답 제목`, text: `정답 글 ${number}` });

function saved(body: AnswerBody, overrides: Partial<AnswerData> = {}): QuizApiResponse {
  return ok({
    saved: true, not_saved_reason: null,
    attempt: { attempt_id: body.attempt_id, topic: body.topic, question_number: body.question_number,
      submitted_at: "2026-11-25T03:00:00Z", grade: null, graded_at: null },
    correct_answer: correctAnswerOf(body.question_number), correct_answer_unavailable: false, ...overrides,
  } satisfies AnswerData);
}

function notSaved(body: AnswerBody, reason: AnswerData["not_saved_reason"]): QuizApiResponse {
  return ok({
    saved: false, not_saved_reason: reason, attempt: null, correct_answer: correctAnswerOf(body.question_number),
    correct_answer_unavailable: false,
  } satisfies AnswerData);
}

/** 가짜 front api — 차례대로 응답을 낸다(함수면 받은 본문으로 만든다). 다 쓰면 테스트를 실패시킨다 */
function fakeApi(script: {
  questions?: Array<QuizApiResponse | Error>;
  answers?: Array<((body: AnswerBody) => QuizApiResponse) | Error>;
  grades?: Array<((body: GradeBody) => QuizApiResponse) | Error>;
}) {
  const calls = { questions: [] as string[], answers: [] as AnswerBody[], grades: [] as GradeBody[] };
  const next = <T>(list: T[] | undefined, what: string): T => {
    const item = list?.shift();
    if (item === undefined) throw new Error(`가짜 api 에 준비하지 않은 ${what} 호출`);
    return item;
  };
  const api: QuizApi = {
    async loadQuestions(topic) {
      calls.questions.push(topic);
      const item = next(script.questions, "질문 목록");
      if (item instanceof Error) throw item;
      return item;
    },
    async submitAnswer(body) {
      calls.answers.push(structuredClone(body));
      const item = next(script.answers, "답 내기");
      if (item instanceof Error) throw item;
      return item(body);
    },
    async submitGrade(body) {
      calls.grades.push(structuredClone(body));
      const item = next(script.grades, "채점");
      if (item instanceof Error) throw item;
      return item(body);
    },
  };
  return { api, calls };
}

function attemptIds() {
  let count = 0;
  const newAttemptId = vi.fn(() => `00000000-0000-4000-8000-${String(++count).padStart(12, "0")}`);
  const deps: QuizFlowDeps = { newAttemptId };
  return { deps, newAttemptId };
}

const MAX_EFFECTS = 20;

/** 한 걸음의 할 일을 가짜 api 로 다 돌린다 — 할 일이 끝나지 않으면(무한히 다시 냄) 실패 */
async function settle(step: QuizStep, api: QuizApi, deps: QuizFlowDeps): Promise<QuizState> {
  let state = step.state;
  const pending = [...step.effects];
  let ran = 0;
  while (pending.length > 0) {
    if (++ran > MAX_EFFECTS) throw new Error(`할 일이 ${MAX_EFFECTS}개를 넘었다 — 되풀이가 멈추지 않는다`);
    const event = await runQuizEffect(pending.shift()!, api);
    const next = quizTransition(state, event, deps);
    state = next.state;
    pending.push(...next.effects);
  }
  return state;
}

const act = (state: QuizState, event: QuizEvent, api: QuizApi, deps: QuizFlowDeps) =>
  settle(quizTransition(state, event, deps), api, deps);

/** 질문 목록을 불러 첫 질문에 답을 써 둔 상태 */
async function writingFirstAnswer(api: QuizApi, deps: QuizFlowDeps, draft = "세 번 주고받는다") {
  const loaded = await settle(startQuiz(TOPIC), api, deps);
  return act(loaded, { type: "answer_changed", text: draft }, api, deps);
}

describe("질문 목록 부르기", () => {
  it("시작하면 그 주제의 질문 목록을 부르는 상태이고 할 일은 목록 부르기 하나다", () => {
    const step = startQuiz(TOPIC);
    expect(step.state.phase).toBe("loading");
    expect(step.effects).toEqual([{ type: "load_questions", topic: TOPIC }]);
  });

  it("목록을 받으면 첫 질문에 답을 쓰는 상태다", async () => {
    const { api, calls } = fakeApi({ questions: [ok(questionsData([question(1), question(2)]))] });
    const state = await settle(startQuiz(TOPIC), api, attemptIds().deps);
    expect(calls.questions).toEqual([TOPIC]);
    expect(state.phase).toBe("answering");
    expect(currentQuestion(state)?.number).toBe(1);
    expect(state.contentSha).toBe(SHA_FIRST);
    expect(state.draft).toBe("");
  });

  it("복습일이 된 질문 → 아직 안 푼 질문(번호 순) 차례로 내고, 풀었고 복습일이 아닌 질문은 내지 않는다", async () => {
    const questions = [
      question(1, status(true, false)), question(2, status(true, true)), question(3, null),
      question(4, status(false, false)), question(5, status(true, true)),
    ];
    const answers = Array.from({ length: 4 }, () => (body: AnswerBody) => saved(body));
    const { api } = fakeApi({ questions: [ok(questionsData(questions, { progress: "loaded" }))], answers });
    const { deps } = attemptIds();
    let state = await settle(startQuiz(TOPIC), api, deps);
    expect(state.progress).toBe("loaded");
    const order: number[] = [];
    while (state.phase === "answering") {
      order.push(currentQuestion(state)!.number);
      state = await act(state, { type: "answer_changed", text: "답" }, api, deps);
      state = await act(state, { type: "submit_requested" }, api, deps);
      expect(state.phase).toBe("reviewing");
      state = await act(state, { type: "next_requested" }, api, deps);
    }
    expect(order).toEqual([2, 5, 3, 4]);
    expect(state.phase).toBe("finished");
  });

  it("풀 질문이 하나도 없으면 다 푼 상태다", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1, status(true, false))], { progress: "loaded" }))] });
    const state = await settle(startQuiz(TOPIC), api, attemptIds().deps);
    expect(state.phase).toBe("finished");
    expect(currentQuestion(state)).toBeNull();
  });

  it("기록을 불러올 수 없었으면(progress unavailable) 그렇다는 것이 상태에 남고 질문은 번호 순으로 나온다", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1), question(2)], { progress: "unavailable" }))] });
    const state = await settle(startQuiz(TOPIC), api, attemptIds().deps);
    expect(state.progress).toBe("unavailable");
    expect(state.phase).toBe("answering");
    expect(currentQuestion(state)?.number).toBe(1);
  });

  it("쪼갤 수 없는 주제(quiz_available false)는 퀴즈 없음이고 까닭이 남는다", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([], {
      quiz_available: false, unavailable_reason: "MISSING_ANSWER", unavailable_numbers: [4],
    }))] });
    const state = await settle(startQuiz(TOPIC), api, attemptIds().deps);
    expect(state.phase).toBe("no_quiz");
    expect(state.unavailableReason).toBe("MISSING_ANSWER");
  });

  it.each([[404, "not_found"], [409, "quiz_unavailable"]])("목록 응답 %i %s 는 퀴즈 없음", async (code, reason) => {
    const { api } = fakeApi({ questions: [fail(code, reason)] });
    const state = await settle(startQuiz(TOPIC), api, attemptIds().deps);
    expect(state.phase).toBe("no_quiz");
    expect(state.unavailableReason).toBe(reason);
  });

  it.each([
    ["503 content_unavailable", fail(503, "content_unavailable") as QuizApiResponse | Error],
    ["503 backend_unreachable", fail(503, "backend_unreachable")],
    ["500 internal", fail(500, "internal")],
    ["429 rate_limited", fail(429, "rate_limited")],
    ["429 봉투가 아닌 본문", { status: 429, body: null }],
    ["403 forbidden", fail(403, "forbidden")],
    ["422 invalid_request", fail(422, "invalid_request")],
    ["404 이지만 퀴즈 없음이 아닌 코드", fail(404, "visitor_unknown")],
    ["418 모르는 코드", fail(418, "unknown_code")],
    ["네트워크 실패", new TypeError("Failed to fetch")],
  ])("목록을 부르다 %s 이면 퀴즈 없음이 아니라 잠시 뒤 다시 — 다시 부르면 이어진다", async (_label, failure) => {
    const { api, calls } = fakeApi({ questions: [failure, ok(questionsData([question(1)]))] });
    const { deps } = attemptIds();
    const failed = await settle(startQuiz(TOPIC), api, deps);
    expect(failed.phase).toBe("load_failed");
    expect(failed.notice).toEqual({ kind: "retry_later" });

    const reloaded = await act(failed, { type: "reload_requested" }, api, deps);
    expect(calls.questions).toEqual([TOPIC, TOPIC]);
    expect(reloaded.phase).toBe("answering");
    expect(currentQuestion(reloaded)?.number).toBe(1);
  });
});

describe("답을 냄", () => {
  it("낸 답의 본문은 시도 번호 · 주제 · 질문 번호 · 쓴 답 그대로 · 받은 SHA · 받은 해시다", async () => {
    const { api, calls } = fakeApi({ questions: [ok(questionsData([question(3)]))], answers: [(body) => saved(body)] });
    const { deps, newAttemptId } = attemptIds();
    const writing = await writingFirstAnswer(api, deps, "  SYN, SYN-ACK, ACK\n끝 ");
    const state = await act(writing, { type: "submit_requested" }, api, deps);
    expect(newAttemptId).toHaveBeenCalledTimes(1);
    expect(calls.answers).toEqual([{
      attempt_id: newAttemptId.mock.results[0].value, topic: TOPIC, question_number: 3,
      answer: "  SYN, SYN-ACK, ACK\n끝 ", content_sha: SHA_FIRST, question_hash: hashOf("3"),
    }]);
    expect(state.phase).toBe("reviewing");
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(3) });
    expect(state.notice).toBeNull();
  });

  it("내는 동안은 submitting 이고, 그때 다시 눌러도 또 내지 않는다(두 번 눌림)", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1)]))] });
    const { deps } = attemptIds();
    const writing = await writingFirstAnswer(api, deps);
    const submitting = quizTransition(writing, { type: "submit_requested" }, deps);
    expect(submitting.state.phase).toBe("submitting");
    expect(submitting.effects).toHaveLength(1);
    expect(submitting.effects[0].type).toBe("submit_answer");
    const pressedAgain = quizTransition(submitting.state, { type: "submit_requested" }, deps);
    expect(pressedAgain.effects).toEqual([]);
    expect(pressedAgain.state.phase).toBe("submitting");
  });

  it.each(["", "   \n\t "])("빈 답(%j)은 내지 않고 '답을 써 주세요'를 알린다", async (draft) => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1)]))] });
    const { deps, newAttemptId } = attemptIds();
    const writing = await writingFirstAnswer(api, deps, draft);
    const step = quizTransition(writing, { type: "submit_requested" }, deps);
    expect(step.effects).toEqual([]);
    expect(step.state.phase).toBe("answering");
    expect(step.state.notice).toEqual({ kind: "answer_required" });
    expect(step.state.draft).toBe(draft);
    expect(newAttemptId).not.toHaveBeenCalled();
  });

  it("'답을 써 주세요' 알림은 답을 쓰면 사라지고, 그 답은 평소대로 낸다", async () => {
    const { api, calls } = fakeApi({ questions: [ok(questionsData([question(1)]))], answers: [(body) => saved(body)] });
    const { deps } = attemptIds();
    const writing = await writingFirstAnswer(api, deps, "  ");
    const warned = quizTransition(writing, { type: "submit_requested" }, deps).state;
    expect(warned.notice).toEqual({ kind: "answer_required" });

    const written = quizTransition(warned, { type: "answer_changed", text: "  SYN" }, deps).state;
    expect(written.notice).toBeNull();
    expect(written.draft).toBe("  SYN");

    const state = await act(written, { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(1);
    expect(calls.answers[0].answer).toBe("  SYN");
    expect(state.phase).toBe("reviewing");
  });

  it("지금 내는 중이 아닐 때 온 답 응답은 무시한다", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1)]))] });
    const { deps } = attemptIds();
    const writing = await writingFirstAnswer(api, deps);
    const stray = quizTransition(writing, { type: "answer_response", response: fail(409, "question_changed") }, deps);
    expect(stray.effects).toEqual([]);
    expect(stray.state.phase).toBe("answering");
    expect(stray.state.draft).toBe(writing.draft);
  });
});

describe("saved:false — 같은 시도 번호로 한 번 다시 낸다", () => {
  it("다시 낸 것이 저장되면 저장됨으로 정답을 보인다 — 두 번 모두 같은 시도 번호 · 같은 본문", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [(body) => notSaved(body, "storage_unavailable"), (body) => saved(body)],
    });
    const { deps, newAttemptId } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(2);
    expect(calls.answers[1]).toEqual(calls.answers[0]);
    expect(newAttemptId).toHaveBeenCalledTimes(1);
    expect(state.phase).toBe("reviewing");
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(1) });
    expect(state.notice).toBeNull();
  });

  it.each(["storage_unavailable", "new_visitor_rate_limited", "daily_limit_reached"] as const)(
    "또 saved:false(%s)면 더 내지 않고 '기록되지 않았습니다'와 그 까닭을 남기며 정답은 보인다",
    async (reason) => {
      const { api, calls } = fakeApi({
        questions: [ok(questionsData([question(1)]))],
        answers: [(body) => notSaved(body, reason), (body) => notSaved(body, reason)],
      });
      const { deps } = attemptIds();
      const state = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
      expect(calls.answers).toHaveLength(2);
      expect(calls.answers[1].attempt_id).toBe(calls.answers[0].attempt_id);
      expect(state.phase).toBe("reviewing");
      expect(state.notice).toEqual({ kind: "not_recorded", reason });
      expect(state.answerResult).toEqual({ saved: false, correctAnswer: correctAnswerOf(1) });
    },
  );

  it("저장되지 않은 답은 채점을 내지 않는다", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [(body) => notSaved(body, "storage_unavailable"), (body) => notSaved(body, "storage_unavailable")],
    });
    const { deps } = attemptIds();
    const reviewing = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    const step = quizTransition(reviewing, { type: "grade_requested", grade: "CORRECT" }, deps);
    expect(step.effects).toEqual([]);
    expect(calls.grades).toEqual([]);
    expect(step.state.answerResult?.correctAnswer).toEqual(correctAnswerOf(1));
  });
});

describe("409 attempt_id_taken — 새 시도 번호로 한 번 다시 낸다", () => {
  it("새 번호로 다시 내 저장되면 정답을 보인다 — 시도 번호만 다르고 나머지는 같다", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [() => fail(409, "attempt_id_taken"), (body) => saved(body)],
    });
    const { deps, newAttemptId } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(2);
    expect(newAttemptId).toHaveBeenCalledTimes(2);
    expect(calls.answers[1].attempt_id).not.toBe(calls.answers[0].attempt_id);
    expect(calls.answers[1].attempt_id).toBe(newAttemptId.mock.results[1].value);
    expect({ ...calls.answers[1], attempt_id: "" }).toEqual({ ...calls.answers[0], attempt_id: "" });
    expect(state.phase).toBe("reviewing");
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(1) });
  });

  it("또 attempt_id_taken 이면 더 내지 않고 쓴 답을 남긴 채 실패를 알린다", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [() => fail(409, "attempt_id_taken"), () => fail(409, "attempt_id_taken")],
    });
    const { deps } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps, "내 답"), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(2);
    expect(state.phase).toBe("answering");
    expect(state.draft).toBe("내 답");
    expect(state.notice).toEqual({ kind: "submit_failed", code: "attempt_id_taken" });
    expect(state.answerResult).toBeNull();
  });
});

describe("409 question_changed — 질문 목록을 다시 부르고 쓴 답은 남긴다", () => {
  it("다시 부른 뒤 같은 번호의 새 질문에 쓴 답이 남아 있고, 다시 내면 새 SHA · 새 해시로 낸다", async () => {
    const changedHash = hashOf("c");
    const { api, calls } = fakeApi({
      questions: [
        ok(questionsData([question(1), question(2)])),
        ok(questionsData([question(1, null, changedHash), question(2)], { content_sha: SHA_SECOND })),
      ],
      answers: [() => fail(409, "question_changed"), (body) => saved(body)],
    });
    const { deps } = attemptIds();
    const reloaded = await act(await writingFirstAnswer(api, deps, "지키고 싶은 답"), { type: "submit_requested" }, api, deps);
    expect(calls.questions).toEqual([TOPIC, TOPIC]);
    expect(calls.answers).toHaveLength(1);
    expect(reloaded.phase).toBe("answering");
    expect(reloaded.draft).toBe("지키고 싶은 답");
    expect(reloaded.notice).toEqual({ kind: "question_changed" });
    expect(currentQuestion(reloaded)).toMatchObject({ number: 1, hash: changedHash });
    expect(reloaded.answerResult).toBeNull();

    const state = await act(reloaded, { type: "submit_requested" }, api, deps);
    expect(calls.answers[1]).toMatchObject({
      question_number: 1, answer: "지키고 싶은 답", content_sha: SHA_SECOND, question_hash: changedHash,
    });
    expect(state.phase).toBe("reviewing");
  });
});

describe("퀴즈가 없는 주제", () => {
  it.each([[409, "quiz_unavailable"], [404, "not_found"]])("답 내기의 %i %s 는 퀴즈 없음", async (code, reason) => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1)]))], answers: [() => fail(code, reason)] });
    const { deps } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    expect(state.phase).toBe("no_quiz");
    expect(state.answerResult).toBeNull();
  });
});

describe("잠시 뒤 다시 — 쓴 답은 남고 같은 시도 번호로 다시 낸다", () => {
  it.each([
    ["503 content_unavailable", () => fail(503, "content_unavailable") as QuizApiResponse],
    ["503 backend_unreachable", () => fail(503, "backend_unreachable") as QuizApiResponse],
  ])("%s", async (_label, failure) => {
    const { api, calls } = fakeApi({ questions: [ok(questionsData([question(1)]))], answers: [failure, (body) => saved(body)] });
    const { deps, newAttemptId } = attemptIds();
    const failed = await act(await writingFirstAnswer(api, deps, "남을 답"), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(1);
    expect(failed.phase).toBe("answering");
    expect(failed.notice).toEqual({ kind: "retry_later" });
    expect(failed.draft).toBe("남을 답");
    expect(failed.answerResult).toBeNull();

    const state = await act(failed, { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(2);
    expect(calls.answers[1]).toEqual(calls.answers[0]);
    expect(newAttemptId).toHaveBeenCalledTimes(1);
    expect(state.phase).toBe("reviewing");
  });

  it("api 가 거절하면(네트워크 실패) backend_unreachable 과 같게 다룬다", async () => {
    const { api, calls } = fakeApi({ questions: [ok(questionsData([question(1)]))], answers: [new TypeError("Failed to fetch")] });
    const { deps } = attemptIds();
    const failed = await act(await writingFirstAnswer(api, deps, "남을 답"), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(1);
    expect(failed.phase).toBe("answering");
    expect(failed.notice).toEqual({ kind: "retry_later" });
    expect(failed.draft).toBe("남을 답");
  });

  it("runQuizEffect 는 api 의 거절을 503 backend_unreachable 응답 사건으로 바꾼다", async () => {
    const { api } = fakeApi({ answers: [new TypeError("Failed to fetch")] });
    const body: AnswerBody = {
      attempt_id: "00000000-0000-4000-8000-000000000001", topic: TOPIC, question_number: 1, answer: "답",
      content_sha: SHA_FIRST, question_hash: hashOf("1"),
    };
    expect(await runQuizEffect({ type: "submit_answer", body }, api)).toEqual({
      type: "answer_response", response: { status: 503, body: { success: false, error: { code: "backend_unreachable" } } },
    });
  });

  it("그 밖의 거절(422 answer_too_long)은 정답 없이 쓴 답을 남기고 그 까닭을 알린다", async () => {
    const { api } = fakeApi({ questions: [ok(questionsData([question(1)]))], answers: [() => fail(422, "answer_too_long")] });
    const { deps } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps, "긴 답"), { type: "submit_requested" }, api, deps);
    expect(state.phase).toBe("answering");
    expect(state.draft).toBe("긴 답");
    expect(state.notice).toEqual({ kind: "submit_failed", code: "answer_too_long" });
    expect(state.answerResult).toBeNull();
  });
});

describe("saved:true 인데 correct_answer:null", () => {
  it("correct_answer_unavailable true 면 '지금 불러올 수 없음' — 다시 시도하면 같은 시도 번호로 내 정답을 받는다", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [(body) => saved(body, { correct_answer: null, correct_answer_unavailable: true }), (body) => saved(body)],
    });
    const { deps, newAttemptId } = attemptIds();
    const reviewing = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(1);
    expect(reviewing.phase).toBe("reviewing");
    expect(reviewing.notice).toEqual({ kind: "correct_answer_unavailable" });
    expect(reviewing.answerResult).toEqual({ saved: true, correctAnswer: null });

    const state = await act(reviewing, { type: "correct_answer_retry_requested" }, api, deps);
    expect(calls.answers).toHaveLength(2);
    expect(calls.answers[1]).toEqual(calls.answers[0]);
    expect(newAttemptId).toHaveBeenCalledTimes(1);
    expect(state.notice).toBeNull();
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(1) });
  });

  it("correct_answer_unavailable false 면 '질문이 바뀌어 정답을 보일 수 없음'", async () => {
    const { api, calls } = fakeApi({
      questions: [ok(questionsData([question(1)]))],
      answers: [(body) => saved(body, { correct_answer: null, correct_answer_unavailable: false })],
    });
    const { deps } = attemptIds();
    const state = await act(await writingFirstAnswer(api, deps), { type: "submit_requested" }, api, deps);
    expect(calls.answers).toHaveLength(1);
    expect(state.phase).toBe("reviewing");
    expect(state.notice).toEqual({ kind: "correct_answer_withdrawn" });
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: null });
  });
});

describe("스스로 채점", () => {
  async function reviewingFirst(grades: Array<((body: GradeBody) => QuizApiResponse) | Error>) {
    const fake = fakeApi({ questions: [ok(questionsData([question(1), question(2)]))], answers: [(body) => saved(body)], grades });
    const ids = attemptIds();
    const reviewing = await act(await writingFirstAnswer(fake.api, ids.deps), { type: "submit_requested" }, fake.api, ids.deps);
    return { ...fake, ...ids, reviewing };
  }

  it("그 시도 번호와 고른 결과를 내고, 저장되면 채점함", async () => {
    const { api, calls, deps, newAttemptId, reviewing } = await reviewingFirst([
      (body) => ok({ attempt: { attempt_id: body.attempt_id, topic: TOPIC, question_number: 1,
        submitted_at: "2026-11-25T03:00:00Z", grade: body.grade, graded_at: "2026-11-25T03:01:00Z" } }),
    ]);
    const grading = quizTransition(reviewing, { type: "grade_requested", grade: "PARTIAL" }, deps);
    expect(grading.state.phase).toBe("grading");
    const state = await settle(grading, api, deps);
    expect(calls.grades).toEqual([{ attempt_id: newAttemptId.mock.results[0].value, grade: "PARTIAL" }]);
    expect(state.phase).toBe("graded");
    expect(state.grade).toBe("PARTIAL");
    expect(state.answerResult?.correctAnswer).toEqual(correctAnswerOf(1));
  });

  it.each([
    ["503 storage_unavailable", () => fail(503, "storage_unavailable") as QuizApiResponse],
    ["503 backend_unreachable", () => fail(503, "backend_unreachable") as QuizApiResponse],
    ["500 internal", () => fail(500, "internal") as QuizApiResponse],
  ])("채점이 %s 로 실패해도 정답 보기는 그대로이고 다시 채점할 수 있다", async (_label, failure) => {
    const { api, calls, deps, reviewing } = await reviewingFirst([failure]);
    const state = await act(reviewing, { type: "grade_requested", grade: "CORRECT" }, api, deps);
    expect(calls.grades).toHaveLength(1);
    expect(state.phase).toBe("reviewing");
    expect(state.notice).toEqual({ kind: "grade_failed" });
    expect(state.grade).toBeNull();
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(1) });
    const again = quizTransition(state, { type: "grade_requested", grade: "CORRECT" }, deps);
    expect(again.effects).toEqual([{ type: "submit_grade", body: calls.grades[0] }]);
  });

  it("채점을 내다 네트워크가 실패해도 정답 보기는 그대로다", async () => {
    const { api, deps, reviewing } = await reviewingFirst([new TypeError("Failed to fetch")]);
    const state = await act(reviewing, { type: "grade_requested", grade: "WRONG" }, api, deps);
    expect(state.phase).toBe("reviewing");
    expect(state.notice).toEqual({ kind: "grade_failed" });
    expect(state.answerResult?.correctAnswer).toEqual(correctAnswerOf(1));
  });

  it.each([
    ["404 visitor_unknown", "visitor_unknown"],
    ["404 attempt_not_found", "attempt_not_found"],
  ])("채점이 %s 로 실패하면 '기록을 이어 갈 수 없음'을 알리고 이 질문의 채점을 막는다 — 정답 보기는 그대로", async (_label, code) => {
    const { api, calls, deps, reviewing } = await reviewingFirst([() => fail(404, code)]);
    const state = await act(reviewing, { type: "grade_requested", grade: "CORRECT" }, api, deps);
    expect(calls.grades).toHaveLength(1);
    expect(state.phase).toBe("reviewing");
    expect(state.notice).toEqual({ kind: "records_not_continuable" });
    expect(state.grade).toBeNull();
    expect(state.answerResult).toEqual({ saved: true, correctAnswer: correctAnswerOf(1) });

    for (const grade of ["CORRECT", "PARTIAL", "WRONG"] as const) {
      const again = quizTransition(state, { type: "grade_requested", grade }, deps);
      expect(again.effects).toEqual([]);
      expect(again.state.phase).toBe("reviewing");
      expect(again.state.notice).toEqual({ kind: "records_not_continuable" });
    }
  });

  it("기록을 이어 갈 수 없어도 다음 질문으로 갈 수 있고, 새 질문에서는 알림이 없으며 평소대로 채점을 낸다", async () => {
    const { api, calls, deps, newAttemptId, reviewing } = await reviewingFirst([
      () => fail(404, "visitor_unknown"),
      (body) => ok({ attempt: { attempt_id: body.attempt_id, topic: TOPIC, question_number: 2,
        submitted_at: "2026-11-25T03:00:00Z", grade: body.grade, graded_at: "2026-11-25T03:01:00Z" } }),
    ]);
    const blocked = await act(reviewing, { type: "grade_requested", grade: "CORRECT" }, api, deps);
    expect(blocked.notice).toEqual({ kind: "records_not_continuable" });

    const next = await act(blocked, { type: "next_requested" }, api, deps);
    expect(next.phase).toBe("answering");
    expect(currentQuestion(next)?.number).toBe(2);
    expect(next.notice).toBeNull();

    const fresh = quizTransition(next, { type: "answer_changed", text: "FIN" }, deps).state;
    const answers = fakeApi({ answers: [(body) => saved(body)] });
    const reviewingSecond = await act(fresh, { type: "submit_requested" }, answers.api, deps);
    expect(reviewingSecond.phase).toBe("reviewing");
    expect(reviewingSecond.notice).toBeNull();
    const grading = quizTransition(reviewingSecond, { type: "grade_requested", grade: "WRONG" }, deps);
    expect(grading.effects).toEqual([{ type: "submit_grade", body: { attempt_id: newAttemptId.mock.results[1].value, grade: "WRONG" } }]);
    const graded = await settle(grading, api, deps);
    expect(calls.grades).toHaveLength(2);
    expect(graded.phase).toBe("graded");
    expect(graded.grade).toBe("WRONG");
  });

  it("다음 질문으로 가면 쓴 답 · 정답 · 채점 · 알림이 비고 새 질문에 답을 쓴다", async () => {
    const { api, deps, reviewing } = await reviewingFirst([]);
    const state = await act(reviewing, { type: "next_requested" }, api, deps);
    expect(state.phase).toBe("answering");
    expect(currentQuestion(state)?.number).toBe(2);
    expect(state.draft).toBe("");
    expect(state.answerResult).toBeNull();
    expect(state.grade).toBeNull();
    expect(state.notice).toBeNull();
  });
});

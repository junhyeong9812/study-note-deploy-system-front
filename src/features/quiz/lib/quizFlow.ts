/** 퀴즈 흐름의 상태 전이 — 화면(04c)이 쓴다. React 없이 도는 순수 전이 + 할 일(네트워크 호출)의 목록.
 * 꼴: `quizTransition(상태, 사건, 주입) → { 상태, 할 일[] }`. 할 일은 `runQuizEffect(할 일, api)` 가 돌려 다음 사건을 낸다.
 * 네트워크(`QuizApi`)와 시도 번호 만들기(`QuizFlowDeps.newAttemptId`)는 주입한다.
 * 되풀이는 두 가지뿐이고 한 번의 내기에 한 번까지다: `saved:false` 에는 같은 시도 번호로(총량이 찬 `record_full` 은 빼고 — 다시 내도 저장되지 않는다),
 * `attempt_id_taken` 에는 새 번호로. */
import { RECORD_FULL } from "@/shared/lib/recordFull";

// ---- backend 계약(`/api/quiz/…` 응답의 data — backend QuizController 의 꼴 그대로) ----
export type Grade = "CORRECT" | "PARTIAL" | "WRONG";
export type NotSavedReason = "storage_unavailable" | "new_visitor_rate_limited" | "daily_limit_reached" | typeof RECORD_FULL;
export type ProgressLoad = "none" | "loaded" | "unavailable";

export interface QuestionStatus {
  answered: boolean; awaiting_grade: boolean; stage: string | null; next_review_on: string | null;
  due: boolean; has_outdated_attempts: boolean;
  last_grade?: Grade | null;   // 마지막으로 매긴 채점 — 이 칸이 없는 옛 서버도 있다
}
export interface QuizQuestion { number: number; group: string | null; text: string; hash: string; status: QuestionStatus | null }
export interface QuestionsData {
  topic: string; content_sha: string; quiz_available: boolean; unavailable_reason: string | null;
  unavailable_numbers: number[]; progress: ProgressLoad; questions: QuizQuestion[];
}
export interface CorrectAnswer { number: number; title: string; text: string }
export interface StoredAttemptData {
  attempt_id: string; topic: string; question_number: number; submitted_at: string;
  grade: Grade | null; graded_at: string | null;
}
export interface AnswerData {
  saved: boolean; not_saved_reason: NotSavedReason | null; attempt: StoredAttemptData | null;
  correct_answer: CorrectAnswer | null; correct_answer_unavailable: boolean;
}
export interface AnswerBody {
  attempt_id: string; topic: string; question_number: number; answer: string; content_sha: string; question_hash: string;
}
export interface GradeBody { attempt_id: string; grade: Grade }

/** front `/api/quiz/…` 의 응답 — 상태 코드와 읽은 본문(봉투) */
export interface QuizApiResponse { status: number; body: unknown }

export interface QuizApi {
  loadQuestions(topic: string): Promise<QuizApiResponse>;
  submitAnswer(body: AnswerBody): Promise<QuizApiResponse>;
  submitGrade(body: GradeBody): Promise<QuizApiResponse>;
}

export interface QuizFlowDeps { newAttemptId: () => string }

// ---- 할 일 · 사건 ----
export type QuizEffect =
  | { type: "load_questions"; topic: string }
  | { type: "submit_answer"; body: AnswerBody }
  | { type: "submit_grade"; body: GradeBody };

export type QuizEvent =
  | { type: "answer_changed"; text: string }
  | { type: "submit_requested" }
  | { type: "correct_answer_retry_requested" }
  | { type: "grade_requested"; grade: Grade }
  | { type: "next_requested" }
  | { type: "reload_requested" }
  | { type: "questions_response"; response: QuizApiResponse }
  | { type: "answer_response"; response: QuizApiResponse }
  | { type: "grade_response"; response: QuizApiResponse };

// ---- 상태 ----
export type QuizPhase =
  | "loading"       // 질문 목록을 부르는 중
  | "answering"     // 답을 쓰는 중(내기에 실패해 다시 낼 수 있는 때도)
  | "submitting"    // 내는 중
  | "reviewing"     // 정답을 보는 중(채점 전 · 채점 실패 뒤)
  | "grading"       // 채점을 내는 중
  | "graded"        // 채점함
  | "finished"      // 다 풂
  | "no_quiz"       // 이 주제에는 퀴즈가 없음
  | "load_failed";  // 질문 목록을 부르지 못함 — 잠시 뒤 다시

export type QuizNotice =
  | { kind: "not_recorded"; reason: NotSavedReason }   // 기록되지 않았습니다(정답은 보인다)
  | { kind: "retry_later" }                            // 잠시 뒤 다시(쓴 답은 남는다)
  | { kind: "question_changed" }                       // 질문이 바뀌어 새로 불러옴(쓴 답은 남는다)
  | { kind: "correct_answer_unavailable" }             // 정답을 지금 불러올 수 없음 — 다시 시도할 수 있음
  | { kind: "correct_answer_withdrawn" }               // 질문이 바뀌어 정답을 보일 수 없음
  | { kind: "grade_failed" }                           // 채점이 저장되지 않음(정답 보기는 그대로)
  | { kind: "records_not_continuable" }                // 이 브라우저의 기록을 이어 갈 수 없음 — 이 질문의 채점을 막는다
  | { kind: "answer_required" }                        // 빈 답으로 내려 함(요청은 나가지 않는다)
  | { kind: "submit_failed"; code: string };           // 그 밖의 거절(쓴 답은 남는다)

export interface AnswerResult { saved: boolean; correctAnswer: CorrectAnswer | null }

export interface QuizState {
  phase: QuizPhase;
  topic: string;
  contentSha: string | null;
  questions: QuizQuestion[];
  progress: ProgressLoad | null;
  /** 퀴즈 없음의 까닭 — 쪼갤 수 없는 이유(backend 의 이름) · "not_found" · "quiz_unavailable" */
  unavailableReason: string | null;
  /** 지금 질문에 쓴 답 */
  draft: string;
  notice: QuizNotice | null;
  /** 낸 답의 결과 — 정답을 보는 때부터 */
  answerResult: AnswerResult | null;
  grade: Grade | null;
  /** 이번에 풀 질문 번호의 차례 — 맨 앞이 지금 질문 */
  turn: number[];
  /** 지금 질문의 시도 번호 — 처음 낼 때 만들고, 다음 질문으로 갈 때까지 같은 번호로 다시 낸다(응답을 잃은 경우의 회복) */
  attemptId: string | null;
  /** 이번 내기에서 저절로 다시 냈는가 — 한 번까지만 */
  resubmitted: boolean;
}

export interface QuizStep { state: QuizState; effects: QuizEffect[] }

/** 주제의 퀴즈를 시작한다 — 질문 목록을 부르는 상태와 그 할 일 */
export function startQuiz(topic: string): QuizStep {
  const state: QuizState = {
    phase: "loading", topic, contentSha: null, questions: [], progress: null, unavailableReason: null,
    draft: "", notice: null, answerResult: null, grade: null, turn: [], attemptId: null, resubmitted: false,
  };
  return { state, effects: [{ type: "load_questions", topic }] };
}

/** 지금 풀 질문 — 없으면 null */
export function currentQuestion(state: QuizState): QuizQuestion | null {
  const number = state.turn[0];
  if (number === undefined) return null;
  return state.questions.find((question) => question.number === number) ?? null;
}

const UNREACHABLE: QuizApiResponse = { status: 503, body: { success: false, error: { code: "backend_unreachable" } } };

/** 할 일 하나를 돌려 다음 사건을 낸다 — api 가 거절(네트워크 실패)하면 503 backend_unreachable 응답으로 */
export async function runQuizEffect(effect: QuizEffect, api: QuizApi): Promise<QuizEvent> {
  switch (effect.type) {
    case "load_questions":
      return { type: "questions_response", response: await api.loadQuestions(effect.topic).catch(() => UNREACHABLE) };
    case "submit_answer":
      return { type: "answer_response", response: await api.submitAnswer(effect.body).catch(() => UNREACHABLE) };
    case "submit_grade":
      return { type: "grade_response", response: await api.submitGrade(effect.body).catch(() => UNREACHABLE) };
  }
}

type Envelope = { success: true; data: unknown } | { success: false; code: string };

/** 봉투를 읽는다 — 봉투가 아니면 실패(invalid_envelope)로 */
function readEnvelope(response: QuizApiResponse): Envelope {
  const body = response.body as { success?: unknown; data?: unknown; error?: { code?: unknown } } | null;
  if (body && body.success === true && response.status >= 200 && response.status < 300) return { success: true, data: body.data };
  const code = body && body.success === false && typeof body.error?.code === "string" ? body.error.code : "invalid_envelope";
  return { success: false, code };
}

/** 이번에 풀 차례 — 복습일이 된 질문 → 아직 안 푼 질문(각각 번호 순). 풀었고 복습일이 아닌 질문은 내지 않는다 */
function turnOf(questions: QuizQuestion[]): number[] {
  const byNumber = [...questions].sort((left, right) => left.number - right.number);
  const due = byNumber.filter((question) => question.status?.due === true);
  const unanswered = byNumber.filter((question) => !question.status?.answered && question.status?.due !== true);
  return [...due, ...unanswered].map((question) => question.number);
}

/** 지금 질문에 낼 본문 — 낼 수 없으면(질문 · 판이 없음) null */
function answerBodyOf(state: QuizState, attemptId: string): AnswerBody | null {
  const question = currentQuestion(state);
  if (question === null || state.contentSha === null) return null;
  return {
    attempt_id: attemptId, topic: state.topic, question_number: question.number, answer: state.draft,
    content_sha: state.contentSha, question_hash: question.hash,
  };
}

function submit(state: QuizState, attemptId: string, resubmitted: boolean): QuizStep {
  const body = answerBodyOf(state, attemptId);
  if (body === null) return { state, effects: [] };
  return { state: { ...state, phase: "submitting", attemptId, resubmitted }, effects: [{ type: "submit_answer", body }] };
}

function stay(state: QuizState): QuizStep {
  return { state, effects: [] };
}

function noQuiz(state: QuizState, reason: string | null): QuizStep {
  return stay({ ...state, phase: "no_quiz", unavailableReason: reason, turn: [], answerResult: null, notice: null });
}

function onQuestionsResponse(state: QuizState, response: QuizApiResponse): QuizStep {
  const envelope = readEnvelope(response);
  if (!envelope.success) {
    // backend 가 "이 주제에는 퀴즈가 없다"고 말한 것만 퀴즈 없음 — 그 밖의 거절 · 장애는 다시 불러올 수 있게
    const noQuizAnswer = (response.status === 404 && envelope.code === "not_found")
      || (response.status === 409 && envelope.code === "quiz_unavailable");
    if (noQuizAnswer) return noQuiz(state, envelope.code);
    return stay({ ...state, phase: "load_failed", notice: { kind: "retry_later" } });
  }
  const data = envelope.data as QuestionsData;
  if (!data.quiz_available) return noQuiz(state, data.unavailable_reason);
  const numbers = new Set(data.questions.map((question) => question.number));
  // 처음 부를 때는 차례를 새로 짜고, 질문이 바뀌어 다시 부를 때는 지금까지의 차례를 이어 간다(없어진 번호만 뺀다)
  // 단순화: 다시 부른 판에 새로 생긴 질문은 이번 차례에 넣지 않는다 — 주제를 다시 열면 들어온다
  const reloading = state.questions.length > 0;
  const turn = reloading ? state.turn.filter((number) => numbers.has(number)) : turnOf(data.questions);
  const keepsCurrent = reloading && turn[0] !== undefined && turn[0] === state.turn[0];
  const next: QuizState = {
    ...state, contentSha: data.content_sha, questions: data.questions, progress: data.progress, unavailableReason: null, turn,
    draft: keepsCurrent ? state.draft : "", attemptId: keepsCurrent ? state.attemptId : null, resubmitted: false,
  };
  return stay({ ...next, phase: turn.length > 0 ? "answering" : "finished" });
}

/** 정답을 다시 받으려고 낸 것(이미 저장된 시도)의 응답 — 어떤 실패든 정답 보기로 돌아가 다시 시도할 수 있게 둔다 */
function onCorrectAnswerRetryResponse(state: QuizState, envelope: Envelope): QuizStep {
  const reviewing: QuizState = { ...state, phase: "reviewing", notice: { kind: "correct_answer_unavailable" } };
  if (!envelope.success) return stay(reviewing);
  const data = envelope.data as AnswerData;
  if (!data.saved || data.correct_answer === null) {
    return stay(data.saved && !data.correct_answer_unavailable ? { ...reviewing, notice: { kind: "correct_answer_withdrawn" } } : reviewing);
  }
  return stay({ ...reviewing, notice: null, answerResult: { saved: true, correctAnswer: data.correct_answer } });
}

function onAnswerResponse(state: QuizState, response: QuizApiResponse, deps: QuizFlowDeps): QuizStep {
  const envelope = readEnvelope(response);
  if (state.answerResult !== null) return onCorrectAnswerRetryResponse(state, envelope);

  if (envelope.success) {
    const data = envelope.data as AnswerData;
    if (!data.saved) {
      if (!state.resubmitted && data.not_saved_reason !== RECORD_FULL) return submit(state, state.attemptId!, true);
      const notice: QuizNotice = { kind: "not_recorded", reason: data.not_saved_reason ?? "storage_unavailable" };
      return stay({ ...state, phase: "reviewing", notice, answerResult: { saved: false, correctAnswer: data.correct_answer } });
    }
    let notice: QuizNotice | null = null;
    if (data.correct_answer === null) {
      notice = data.correct_answer_unavailable ? { kind: "correct_answer_unavailable" } : { kind: "correct_answer_withdrawn" };
    }
    return stay({ ...state, phase: "reviewing", notice, answerResult: { saved: true, correctAnswer: data.correct_answer } });
  }

  const answering: QuizState = { ...state, phase: "answering" };
  switch (envelope.code) {
    case "attempt_id_taken":
      if (!state.resubmitted) return submit(state, deps.newAttemptId(), true);
      return stay({ ...answering, notice: { kind: "submit_failed", code: envelope.code } });
    case "question_changed":
      return {
        state: { ...state, phase: "loading", notice: { kind: "question_changed" }, resubmitted: false },
        effects: [{ type: "load_questions", topic: state.topic }],
      };
    case "quiz_unavailable":
    case "not_found":
      return noQuiz(state, envelope.code);
  }
  if (response.status === 503) return stay({ ...answering, notice: { kind: "retry_later" } });
  return stay({ ...answering, notice: { kind: "submit_failed", code: envelope.code } });
}

/** backend 가 이 방문자 · 시도를 모른다는 채점의 거절 — 쿠키가 꺼져 있거나 기록을 지운 뒤라 다시 골라도 성공하지 않는다 */
const RECORDS_NOT_CONTINUABLE_CODES = ["visitor_unknown", "attempt_not_found"];

function onGradeResponse(state: QuizState, response: QuizApiResponse): QuizStep {
  const envelope = readEnvelope(response);
  if (envelope.success) return stay({ ...state, phase: "graded" });
  const notContinuable = response.status === 404 && RECORDS_NOT_CONTINUABLE_CODES.includes(envelope.code);
  const notice: QuizNotice = notContinuable ? { kind: "records_not_continuable" } : { kind: "grade_failed" };
  return stay({ ...state, phase: "reviewing", grade: null, notice });
}

export function quizTransition(state: QuizState, event: QuizEvent, deps: QuizFlowDeps): QuizStep {
  switch (event.type) {
    case "answer_changed": {
      if (state.phase !== "answering") return stay(state);
      const written = state.notice?.kind === "answer_required" && event.text.trim() !== "";
      return stay({ ...state, draft: event.text, notice: written ? null : state.notice });
    }

    case "submit_requested":
      if (state.phase !== "answering") return stay(state);
      if (state.draft.trim() === "") return stay({ ...state, notice: { kind: "answer_required" } });
      return submit({ ...state, notice: null }, state.attemptId ?? deps.newAttemptId(), false);

    case "correct_answer_retry_requested":
      if (state.phase !== "reviewing" || state.notice?.kind !== "correct_answer_unavailable" || state.attemptId === null) return stay(state);
      return submit(state, state.attemptId, false);

    case "grade_requested": {
      if (state.phase !== "reviewing" || state.answerResult?.saved !== true || state.attemptId === null) return stay(state);
      if (state.notice?.kind === "records_not_continuable") return stay(state);
      const body: GradeBody = { attempt_id: state.attemptId, grade: event.grade };
      return { state: { ...state, phase: "grading", grade: event.grade }, effects: [{ type: "submit_grade", body }] };
    }

    case "next_requested": {
      if (state.phase !== "reviewing" && state.phase !== "graded") return stay(state);
      const turn = state.turn.slice(1);
      return stay({
        ...state, phase: turn.length > 0 ? "answering" : "finished", turn,
        draft: "", notice: null, answerResult: null, grade: null, attemptId: null, resubmitted: false,
      });
    }

    case "reload_requested":
      if (state.phase !== "load_failed") return stay(state);
      return { state: { ...state, phase: "loading", notice: null }, effects: [{ type: "load_questions", topic: state.topic }] };

    case "questions_response":
      return state.phase === "loading" ? onQuestionsResponse(state, event.response) : stay(state);

    case "answer_response":
      return state.phase === "submitting" ? onAnswerResponse(state, event.response, deps) : stay(state);

    case "grade_response":
      return state.phase === "grading" ? onGradeResponse(state, event.response) : stay(state);
  }
}

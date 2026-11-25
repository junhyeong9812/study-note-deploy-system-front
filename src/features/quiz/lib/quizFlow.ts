/** 퀴즈 흐름의 상태 전이 — 화면(04c)이 쓴다. React 없이 도는 순수 전이 + 할 일(네트워크 호출)의 목록.
 * 꼴: `quizTransition(상태, 사건, 주입) → { 상태, 할 일[] }`. 할 일은 `runQuizEffect(할 일, api)` 가 돌려 다음 사건을 낸다.
 * 네트워크(`QuizApi`)와 시도 번호 만들기(`QuizFlowDeps.newAttemptId`)는 주입한다.
 * 04a 테스트가 정한 계약의 뼈대다. 몸통은 구현 조각이 채운다(상태에 칸을 더하는 것은 자유 — 테스트는 아래의 칸만 읽는다). */

// ---- backend 계약(`/api/quiz/…` 응답의 data — backend QuizController 의 꼴 그대로) ----
export type Grade = "CORRECT" | "PARTIAL" | "WRONG";
export type NotSavedReason = "storage_unavailable" | "new_visitor_rate_limited" | "daily_limit_reached";
export type ProgressLoad = "none" | "loaded" | "unavailable";

export interface QuestionStatus {
  answered: boolean; awaiting_grade: boolean; stage: string | null; next_review_on: string | null;
  due: boolean; has_outdated_attempts: boolean;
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
}

export interface QuizStep { state: QuizState; effects: QuizEffect[] }

/** 주제의 퀴즈를 시작한다 — 질문 목록을 부르는 상태와 그 할 일 */
export function startQuiz(topic: string): QuizStep {
  void topic;
  throw new Error("구현 전: startQuiz");
}

export function quizTransition(state: QuizState, event: QuizEvent, deps: QuizFlowDeps): QuizStep {
  void state; void event; void deps;
  throw new Error("구현 전: quizTransition");
}

/** 지금 풀 질문 — 없으면 null */
export function currentQuestion(state: QuizState): QuizQuestion | null {
  void state;
  throw new Error("구현 전: currentQuestion");
}

/** 할 일 하나를 돌려 다음 사건을 낸다 — api 가 거절(네트워크 실패)하면 503 backend_unreachable 응답으로 */
export async function runQuizEffect(effect: QuizEffect, api: QuizApi): Promise<QuizEvent> {
  void effect; void api;
  throw new Error("구현 전: runQuizEffect");
}

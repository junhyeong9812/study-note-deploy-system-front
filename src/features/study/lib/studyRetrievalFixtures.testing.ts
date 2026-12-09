/** 테스트 전용 — 단계 학습 조각 3b(인출 → 통합)의 가짜 주제 상태.
 *  꼴의 정본: 명세(study-note) "조각 3b 의 계약"과 "고침 1"(특히 4 · 5 · 6) — 칸 이름이 계약에 없는 곳은 테스트 워커가 정했다(TESTING-study-retrieve.md).
 *  3a 의 가짜(`studyFixtures.testing.ts`)의 절 위에 퀴즈 · 통합을 얹는다: 절 2 = Q1 · 절 3 = Q2 · 통합 = Q3.
 *  질문마다 요소 · 정답 글 · 힌트 셋에 그것에만 있는 표지 글자가 있다 — 시도 전 · 열지 않은 칸이 화면 · HTML 에 없는지를 그 글자로 본다. */
import type {
  StudyGrade, StudyIntegration, StudyQuizQuestion, StudyQuizState, StudySection, StudySuggestion, StudyTopicData,
} from "@/features/study/lib/studyTopic";
import { studyTopicAt, truthOf } from "@/features/study/lib/studyFixtures.testing";

export interface QuestionTruth { number: number; name: string; text: string; elements: string[]; answerText: string; hints: string[] }

export const QUESTION_TRUTHS: Record<number, QuestionTruth> = {
  1: {
    number: 1, name: "Q1", text: "질문표지1: 사용자 모드의 프로그램이 장치를 직접 만지려 하면 무슨 일이 생기는가?",
    elements: ["요소표지1가: CPU 가 예외를 낸다.", "요소표지1나: 커널이 그 예외를 처리한다."],
    answerText: "정답글표지1: 특권 명령은 사용자 모드에서 예외가 되고 커널이 처리한다.",
    hints: ["힌트표지1가: CPU 가 무엇을 확인할까", "힌트표지1나: 막힌 일은 누가 넘겨받나", "힌트표지1다: 예외와 커널의 처리"],
  },
  2: {
    number: 2, name: "Q2", text: "질문표지2: 프로그램이 커널의 일을 부탁하는 정해진 길은 어떻게 동작하는가?",
    elements: ["요소표지2가: 정해진 명령으로 커널에 들어간다.", "요소표지2나: 번호로 할 일을 고른다."],
    answerText: "정답글표지2: 시스템 호출 명령으로 커널에 들어가 번호로 처리기를 고른다.",
    hints: ["힌트표지2가: 들어가는 문", "힌트표지2나: 무엇으로 할 일을 고르나", "힌트표지2다: 번호의 표"],
  },
  3: {
    number: 3, name: "Q3", text: "질문표지3: 두 모드와 정해진 길이 함께 있어야 하는 까닭은?",
    elements: ["요소표지3가: 모드가 직접 접근을 막는다.", "요소표지3나: 정해진 길이 필요한 일을 허락한다."],
    answerText: "정답글표지3: 막는 장치와 허락하는 길이 함께 있어야 안전하면서 쓸 수 있다.",
    hints: ["힌트표지3가: 막기만 하면", "힌트표지3나: 허락하는 길", "힌트표지3다: 둘의 짝"],
  },
};
export const CONNECTING_QUESTIONS = ["연결질문표지: 두 모드와 정해진 길은 어떻게 이어지는가?"];
export const TEST_ATTEMPT_ID = "11111111-2222-4333-8444-555555555555";
const SUBMITTED_AT = "2026-12-08T22:00:00+09:00";

interface QuestionOptions {
  hintsOpened?: number; attemptId?: string; ordinal?: number; suggestion?: StudySuggestion; grade?: StudyGrade; gaveUp?: boolean;
}

/** 새 질문 `N<k>`(조각 5 의 계약 — 새 질문 N) — 칸 · 꼴은 기존 질문과 같다. 정답 글은 요소의 줄을 `- <요소>` 로 이은 마크다운 목록(끝 줄바꿈 없음 —
 *  고침 1 의 덧붙임 (라)). N3 은 Q3 과 같은 수 — 한 절에 함께 두어 이름이 다른 칸인지 본다 */
const newQuestionTruth = (name: string, mark: string, text: string, elements: string[]): QuestionTruth => ({
  number: Number(name.slice(1)), name, text, elements, answerText: elements.map((element) => `- ${element}`).join("\n"),
  hints: [1, 2, 3].map((slot) => `새힌트표지${mark}${slot}: 새 질문 ${name} 의 힌트 ${slot} 칸`),
});
export const NEW_QUESTION_TRUTHS: Record<"N2" | "N3", QuestionTruth> = {
  N2: newQuestionTruth("N2", "N2", "N2. (연결) 새질문표지N2: 모드와 정해진 길은 어떻게 이어지는가?",
    ["새요소표지N2가: 모드가 직접 접근을 막는다.", "새요소표지N2나: 정해진 길이 허락된 일만 넘긴다."]),
  N3: newQuestionTruth("N3", "N3", "N3. (개념) 새질문표지N3: 특권 명령이란 무엇인가?",
    ["새요소표지N3가: 커널 모드에서만 실행된다.", "새요소표지N3나: 사용자 모드에서 쓰면 예외가 난다.", "새요소표지N3다: 장치 · 메모리 관리에 쓰인다."]),
};

/** 그 상태의 질문 칸 — 계약(고침 1 의 5)의 상태마다의 칸만 */
export function questionAt(number: number, state: StudyQuizState, options: QuestionOptions = {}): StudyQuizQuestion {
  return questionOf(QUESTION_TRUTHS[number], state, options);
}

/** 새 질문(`N2` · `N3`)의 그 상태의 칸 — 기존 질문과 같은 규칙 */
export function newQuestionAt(name: keyof typeof NEW_QUESTION_TRUTHS, state: StudyQuizState, options: QuestionOptions = {}): StudyQuizQuestion {
  return questionOf(NEW_QUESTION_TRUTHS[name], state, options);
}

function questionOf(truth: QuestionTruth, state: StudyQuizState, options: QuestionOptions): StudyQuizQuestion {
  const hintsOpened = options.hintsOpened ?? 0;
  const question: StudyQuizQuestion = {
    question: truth.name, text: truth.text, state, hints_opened: hintsOpened, hint_texts: truth.hints.slice(0, hintsOpened),
  };
  if (state === "CONFIRM") {
    return {
      ...question, attempt_id: options.attemptId ?? TEST_ATTEMPT_ID, attempt_ordinal: options.ordinal ?? 1, elements: truth.elements,
      ...(options.suggestion ? { suggestion: options.suggestion } : {}),
    };
  }
  if (state === "RETRY") return { ...question, elements: truth.elements, answer_text: truth.answerText, grade: options.grade ?? "PARTIAL" };
  if (state === "DONE") {
    return { ...question, elements: truth.elements, answer_text: truth.answerText, grade: options.grade ?? "CORRECT", gave_up: options.gaveUp ?? false };
  }
  return question;
}

/** 인출 중(ANSWER · CONFIRM · RETRY)인가 — 그 절의 글은 응답에 없다(고침 1 의 4) */
const retrieving = (quiz: StudyQuizQuestion[]) => quiz.some((question) => question.state !== "DONE" && question.state !== "LOCKED");

/** 글을 가리는 범위의 DONE 질문 — 요소 · 정답 글 · 힌트 글을 싣지 않는다(고침 2 의 4 · 고침 3 의 7 · RETRY 는 자신의 정답 글을 그대로 싣는다).
 *  backend 는 hint_texts 칸을 빼고 보내고 파서는 빈 목록으로 받는다 — 가짜는 빈 목록 */
export function withoutTruth(question: StudyQuizQuestion): StudyQuizQuestion {
  if (question.state !== "DONE") return question;
  const stripped = { ...question, hint_texts: [] };
  delete stripped.elements;
  delete stripped.answer_text;
  return stripped;
}

/** 절 하나에 퀴즈를 얹는다 — 인출 중이면 글(markdown)과 그 절의 DONE 질문의 요소 · 정답 글을 뺀다(제목은 남는다) */
function withQuiz(section: StudySection, quiz: StudyQuizQuestion[]): StudySection {
  // 대조 뒤 퀴즈가 남았으면 QUIZ · 모두 DONE 이면 CONTRASTED(backend 의 TESTING-study-retrieve.md)
  const hiding = retrieving(quiz);
  const next: StudySection = {
    ...section, quiz: hiding ? quiz.map(withoutTruth) : quiz,
    state: quiz.every((question) => question.state === "DONE") ? "CONTRASTED" : "QUIZ",
  };
  if (hiding) delete next.markdown;
  return next;
}
const locked = (section: StudySection): StudySection => ({ order: section.order, kind: section.kind, state: "LOCKED" });

/** 낸 연결 쓰기 한 칸 — backend 의 꼴(고침 2 의 1): slot 은 1 부터 */
export interface StudyConnectionTruth { slot: number; text: string; submitted_at: string }

// 단순화: 구현의 `StudyIntegration.connections` 타입이 아직 string[] 이라 가짜를 고침 2 의 꼴로 만들고 타입을 넘는다 — 구현이 타입을 고치면 이 변환은 아무 일도 하지 않는다
const integrationOf = (state: StudyIntegration["state"], quiz: StudyQuizQuestion[] = [], connections?: StudyConnectionTruth[]): StudyIntegration => ({
  state, connecting_questions: CONNECTING_QUESTIONS, ...(connections ? { connections } : {}), quiz,
}) as unknown as StudyIntegration;

export const MY_CONNECTION = "연결글표지: 모드가 막고 정해진 길이 허락해서 둘이 짝을 이룬다";
export const MY_CONNECTIONS: StudyConnectionTruth[] = [{ slot: 1, text: MY_CONNECTION, submitted_at: "2026-12-08T21:50:00+09:00" }];

/**
 * 절 2 의 Q1 을 그 상태로 둔 주제 상태 — 절 2 는 대조까지 냈다(CONTRASTED).
 * Q1 이 DONE 이 아니면 절 3 · 4 는 잠기고(퀴즈를 끝내야 다음 절 — 3b 의 차례) 통합도 잠긴다.
 */
export function quizOnSection2(q1: StudyQuizQuestion, more: StudyQuizQuestion[] = []): StudyTopicData {
  const base = studyTopicAt("contrasted2");
  const done = [q1, ...more].every((question) => question.state === "DONE");
  const sections = base.sections.map((section) => {
    if (section.order === 2) return withQuiz(section, [q1, ...more]);
    if (!done && section.order === 3) return locked(section);
    return section;
  });
  return { ...base, sections, integration: integrationOf("LOCKED", [questionAt(3, "LOCKED")]) };
}

/** 절 3 의 Q2 를 그 상태로 — 절 2 의 Q1 은 끝(DONE) · 절 3 은 대조까지. Q2 가 DONE 이면 절 4 가 열리고 통합의 연결 쓰기 차례 */
export function quizOnSection3(q2: StudyQuizQuestion): StudyTopicData {
  const base = studyTopicAt("contrasted3");
  const done = q2.state === "DONE";
  const sections = base.sections.map((section) => {
    if (section.order === 2) return withQuiz(section, [questionAt(1, "DONE")]);
    if (section.order === 3) return withQuiz(section, [q2]);
    if (!done && section.order === 4) return locked(section);
    return section;
  });
  return { ...base, sections, integration: integrationOf(done ? "CONNECT" : "LOCKED", [questionAt(3, "LOCKED")]) };
}

/** 통합 — 모든 네 단계 절이 끝났다. CONNECT(연결 쓰기 차례) · QUIZ(통합 퀴즈 — 인출 중이면 모든 네 단계 절의 글을 뺀다) · DONE */
export function integrationAt(state: "CONNECT" | "QUIZ" | "DONE", q3: StudyQuizQuestion = questionAt(3, state === "DONE" ? "DONE" : state === "QUIZ" ? "ANSWER" : "LOCKED")): StudyTopicData {
  const data = quizOnSection3(questionAt(2, "DONE"));
  const hideStaged = state === "QUIZ" && retrieving([q3]);
  // 통합의 인출 중에는 모든 네 단계 절이 범위 — 글과 DONE 질문의 요소 · 정답 글을 뺀다(고침 1 의 4 · 고침 2 의 4)
  const sections = hideStaged
    ? data.sections.map((section) => {
      if (section.kind !== "STAGED") return section;
      const hidden = { ...section, ...(section.quiz ? { quiz: section.quiz.map(withoutTruth) } : {}) };
      delete hidden.markdown;
      return hidden;
    })
    : data.sections;
  return { ...data, sections, integration: integrationOf(state, [q3], state === "CONNECT" ? undefined : MY_CONNECTIONS) };
}

/** backend 가 잘못 실은 응답 — 모든 네 단계 절의 DONE 질문에 요소 · 정답 글 · 연 힌트 글을 되살린다(받는 쪽이 범위로 거르는지 보려고) */
export function leakingDoneTruth(data: StudyTopicData): StudyTopicData {
  const leak = (question: StudyQuizQuestion): StudyQuizQuestion => {
    if (question.state !== "DONE") return question;
    const truth = [...Object.values(QUESTION_TRUTHS), ...Object.values(NEW_QUESTION_TRUTHS)].find((candidate) => candidate.name === question.question)!;
    return { ...question, elements: truth.elements, answer_text: truth.answerText, hint_texts: truth.hints.slice(0, question.hints_opened) };
  };
  return { ...data, sections: data.sections.map((section) => (section.quiz ? { ...section, quiz: section.quiz.map(leak) } : section)) };
}

/** 시도 전의 질문에서 화면 · HTML 에 없어야 하는 글자 — 요소 · 정답 글 · 열지 않은 힌트 칸 */
export function hiddenMarksBeforeAttempt(number: number, hintsOpened = 0): string[] {
  const truth = QUESTION_TRUTHS[number];
  return [...truth.elements.map((element) => element.split(":")[0]), truth.answerText.split(":")[0],
    ...truth.hints.slice(hintsOpened).map((hint) => hint.split(":")[0])];
}

/** 인출 중인 절의 글의 표지 */
export const bodyMarkOf = (order: number) => truthOf(order).bodyMark;

export const SUGGESTED_Q1: StudySuggestion = {
  elements: [{ present: true, quote: "예외가 난다" }, { present: false, quote: null }],
};
/** 제안 실패의 응답(429 · 503 + error.manual) */
export const SUGGESTION_FAILED = (status: 429 | 503, code: string) => ({ status, body: { success: false, error: { code, manual: true } } });
export { SUBMITTED_AT };

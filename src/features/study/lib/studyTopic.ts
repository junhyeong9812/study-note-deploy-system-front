/** 단계 학습(S3a — 예측 → 대조)의 주제 상태 — backend `GET /api/study/topic?topic=` 의 `data` 와
 *  `POST /api/study/predictions` · `POST /api/study/contrasts` 의 응답(갱신된 주제 상태 + `already: false|true`)의 꼴. 칸의 꼴은 backend 의 `TESTING-study-predict.md` 와 같다.
 *  정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md` 의 "조각 3a 의 계약"과 "고침 1".
 *  서버(쪽 — `loadStudyTopic.ts`)와 브라우저(화면 — 예측 · 대조의 응답)가 함께 쓴다 — 서버 쪽 모듈을 끌어오지 않는다. */

export type StudySectionKind = "STAGED" | "READ_ONLY";
/** 열린 절 = CONTRAST · QUIZ · CONTRASTED · OPEN / 닫힌 절 = LOCKED · PREDICT · REVIEW_LOCKED(S4 — 오늘 복습이 남아 잠긴 예측 차례) */
export type StudySectionState = "LOCKED" | "PREDICT" | "REVIEW_LOCKED" | "CONTRAST" | "QUIZ" | "CONTRASTED" | "OPEN";   // QUIZ(3b) = 대조 뒤 퀴즈가 남은 절 · CONTRASTED = 퀴즈까지 끝난(또는 퀴즈 없는) 절
export type StudyContrastVerdict = "SAME" | "SAME_DIRECTION" | "DIFFERENT";

export interface StudyPrediction { text: string; submitted_at: string }
export interface StudyContrast { verdict: StudyContrastVerdict; explanation: string | null; submitted_at: string }

// ---- 조각 3b(인출 → 통합)의 꼴 — 정본은 backend 의 TESTING-study-retrieve.md(명세 "고침 1 의 덧붙임" (라)) ----
export type StudyQuizState = "LOCKED" | "ANSWER" | "CONFIRM" | "RETRY" | "DONE";
export type StudyGrade = "CORRECT" | "PARTIAL" | "WRONG";
/** Claude 의 제안 — 성공 `{elements: [{present, quote}]}`(제안하지 않은 요소는 present · quote 가 null) · 실패 `{manual: true}` */
export interface StudyElementSuggestion { present: boolean | null; quote: string | null }
export interface StudySuggestion { manual?: true; elements?: StudyElementSuggestion[] }
/** 질문 하나의 학습 흐름 상태 — 상태마다 칸이 더해진다(LOCKED · ANSWER 에는 요소 · 정답 글이 없다 ·
 *  글을 가리는 범위의 DONE 에도 없다 — 고침 2 의 4) */
export interface StudyQuizQuestion {
  question: string;   // "Q1" 같은 이름
  text: string;       // 질문 글
  state: StudyQuizState;
  hints_opened: number;
  hint_texts: string[];
  attempt_id?: string;
  attempt_ordinal?: number;
  elements?: string[];
  suggestion?: StudySuggestion;
  answer_text?: string;
  grade?: StudyGrade;
  gave_up?: boolean;
}
export type StudyIntegrationState = "LOCKED" | "CONNECT" | "QUIZ" | "DONE";
/** 낸 연결 쓰기 한 칸 — `slot` 은 1 부터(연결 물음의 차례 · 고침 2 의 1) */
export interface StudyConnection { slot: number; text: string; submitted_at: string }
export interface StudyIntegration {
  state: StudyIntegrationState;
  connecting_questions: string[];
  connections?: StudyConnection[];
  quiz: StudyQuizQuestion[];
}

/** 절 하나 — 열린 절(CONTRAST · QUIZ · CONTRASTED · OPEN)에 `id` · `title` · `markdown`(intro 의 title 은 "") — 인출 중인 절(3b)은 `markdown` 이 없다.
 *  닫힌 절: LOCKED = `order` · `kind` · `state` 만 · PREDICT = + `id` · `pre_reading_question`(제목 · 글 없음 — 고침 1 의 덧붙임) */
export interface StudySection {
  order: number;
  kind: StudySectionKind;
  state: StudySectionState;
  id?: string;
  title?: string;
  markdown?: string;
  pre_reading_question?: string;
  prediction?: StudyPrediction;
  contrast?: StudyContrast;
  quiz?: StudyQuizQuestion[];   // 3b — 열린 네 단계 절의 퀴즈(없거나 빈 배열 = 퀴즈 없는 절)
}

export interface StudyTopicData {
  topic: string;
  available: boolean;
  unavailable_reason: "no_content" | "malformed" | null;
  sections: StudySection[];
  thinking_prompts: string[];
  already?: boolean;
  integration?: StudyIntegration;   // 3b — 없으면 통합이 없는 주제(3a 의 응답)
  review_gate?: StudyReviewGate;    // S4 — 오늘 복습의 잠금(없거나 꼴이 틀리면 싣지 않는다 — 잠그지 않는 쪽)
  summary_path?: string;            // 정리 글의 경로(변천사 편 = `<주제>/post.md`) — 없으면(옛 backend · 빈 글자 · 꼴이 틀림) 화면이 `<주제>/2-summary.md`
}

/** S4 — 오늘 복습이 남은 수(DONE 이 아닌 항목 수) · 계산 실패면 `{pending: null, unavailable: true}`(잠그지 않는다) — 명세 "조각 4 의 계약 — 고침 1" 의 10 */
export interface StudyReviewGate { pending: number | null; unavailable?: true }

/** 공백 = 유니코드 White_Space 속성(U+FEFF 는 아니다 — JS 의 `\s` 와 다르다) — backend 의 입력 검사와 같은 집합(명세 "고침 2" 의 3) */
const WHITE_SPACE = /[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/gu;
/** 받지 않는 글자 — C0 제어 글자(탭 · LF · CR 밖) · U+007F · 홀로 선 서로게이트(u 깃발에서는 짝을 이룬 서로게이트에 걸리지 않는다) */
const FORBIDDEN_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|[\uD800-\uDFFF]/u;
/** 줄을 바꾸는 공백 — 대조의 설명(한 줄)에 있으면 안 된다 */
const LINE_BREAK = /[\u000A-\u000D\u0085\u2028\u2029]/u;

/** 코드 포인트 수 */
export const codePointLength = (text: string) => [...text].length;
/** 공백(White_Space)을 뺀 코드 포인트 수 */
export const lengthWithoutSpaces = (text: string) => codePointLength(text.replace(WHITE_SPACE, ""));
/** backend 가 422 로 거절할 글자가 있는가 */
export const hasForbiddenCharacter = (text: string) => FORBIDDEN_CHARACTER.test(text);
/** 줄을 바꾸는 공백이 있는가 */
export const hasLineBreak = (text: string) => LINE_BREAK.test(text);

const SECTION_KINDS: readonly unknown[] = ["STAGED", "READ_ONLY"];
const SECTION_STATES: readonly unknown[] = ["LOCKED", "PREDICT", "REVIEW_LOCKED", "CONTRAST", "QUIZ", "CONTRASTED", "OPEN"];
const QUIZ_STATES: readonly unknown[] = ["LOCKED", "ANSWER", "CONFIRM", "RETRY", "DONE"];
const GRADES: readonly unknown[] = ["CORRECT", "PARTIAL", "WRONG"];
const INTEGRATION_STATES: readonly unknown[] = ["LOCKED", "CONNECT", "QUIZ", "DONE"];
/** 힌트는 세 칸 */
export const HINT_SLOTS = 3;
const CONTRAST_VERDICTS: readonly unknown[] = ["SAME", "SAME_DIRECTION", "DIFFERENT"];
const UNAVAILABLE_REASONS: readonly unknown[] = ["no_content", "malformed", null];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

/** 닫힌 절 — 제목 · 글을 화면에 싣지 않는다(LOCKED 는 번호만 · PREDICT 는 + 예측을 보낼 `id` 와 읽기 전 질문 · REVIEW_LOCKED 는 + `id` 만) */
export function isClosedSection(section: StudySection): boolean {
  return section.state === "LOCKED" || section.state === "PREDICT" || section.state === "REVIEW_LOCKED";
}

/** 인출 중인 질문이 있는가(ANSWER · CONFIRM · RETRY) — 그 절(또는 통합이면 모든 네 단계 절)의 글을 가린다(고침 1 의 4) */
export function isRetrieving(quiz: StudyQuizQuestion[]): boolean {
  return quiz.some((question) => question.state === "ANSWER" || question.state === "CONFIRM" || question.state === "RETRY");
}

/** 제안 — 성공이면 요소마다 `present` · `quote`(요소 수가 맞지 않거나 꼴이 틀리면 직접 고르기와 같다) · 실패면 `{manual: true}`.
 *  오늘의 복습(S4)의 확정 칸도 같은 규칙으로 거른다 */
export function filteredSuggestion(value: unknown, elementCount: number): StudySuggestion {
  if (!isObject(value) || value.manual === true || !Array.isArray(value.elements) || value.elements.length !== elementCount) return { manual: true };
  const elements: StudyElementSuggestion[] = [];
  for (const item of value.elements) {
    if (!isObject(item)) return { manual: true };
    const present = typeof item.present === "boolean" ? item.present : null;
    elements.push({ present, quote: present !== null && isText(item.quote) ? item.quote : null });
  }
  return { elements };
}

/** 질문 하나를 상태로 거른다 — 그 상태가 가질 칸만(시도 전 = LOCKED · ANSWER 에는 요소 · 정답 글이 없다 · 힌트는 연 칸까지만). 꼴이 틀리면 null */
function filteredQuestion(value: unknown): StudyQuizQuestion | null {
  if (!isObject(value) || !isText(value.question) || value.question === "" || !isText(value.text) || !QUIZ_STATES.includes(value.state)) return null;
  const opened = value.hints_opened;
  if (!Number.isInteger(opened) || (opened as number) < 0 || (opened as number) > HINT_SLOTS) return null;
  // 연 힌트의 글이 꼴이 틀리면 그 칸만 버린다(질문 단위로 견딘다)
  const hintTexts = isTextList(value.hint_texts) ? value.hint_texts : [];
  const state = value.state as StudyQuizState;
  const base: StudyQuizQuestion = {
    question: value.question, text: value.text, state, hints_opened: opened as number, hint_texts: hintTexts.slice(0, opened as number),
  };
  if (state === "LOCKED" || state === "ANSWER") return base;
  if (state === "CONFIRM") {
    // 확정 칸은 요소 · 시도 id 가 있어야 설 수 있다 — 없으면 꼴이 틀림
    if (!isTextList(value.elements) || !isText(value.attempt_id) || value.attempt_id === "") return null;
    const elements = value.elements;
    return {
      ...base, attempt_id: value.attempt_id, attempt_ordinal: Number.isInteger(value.attempt_ordinal) ? value.attempt_ordinal as number : 1, elements,
      ...(value.suggestion === undefined || value.suggestion === null ? {} : { suggestion: filteredSuggestion(value.suggestion, elements.length) }),
    };
  }
  // RETRY · DONE — 요소 · 정답 글은 없어도 된다(글을 가리는 범위의 DONE · 고침 2 의 4) · 채점이 모르는 낱말이면 결과의 낱말 없이
  const answered: StudyQuizQuestion = {
    ...base,
    ...(isTextList(value.elements) ? { elements: value.elements } : {}),
    ...(isText(value.answer_text) ? { answer_text: value.answer_text } : {}),
    ...(GRADES.includes(value.grade) ? { grade: value.grade as StudyGrade } : {}),
  };
  return state === "RETRY" ? answered : { ...answered, gave_up: value.gave_up === true };
}

/** 퀴즈(질문의 배열)를 거른다 — 배열이 아니거나 꼴이 틀린 질문이 있으면 null */
function filteredQuiz(value: unknown): StudyQuizQuestion[] | null {
  if (!Array.isArray(value)) return null;
  const quiz: StudyQuizQuestion[] = [];
  for (const item of value) {
    const question = filteredQuestion(item);
    if (question === null) return null;
    quiz.push(question);
  }
  return quiz;
}

/** 낸 연결 쓰기 — `[{slot, text, submitted_at}]`. 꼴이 틀린 칸은 그 칸만 버린다(없어도 되는 칸 — 주제 전체를 버리지 않는다) */
function filteredConnections(value: unknown): StudyConnection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => (isObject(item) && Number.isInteger(item.slot) && isText(item.text)
    ? [{ slot: item.slot as number, text: item.text, submitted_at: isText(item.submitted_at) ? item.submitted_at : "" }] : []));
}

/** 글을 가리는 범위의 끝난(DONE) 질문 — 요소 · 정답 글 · 힌트 글을 받았어도 버린다(고침 2 의 4 · RETRY 는 자신의 정답 글을 둔다) */
function withoutTruth(question: StudyQuizQuestion): StudyQuizQuestion {
  if (question.state !== "DONE") return question;
  const { elements: _elements, answer_text: _answerText, ...rest } = question;
  return { ...rest, hint_texts: [] };   // 연 힌트의 글도 비운다(수 hints_opened 는 남는다 — 고침 3 의 7)
}

/** 통합 — 잠겨 있으면 연결 물음 · 연결을 싣지 않는다. 꼴이 틀리면 null */
function filteredIntegration(value: unknown): StudyIntegration | null {
  if (!isObject(value) || !INTEGRATION_STATES.includes(value.state)) return null;
  const quiz = value.quiz === undefined ? [] : filteredQuiz(value.quiz);
  if (quiz === null) return null;
  const state = value.state as StudyIntegrationState;
  if (state === "LOCKED") return { state, connecting_questions: [], quiz };
  if (!isTextList(value.connecting_questions)) return null;
  const connections = filteredConnections(value.connections);
  return { state, connecting_questions: value.connecting_questions, quiz, ...(connections.length > 0 ? { connections } : {}) };
}

/** 절 하나를 상태로 거른다 — 그 상태가 가질 칸만 골라 새로 만든다(backend 가 닫힌 절에 제목 · 글을 잘못 실어 보내도 싣지 않는다).
 *  인출 중인 절(그 절의 질문이 ANSWER · CONFIRM · RETRY) · `hideStaged`(통합 퀴즈가 인출 중)면 네 단계 절의 글을 버린다.
 *  그 상태에 있어야 할 칸의 꼴이 틀리면 null */
function filteredSection(value: unknown, hideStaged: boolean): StudySection | null {
  if (!isObject(value) || !Number.isInteger(value.order) || !SECTION_KINDS.includes(value.kind) || !SECTION_STATES.includes(value.state)) return null;
  const base = { order: value.order as number, kind: value.kind as StudySectionKind, state: value.state as StudySectionState };
  if (base.state === "LOCKED") return base;
  if (!isText(value.id) || value.id === "") return null;
  const question = isText(value.pre_reading_question) ? { pre_reading_question: value.pre_reading_question } : {};
  if (base.state === "PREDICT") return isText(value.pre_reading_question) ? { ...base, id: value.id, ...question } : null;
  // S4 — 오늘 복습이 남아 잠긴 예측 차례: `id` 만(읽기 전 질문 · 제목 · 글은 받았어도 버린다 — 고침 1 의 10)
  if (base.state === "REVIEW_LOCKED") return { ...base, id: value.id };
  if (!isText(value.title)) return null;
  // 3b — 열린 절의 퀴즈(칸이 없으면 퀴즈 없는 절 · 꼴이 틀린 질문이 있으면 절 전체가 틀림)
  let quiz: StudyQuizQuestion[] | undefined;
  if (value.quiz !== undefined) {
    quiz = filteredQuiz(value.quiz) ?? undefined;
    if (quiz === undefined) return null;
  }
  // 인출 중인 절(고침 1 의 4) · 통합 퀴즈가 인출 중일 때의 네 단계 절은 글을 싣지 않는다 — 받았어도 버린다
  const hidden = (quiz !== undefined && isRetrieving(quiz)) || (hideStaged && base.kind === "STAGED");
  if (!hidden && !isText(value.markdown)) return null;
  const open: StudySection = { ...base, id: value.id, title: value.title, ...(hidden ? {} : { markdown: value.markdown as string }), ...question };
  if (quiz !== undefined) open.quiz = hidden ? quiz.map(withoutTruth) : quiz;
  if (base.state === "CONTRAST" || base.state === "QUIZ" || base.state === "CONTRASTED") {
    const prediction = value.prediction;
    if (!isObject(prediction) || !isText(prediction.text)) return null;
    open.prediction = { text: prediction.text, submitted_at: isText(prediction.submitted_at) ? prediction.submitted_at : "" };
  }
  if (base.state === "QUIZ" || base.state === "CONTRASTED") {
    const contrast = value.contrast;
    if (!isObject(contrast) || !CONTRAST_VERDICTS.includes(contrast.verdict) || !(contrast.explanation === null || isText(contrast.explanation) || contrast.explanation === undefined)) return null;
    open.contrast = {
      verdict: contrast.verdict as StudyContrastVerdict, explanation: isText(contrast.explanation) ? contrast.explanation : null,
      submitted_at: isText(contrast.submitted_at) ? contrast.submitted_at : "",
    };
  }
  return open;
}

/** 오늘 복습의 잠금 — `{pending: N}`(N ≥ 0) · 계산 실패 `{pending: null, unavailable: true}`. 꼴이 틀리면 undefined(싣지 않는다) */
function filteredReviewGate(value: unknown): StudyReviewGate | undefined {
  if (!isObject(value)) return undefined;
  if (value.unavailable === true) return { pending: null, unavailable: true };
  return Number.isInteger(value.pending) && (value.pending as number) >= 0 ? { pending: value.pending as number } : undefined;
}

/** 답의 `data`(주제 상태 · POST 의 응답) → 화면이 그릴 주제 상태 — 절은 상태로 걸러(닫힌 절의 제목 · 글 · LOCKED 의 id · 인출 중인 절의 글 ·
 *  시도 전 질문의 요소 · 정답 글 · 열지 않은 힌트를 버린다) 차례(`order`)대로.
 *  꼴이 틀리면(칸이 없음 · 모르는 상태 · 그 상태에 있어야 할 칸이 없음 · 같은 차례가 둘) null — 받지 못한 것과 같다 */
export function studyTopicOf(data: unknown): StudyTopicData | null {
  if (!isObject(data) || !isText(data.topic) || typeof data.available !== "boolean" || !Array.isArray(data.sections)) return null;
  if (!Array.isArray(data.thinking_prompts) || !data.thinking_prompts.every(isText)) return null;
  let integration: StudyIntegration | undefined;
  if (data.integration !== undefined && data.integration !== null) {
    integration = filteredIntegration(data.integration) ?? undefined;
    if (integration === undefined) return null;
  }
  const hideStaged = integration !== undefined && integration.state === "QUIZ" && isRetrieving(integration.quiz);
  if (integration !== undefined && hideStaged) integration = { ...integration, quiz: integration.quiz.map(withoutTruth) };
  const sections: StudySection[] = [];
  for (const item of data.sections) {
    const section = filteredSection(item, hideStaged);
    if (section === null) return null;
    sections.push(section);
  }
  if (new Set(sections.map((section) => section.order)).size !== sections.length) return null;
  sections.sort((left, right) => left.order - right.order);
  const reviewGate = filteredReviewGate(data.review_gate);
  return {
    topic: data.topic, available: data.available,
    unavailable_reason: UNAVAILABLE_REASONS.includes(data.unavailable_reason) ? data.unavailable_reason as StudyTopicData["unavailable_reason"] : null,
    sections, thinking_prompts: data.thinking_prompts as string[],
    ...(typeof data.already === "boolean" ? { already: data.already } : {}),
    ...(integration !== undefined ? { integration } : {}),
    ...(reviewGate !== undefined ? { review_gate: reviewGate } : {}),
    ...(isText(data.summary_path) && data.summary_path !== "" ? { summary_path: data.summary_path } : {}),
  };
}

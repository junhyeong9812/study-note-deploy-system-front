"use client";
import { memo, useEffect, useId, useRef, useState } from "react";
import {
  HINT_SLOTS, codePointLength, hasForbiddenCharacter, lengthWithoutSpaces,
  type StudyGrade, type StudyIntegration, type StudyQuizQuestion, type StudyTopicData,
} from "@/features/study/lib/studyTopic";
import { stagedCount, workingSection } from "@/features/study/lib/sectionCells";
import { needsLogin, suggestionRefusalNotice } from "@/features/study/lib/suggestionRefusal";
import LoginForClaude from "@/features/learning/ui/LoginForClaude";
import Markdown from "@/features/wiki/ui/Markdown";
import styles from "./StudyTopicView.module.css";

/* 단계 학습 3b(인출 → 통합)의 칸 — 질문 하나의 흐름(답 · 힌트 · 포기 → 확정 → 결과 · 도움 없이 한 번 더) · 통합(연결 쓰기 → 통합 퀴즈) · 단계 표시.
 * 칸은 받은 상태(`studyTopicOf` 로 거른 것)만 그린다 — 상태를 스스로 짐작하지 않고, 낸 뒤의 새 상태는 `StudyTopicView` 가 응답으로 다시 넘긴다. */

/** 낸 결과 — 저장(또는 이미 낸 것을 받음) · 실패(쓴 글을 두고 같은 id 로 다시 낼 수 있다) · 남의 id(새 id 로 다시) ·
 *  판이 바뀜(409 content_changed — 확정할 수 없다 · 확정 칸에 포기의 길이 열린다) */
export type SubmitOutcome = "saved" | "failed" | "id_taken" | "content_changed";

/** 화면이 질문 · 통합에서 내는 일 — `StudyTopicView` 가 요청 · 새 상태 그리기 · 알림 · 초점을 맡는다 */
export interface QuizActions {
  /** 질문이 속한 주제 — 질문 글의 상대 링크를 그 주제의 글로 푼다 */
  topic: string;
  saving: boolean;
  openHint: (body: { hint_id: string; question: string; draft: string }) => Promise<SubmitOutcome>;
  submitAnswer: (body: { attempt_id: string; question: string; answer?: string; give_up?: true }) => Promise<SubmitOutcome>;
  confirm: (question: string, body: { attempt_id: string; elements: boolean[] }) => Promise<SubmitOutcome>;
  submitConnections: (body: { connection_id: string; texts: string[] }) => Promise<SubmitOutcome>;
  /** 확정 칸이 섰고 저장된 제안이 없을 때 — 몇 번을 불러도 청할지는 `useSuggestionRequests` 가 정한다 */
  requestSuggestion: (question: string, attemptId: string) => void;
  /** 시도 id → 제안을 받지 못한 까닭의 낱말(`suggestionRefusal.ts`) — 그 확정 칸이 고르는 자리에 보인다 */
  suggestionRefusals: Readonly<Record<string, string | undefined>>;
  /** 이 화면에서 마지막으로 낸 답의 글(확정 칸에서 견주어 보게) — 새로 고친 뒤에는 없다 */
  submittedAnswers: Record<string, string>;
  /** 확정이 409 content_changed 를 받은 시도 — 그 확정 칸에 포기의 길을 둔다(화면 상태로 기억 · 고침 4 의 1) */
  contentChangedAttempts: ReadonlySet<string>;
}

/** 포기 칸이 쓰는 일 — 오늘의 복습(S4)도 이 칸을 그대로 쓴다 */
export type GiveUpActions = Pick<QuizActions, "saving" | "submitAnswer">;
/** 확정 칸이 쓰는 일 — 오늘의 복습(S4)도 이 칸을 그대로 쓴다 */
export type ConfirmActions = Pick<QuizActions, "topic" | "saving" | "submitAnswer" | "confirm" | "requestSuggestion" | "suggestionRefusals" | "submittedAnswers" | "contentChangedAttempts">;

/** 힌트를 열 초안의 하한 · 답 · 연결 쓰기의 상한(코드 포인트 — backend 의 입력 검사와 같은 값) */
const HINT_DRAFT_MIN_LENGTH = 10;
const CONNECTION_MIN_LENGTH = 10;
const ANSWER_MAX_LENGTH = 4_000;

export const GRADE_WORDS: Record<StudyGrade, string> = { CORRECT: "맞음", PARTIAL: "부분", WRONG: "틀림" };

/** 초점을 줄 질문의 단계 제목(`data-step`) — 질문 이름은 주제 안에서 하나뿐이다 */
export const questionStep = (question: StudyQuizQuestion) =>
  `${question.question}:${question.state === "ANSWER" ? "ANSWER" : question.state === "CONFIRM" ? "CONFIRM" : "RESULT"}`;
export const CONNECT_STEP = "CONNECT";

/** 질문 글 — 퀴즈 화면(`QuizPanel`)과 같은 마크다운으로 그린다. `file` 은 그 글이 든 파일(상대 링크의 기준).
 *  코드 블록(`<pre>`)이 들 수 있어 `<p>` 가 아니라 `<div>` 로 감싼다. 오늘의 복습(S4)도 이 칸을 그대로 쓴다.
 *  `memo` — 답을 쓰는 글자마다 마크다운을 다시 풀지 않는다 */
export const QuestionText = memo(function QuestionText({ text, topic, file }: {
  text: string; topic: string; file: "1-question.md" | "4-study.md";
}) {
  return (
    <div className={styles.question}>
      <Markdown markdown={text} docPath={`${topic}/${file}`} linksInNewTab />
    </div>
  );
});

/** 글을 받을 수 있는가 — 상한 · 받지 않는 글자 */
const writable = (text: string) => codePointLength(text) <= ANSWER_MAX_LENGTH && !hasForbiddenCharacter(text);

/** 같은 글이면 같은 id(실패 뒤 다시 낼 때 — backend 가 처음 결과를 돌려준다) · 글이 바뀌거나 남의 id 였으면 새 id */
export function useAttemptId() {
  const attemptRef = useRef<{ key: string; id: string } | null>(null);
  return {
    idFor(key: string) {
      if (attemptRef.current?.key !== key) attemptRef.current = { key, id: crypto.randomUUID() };
      return attemptRef.current.id;
    },
    settle(outcome: SubmitOutcome) {
      if (outcome === "id_taken") attemptRef.current = null;
    },
  };
}

/** 포기 — 처음 누름은 확인을 묻고 "확인: <label>"로 새 시도 id 의 `give_up` 을 낸다(실패 뒤 다시 누르면 같은 id).
 *  `label` 은 단추의 글(오늘의 복습의 give_up_only 는 "포기하고 넘어가기" — 정답을 보이지 않는 포기) */
export function GiveUp({ question, actions, label = "포기하고 정답 보기" }: { question: StudyQuizQuestion; actions: GiveUpActions; label?: string }) {
  const [confirming, setConfirming] = useState(false);
  const giveUpId = useAttemptId();
  const giveUp = async () => {
    if (actions.saving) return;
    giveUpId.settle(await actions.submitAnswer({ attempt_id: giveUpId.idFor("give_up"), question: question.question, give_up: true }));
  };
  return confirming ? (
    <>
      <button type="button" className={styles.verdict} disabled={actions.saving} onClick={giveUp}>확인: {label}</button>
      <button type="button" className={styles.textButton} onClick={() => setConfirming(false)}>취소</button>
    </>
  ) : (
    <button type="button" className={styles.textButton} onClick={() => setConfirming(true)}>{label}</button>
  );
}

/** 답 칸(ANSWER · 도움 없이 한 번 더) — 질문 · 연 힌트(도움 있는 때만) · 내 답 · 힌트 보기(도움 있는 때만) · 답 내기 · 포기(확인 한 번) */
function AnswerForm({ question, assisted, actions }: { question: StudyQuizQuestion; assisted: boolean; actions: QuizActions }) {
  const fieldId = useId();
  const [text, setText] = useState("");
  const [hintDraft, setHintDraft] = useState<string | null>(null);   // 마지막으로 힌트를 연 초안 — 같은 글로는 다음 힌트를 열지 않는다
  const answerId = useAttemptId();
  const hintId = useAttemptId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!assisted) headingRef.current?.focus();   // "도움 없이 한 번 더"를 누른 뒤 — 새 답 칸의 제목으로
  }, [assisted]);

  const openedHints = question.hint_texts.slice(0, question.hints_opened);   // 연 칸까지만 — 더 실려 와도 그리지 않는다
  const hintReady = assisted && question.hints_opened < HINT_SLOTS && lengthWithoutSpaces(text) >= HINT_DRAFT_MIN_LENGTH && writable(text) && text !== hintDraft;
  const answerReady = lengthWithoutSpaces(text) > 0 && writable(text);
  const openHint = async () => {
    if (!hintReady || actions.saving) return;
    const draft = text;
    const outcome = await actions.openHint({ hint_id: hintId.idFor(draft), question: question.question, draft });
    hintId.settle(outcome);
    if (outcome === "saved") setHintDraft(draft);
  };
  const submitAnswer = async () => {
    if (!answerReady || actions.saving) return;
    answerId.settle(await actions.submitAnswer({ attempt_id: answerId.idFor(text), question: question.question, answer: text }));
  };
  return (
    <div className={styles.step}>
      <h3 ref={headingRef} className={styles.stepTitle} tabIndex={-1} data-step={`${question.question}:ANSWER`}>
        {assisted ? "인출 — 읽은 것을 떠올려 쓰기" : "인출 — 도움 없이 한 번 더"}
      </h3>
      <QuestionText text={question.text} topic={actions.topic} file="1-question.md" />
      {assisted && openedHints.length > 0 && (
        <ol className={styles.openedHints}>
          {openedHints.map((hint, index) => <li key={index}>힌트 {index + 1}: {hint}</li>)}
        </ol>
      )}
      <label htmlFor={fieldId} className={styles.label}>내 답</label>
      <textarea id={fieldId} className={styles.textarea} rows={4} value={text} aria-describedby={`${fieldId}-hint`}
                onChange={(event) => setText(event.target.value)} />
      <p id={`${fieldId}-hint`} className={styles.hint}>
        {assisted
          ? `힌트는 먼저 써 본 초안(공백을 뺀 ${HINT_DRAFT_MIN_LENGTH}자 이상)이 있어야 열립니다 — 연 힌트 ${question.hints_opened}/${HINT_SLOTS}.`
          : "이번에는 힌트와 정답 없이 씁니다."}
      </p>
      <div className={styles.actions}>
        <button type="button" className={styles.submit} disabled={!answerReady || actions.saving} onClick={submitAnswer}>답 내기</button>
        {assisted && (
          <button type="button" className={styles.verdict} disabled={!hintReady || actions.saving} onClick={openHint}>힌트 보기</button>
        )}
        <GiveUp question={question} actions={actions} />
      </div>
    </div>
  );
}

/** 확정 칸(CONFIRM) — 요소마다 있음 · 없음(제안이 있으면 미리 채운다 — 학습자가 아직 고르지 않은 칸만) · 근거 구절 · 확정하기(모두 골라야) */
export function ConfirmForm({ question, actions }: { question: StudyQuizQuestion; actions: ConfirmActions }) {
  const fieldId = useId();
  const elements = question.elements ?? [];
  const suggested = question.suggestion?.elements;
  const [choices, setChoices] = useState<(boolean | null)[]>(() => elements.map((_, index) => suggested?.[index]?.present ?? null));
  // 제안이 늦게 오면 — 학습자가 이미 고른 칸은 덮지 않는다(고침 1 의 11)
  useEffect(() => {
    if (suggested) setChoices((current) => current.map((choice, index) => choice ?? suggested[index]?.present ?? null));
  }, [suggested]);
  const attemptId = question.attempt_id ?? "";
  const waitingForSuggestion = question.suggestion === undefined;
  const { requestSuggestion } = actions;
  useEffect(() => {
    if (waitingForSuggestion && attemptId !== "") requestSuggestion(question.question, attemptId);
  }, [waitingForSuggestion, attemptId, question.question, requestSuggestion]);

  const ready = choices.length === elements.length && choices.every((choice) => choice !== null);
  const choose = (index: number, present: boolean) =>
    setChoices((current) => current.map((choice, at) => (at === index ? present : choice)));
  const confirm = async () => {
    if (!ready || actions.saving) return;
    await actions.confirm(question.question, { attempt_id: attemptId, elements: choices as boolean[] });
  };
  const myAnswer = actions.submittedAnswers[question.question];
  const refusal = suggested === undefined ? actions.suggestionRefusals[attemptId] : undefined;
  const refusalNotice = refusal === undefined ? "" : suggestionRefusalNotice(refusal);
  return (
    <div className={styles.step}>
      <h3 className={styles.stepTitle} tabIndex={-1} data-step={`${question.question}:CONFIRM`}>확정 — 내 답에 정답의 요소가 있나</h3>
      <QuestionText text={question.text} topic={actions.topic} file="1-question.md" />
      {myAnswer !== undefined && (
        <>
          <p className={styles.label}>내 답</p>
          <blockquote className={styles.prediction}>{myAnswer}</blockquote>
        </>
      )}
      {/* 까닭은 쪽 머리의 알림 줄이 아니라 고르는 자리에 — 작은 화면에서도 보인다. 글이 들어올 때 읽히도록 빈 칸을 먼저 세워 둔다 */}
      <div role="status">
        {refusalNotice !== "" && <p className={styles.hint}>{refusalNotice}</p>}
        {refusal !== undefined && needsLogin(refusal) && <LoginForClaude benefit="Claude 의 채점 제안을 받을" className={styles.hint} />}
      </div>
      {elements.map((element, index) => {
        const quote = suggested?.[index]?.present !== null ? suggested?.[index]?.quote ?? null : null;
        return (
          <div key={index} role="radiogroup" aria-label={element} className={styles.element}>
            <p className={styles.elementText}>{element}</p>
            {([true, false] as const).map((present) => (
              <label key={String(present)} className={styles.choice}>
                <input type="radio" name={`${fieldId}-${index}`} checked={choices[index] === present} onChange={() => choose(index, present)} />
                {present ? " 있음" : " 없음"}
              </label>
            ))}
            {quote !== null && <p className={styles.quote}>근거: “{quote}”</p>}
          </div>
        );
      })}
      <div className={styles.actions}>
        <button type="button" className={styles.submit} disabled={!ready || actions.saving} onClick={confirm}>확정하기</button>
        {actions.contentChangedAttempts.has(attemptId) && <GiveUp question={question} actions={actions} />}
      </div>
      {actions.contentChangedAttempts.has(attemptId) && (
        <p className={styles.hint}>정리 글이 바뀌어 이 답을 확정할 수 없습니다 — 포기하고 정답을 보면 이 질문을 끝냅니다.</p>
      )}
    </div>
  );
}

/** 결과(RETRY · DONE) — 맞음 · 부분 · 틀림 · 포기 · 정답 글 · RETRY 면 "도움 없이 한 번 더" */
function QuizResult({ question, topic, onRetry }: { question: StudyQuizQuestion; topic: string; onRetry: () => void }) {
  return (
    <div className={styles.step}>
      <h3 className={styles.stepTitle} tabIndex={-1} data-step={`${question.question}:RESULT`}>
        결과 — {question.grade ? GRADE_WORDS[question.grade] : ""}
      </h3>
      <QuestionText text={question.text} topic={topic} file="1-question.md" />
      {question.gave_up && <p className={styles.record}>포기하고 정답을 보았습니다 — 틀림으로 남깁니다.</p>}
      {question.answer_text !== undefined ? (
        <>
          <p className={styles.label}>정답</p>
          <blockquote className={styles.prediction}>{question.answer_text}</blockquote>
        </>
      ) : (
        <p className={styles.hint}>떠올려 쓰는 동안 정답 글은 가려 둡니다.</p>
      )}
      {question.state === "RETRY" && (
        <>
          <p className={styles.hint}>정답을 읽었으면 글을 보지 않고 한 번 더 써 봅니다 — 이번에는 힌트와 정답이 가려집니다.</p>
          <button type="button" className={styles.submit} onClick={onRetry}>도움 없이 한 번 더</button>
        </>
      )}
    </div>
  );
}

/** 질문 하나 — 상태마다의 칸을 `질문 <이름>` 묶음 안에 */
function QuizQuestionBlock({ question, actions }: { question: StudyQuizQuestion; actions: QuizActions }) {
  const [retrying, setRetrying] = useState(false);
  const unassisted = retrying && question.state === "RETRY";
  return (
    <div role="group" aria-label={`질문 ${question.question}`} className={styles.quizQuestion}>
      {question.state === "ANSWER" && <AnswerForm question={question} assisted actions={actions} />}
      {unassisted && <AnswerForm question={question} assisted={false} actions={actions} />}
      {question.state === "CONFIRM" && <ConfirmForm key={question.attempt_id} question={question} actions={actions} />}
      {(question.state === "DONE" || (question.state === "RETRY" && !unassisted)) && (
        <QuizResult question={question} topic={actions.topic} onRetry={() => setRetrying(true)} />
      )}
    </div>
  );
}

/** 절(또는 통합)의 퀴즈 — 잠긴 질문은 그리지 않는다 */
export function QuizList({ quiz, actions }: { quiz: StudyQuizQuestion[]; actions: QuizActions }) {
  return (
    <>
      {quiz.filter((question) => question.state !== "LOCKED").map((question) => (
        <QuizQuestionBlock key={question.question} question={question} actions={actions} />
      ))}
    </>
  );
}

/** 연결 쓰기(통합 CONNECT) — 연결 물음마다 칸 하나(공백을 뺀 10자 이상) · 연결 쓰기 내기 */
function ConnectForm({ questions, actions }: { questions: string[]; actions: QuizActions }) {
  const fieldId = useId();
  const [texts, setTexts] = useState<string[]>(() => questions.map(() => ""));
  const connectionId = useAttemptId();
  const ready = texts.length === questions.length && texts.every((text) => lengthWithoutSpaces(text) >= CONNECTION_MIN_LENGTH && writable(text));
  const submit = async () => {
    if (!ready || actions.saving) return;
    connectionId.settle(await actions.submitConnections({ connection_id: connectionId.idFor(texts.join("\u0000")), texts }));
  };
  return (
    <div className={styles.step}>
      <h3 className={styles.stepTitle} tabIndex={-1} data-step={CONNECT_STEP}>연결 쓰기 — 절들을 이어 보기</h3>
      {questions.map((connectingQuestion, index) => (
        <div key={index}>
          <QuestionText text={connectingQuestion} topic={actions.topic} file="4-study.md" />
          <label htmlFor={`${fieldId}-${index}`} className={styles.label}>연결 쓰기 {index + 1}</label>
          <textarea id={`${fieldId}-${index}`} className={styles.textarea} rows={4} value={texts[index] ?? ""}
                    onChange={(event) => setTexts((current) => current.map((text, at) => (at === index ? event.target.value : text)))} />
        </div>
      ))}
      <p className={styles.hint}>칸마다 공백을 뺀 {CONNECTION_MIN_LENGTH}자 이상 — 내면 통합 퀴즈가 열립니다.</p>
      <button type="button" className={styles.submit} disabled={!ready || actions.saving} onClick={submit}>연결 쓰기 내기</button>
    </div>
  );
}

/** 통합(모든 네 단계 절 뒤) — 잠겨 있으면 그리지 않는다 · CONNECT = 연결 쓰기 · QUIZ · DONE = 내 연결과 통합 퀴즈 */
export function IntegrationPanel({ integration, actions, working }: { integration: StudyIntegration; actions: QuizActions; working: boolean }) {
  if (integration.state === "LOCKED") return null;
  return (
    <section aria-label="통합" className={styles.section} data-working={working ? "" : undefined}>
      <h2 className={styles.integrationTitle}>통합</h2>
      {integration.state === "CONNECT" ? (
        <ConnectForm questions={integration.connecting_questions} actions={actions} />
      ) : (
        <div className={styles.step}>
          {integration.connecting_questions.map((connectingQuestion, index) => (
            <div key={index}>
              <QuestionText text={connectingQuestion} topic={actions.topic} file="4-study.md" />
              {integration.connections?.filter((connection) => connection.slot === index + 1).map((connection) => (
                <blockquote key={connection.slot} className={styles.prediction}>{connection.text}</blockquote>
              ))}
            </div>
          ))}
        </div>
      )}
      <QuizList quiz={integration.quiz} actions={actions} />
    </section>
  );
}

const STAGES = ["① 예측", "② 대조", "③ 인출", "④ 통합"] as const;

/** 지금 단계 — 처음으로 끝나지 않은(CONTRASTED 가 아닌) 네 단계 절의 차례 · 모두 끝났으면 통합 */
function currentStageOf(data: StudyTopicData): number {
  const working = workingSection(data);
  if (working === undefined) return 3;
  if (working.state === "CONTRAST") return 1;
  if (working.state === "QUIZ") return 2;
  return 0;
}

/** 화면 위 단계 표시 — ① 예측 ② 대조 ③ 인출 ④ 통합(지금 단계 하나에 aria-current) · 네 단계를 거친 절의 수 */
export function StageProgress({ data }: { data: StudyTopicData }) {
  const { total, done } = stagedCount(data);
  const current = currentStageOf(data);
  return (
    <div className={styles.stages}>
      <ol aria-label="학습 단계" className={styles.stageList}>
        {STAGES.map((stage, index) => (
          <li key={stage} aria-current={index === current ? "step" : undefined}>{stage}</li>
        ))}
      </ol>
      <p className={styles.hint}>네 단계 절 {total} 가운데 {done} 끝</p>
    </div>
  );
}

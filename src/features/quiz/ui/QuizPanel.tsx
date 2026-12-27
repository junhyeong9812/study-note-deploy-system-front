"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Markdown from "@/features/wiki/ui/Markdown";
import { browserQuizApi } from "@/features/quiz/lib/browserQuizApi";
import {
  currentQuestion, quizTransition, runQuizEffect, startQuiz,
  type Grade, type NotSavedReason, type QuizEffect, type QuizEvent, type QuizFlowDeps, type QuizNotice, type QuizState,
} from "@/features/quiz/lib/quizFlow";
import QuizOpinion from "./QuizOpinion";
import { useQuizRecordReport } from "./QuizRecordContext";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import NumberCell, { type NumberCellState } from "@/shared/ui/NumberCell";
import button from "@/shared/ui/button.module.css";
import styles from "./QuizPanel.module.css";

/** 퀴즈 화면의 props — 주제 값(`quizTopicOf(node)`) 하나. 정답 글을 받는 칸은 없다. */
export interface QuizPanelProps {
  topic: string;
}

const deps: QuizFlowDeps = { newAttemptId: () => crypto.randomUUID() };

const GRADE_CHOICES: ReadonlyArray<{ grade: Grade; label: string }> = [
  { grade: "CORRECT", label: "맞음" }, { grade: "PARTIAL", label: "부분" }, { grade: "WRONG", label: "틀림" },
];

const NOT_SAVED_REASON_TEXT: Record<NotSavedReason, string> = {
  storage_unavailable: "기록 저장소에 장애가 있습니다.",
  new_visitor_rate_limited: "지금 처음 오는 사람이 몰려 새 기록을 만들지 못했습니다.",
  daily_limit_reached: "하루에 낼 수 있는 답의 수에 닿았습니다.",
};

/** 질문 목록을 받은 뒤에 이 화면에서 바뀐 것 — 저장된 답(번호 → 채점까지 했는가)과, 기록을 지워 목록의 상태를 더 믿지 않는가 */
interface RecordChanges { saved: Record<number, boolean>; statusForgotten: boolean }
const NO_CHANGES: RecordChanges = { saved: {}, statusForgotten: false };

interface QuestionCell { number: number; state: NumberCellState; now: boolean; answered: boolean; due: boolean }

/** 질문마다의 칸 — 상태는 하나이고 그 위에 "지금"과 "오늘 복습"이 겹친다. 맞음 · 틀림은 목록에 없어 답했는지까지만 그린다 */
function questionCells(state: QuizState, changes: RecordChanges): QuestionCell[] {
  const current = state.turn[0];
  return [...state.questions].sort((left, right) => left.number - right.number).map(({ number, status: loaded }) => {
    const status = changes.statusForgotten ? null : loaded;
    const savedHere = changes.saved[number];
    const answered = savedHere !== undefined || status?.answered === true;
    const awaiting = savedHere !== undefined ? !savedHere : status?.awaiting_grade === true;
    const state: NumberCellState = !answered ? "left" : awaiting ? "awaiting" : "answered";
    return { number, state, now: number === current, answered, due: savedHere === undefined && status?.due === true };
  });
}

/** 퀴즈의 진행 — 제목 · 답한 수 · 질문마다의 칸 · 칸의 뜻. 기록을 읽지 못했으면 답한 수와 "아직"을 말하지 않는다 */
function QuizProgress({ cells, known }: { cells: QuestionCell[]; known: boolean }) {
  const countOf = (state: NumberCellState) => cells.filter((cell) => cell.state === state).length;
  const leftWord = known ? "아직" : "기록 모름";
  const legend = ([["answered", "답함"], ["awaiting", "채점 안 함"], ["left", leftWord]] as const)
    .map(([state, word]) => ({ state, word, count: countOf(state) })).filter(({ count }) => count > 0);
  const dueCount = cells.filter((cell) => cell.due).length;
  return (
    <div data-quiz-progress="" className={styles.progress}>
      <div className={styles.head}>
        <h2 className={styles.title}>퀴즈</h2>
        {cells.length > 0 && (
          <span className={styles.count}>{known ? `${cells.length}개 가운데 ${cells.filter((cell) => cell.answered).length}개 답함` : `${cells.length}개`}</span>
        )}
      </div>
      {cells.length > 0 && (
        <>
          <ol aria-label="질문마다의 상태" className={styles.cells}>
            {cells.map(({ number, state, now, due }) => (
              <li key={number}><NumberCell state={state} number={number} now={now} due={due} word={state === "left" ? leftWord : undefined} /></li>
            ))}
          </ol>
          <p className={styles.legend}>
            {legend.map(({ state, word, count }) => <span key={state}><NumberCell state={state} />{`${word} ${count}`}</span>)}
            {cells.some((cell) => cell.now) && <span><NumberCell state="left" now />지금</span>}
            {dueCount > 0 && <span><NumberCell state="left" due />{`주황 표 = 오늘 복습할 질문 ${dueCount}`}</span>}
          </p>
        </>
      )}
    </div>
  );
}

/** 알림의 글 — backend 의 코드 · 까닭의 이름은 화면에 내지 않는다 */
function noticeText(notice: QuizNotice, phase: QuizState["phase"]): string {
  switch (notice.kind) {
    case "not_recorded": return `기록되지 않았습니다 — ${NOT_SAVED_REASON_TEXT[notice.reason]} 정답은 아래에서 볼 수 있습니다.`;
    case "retry_later":
      return phase === "load_failed"
        ? "질문을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요."
        : "답을 내지 못했습니다. 쓴 답은 남아 있습니다 — 잠시 뒤 다시 내 주세요.";
    case "question_changed": return "질문이 바뀌었습니다 — 새 질문을 불러왔습니다. 쓴 답은 남아 있습니다.";
    case "correct_answer_unavailable": return "답은 기록됐지만 정답을 지금 불러올 수 없습니다.";
    case "correct_answer_withdrawn": return "답은 기록됐지만 질문이 바뀌어 정답을 보일 수 없습니다.";
    case "grade_failed": return "채점이 기록되지 않았습니다. 다시 골라 주세요.";
    case "records_not_continuable": return "이 브라우저는 기록을 이어 갈 수 없습니다 — 쿠키가 꺼져 있거나 기록을 지웠습니다.";
    case "answer_required": return "답을 써 주세요.";
    case "submit_failed":
      return notice.code === "answer_too_long"
        ? "답이 너무 깁니다 — 4,000자까지 낼 수 있습니다."
        : "답을 낼 수 없습니다. 잠시 뒤 다시 시도해 주세요.";
  }
}

/** 답이 온 때 초점을 정답으로 옮겨도 되는가 — 그 사이 시트(채팅 · 목차)를 열었거나 퀴즈 밖의 입력 칸에 쓰고 있으면 빼앗지 않는다 */
function mayTakeFocus(panel: HTMLElement | null): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return false;
  const focused = document.activeElement;
  return focused === null || panel?.contains(focused) === true || !focused.matches("input, textarea, select, [contenteditable]");
}

/** cs 주제의 퀴즈 — 답 쓰기 → 내기 → 정답 보기 → 스스로 채점 → 다음 질문(`quizFlow` 의 상태 전이를 그린다).
 *  흐름의 최신 상태는 ref 가 들고, 응답은 그 상태에 적용한다. 주제가 바뀌거나 화면이 사라진 뒤에 온 응답은 버린다. */
export default function QuizPanel({ topic }: QuizPanelProps) {
  const [state, setState] = useState<QuizState>(() => startQuiz(topic).state);
  const stateRef = useRef(state);
  /** 지금 흐름의 표 — 주제가 바뀌거나 화면이 사라지면 바뀌어, 그 전에 나간 요청의 응답을 버린다 */
  const flowRef = useRef<object | null>(null);
  /** 이번에 풀 질문의 수 — 처음 받은 차례의 길이(다시 불러와도 그대로) */
  const [total, setTotal] = useState<number | null>(null);
  /** "다음 질문"을 눌렀다 — 다음 그리기에서 초점을 새 질문의 글 상자(끝이면 끝 안내)로 옮긴다 */
  const focusAfterNext = useRef(false);
  const answerBoxRef = useRef<HTMLTextAreaElement>(null);
  const correctAnswerHeadingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const finishedRef = useRef<HTMLParagraphElement>(null);
  const [changes, setChanges] = useState<RecordChanges>(NO_CHANGES);
  const answerBoxId = useId();
  const correctAnswerHeadingId = useId();

  // 아래 두 함수는 ref 와 setState 만 쓴다 — 어느 그리기의 것을 불러도 같게 돈다
  function runEffects(flow: object, effects: QuizEffect[]) {
    for (const effect of effects) {
      void runQuizEffect(effect, browserQuizApi).then((event) => {
        if (flowRef.current === flow) dispatchInFlow(flow, event);
      });
    }
  }

  function dispatchInFlow(flow: object, event: QuizEvent) {
    const before = stateRef.current;
    const step = quizTransition(before, event, deps);
    stateRef.current = step.state;
    if (before.questions.length === 0 && step.state.questions.length > 0) setTotal(step.state.turn.length);
    setState(step.state);
    // 칸에 이번에 낸 답을 겹친다 — 목록을 다시 받으면 그 상태가 최신이라 비운다
    const number = before.turn[0];
    if (step.state.questions !== before.questions) setChanges(NO_CHANGES);
    else if (before.answerResult === null && step.state.answerResult?.saved) setChanges((previous) => ({ ...previous, saved: { ...previous.saved, [number]: false } }));
    else if (before.phase === "grading" && step.state.phase === "graded") setChanges((previous) => ({ ...previous, saved: { ...previous.saved, [number]: true } }));
    runEffects(flow, step.effects);
  }

  const dispatch = (event: QuizEvent) => {
    if (flowRef.current !== null) dispatchInFlow(flowRef.current, event);
  };

  useEffect(() => {
    const flow = {};
    flowRef.current = flow;
    const step = startQuiz(topic);
    stateRef.current = step.state;
    setState(step.state);
    setTotal(null);
    setChanges(NO_CHANGES);
    runEffects(flow, step.effects);
    return () => { if (flowRef.current === flow) flowRef.current = null; };
  }, [topic]);

  const correctAnswer = state.answerResult?.correctAnswer ?? null;

  // 이 주제의 기록이 있는지 주제 화면에 알린다(질문 칸의 안내 글자) — 주제가 바뀐 직후 앞 주제의 상태로는 알리지 않는다.
  // 기록을 지우면(푸터) 받아 둔 질문 목록의 "답함"과 그때 보던 답은 더 기록이 아니다 — 지운 뒤에 낸 답부터 다시 센다
  const reportQuizRecord = useQuizRecordReport();
  const [recordsDeleted, setRecordsDeleted] = useState<{ topic: string; attemptId: string | null } | null>(null);
  useEffect(() => {
    const forget = () => {
      setRecordsDeleted({ topic: stateRef.current.topic, attemptId: stateRef.current.attemptId });
      setChanges({ saved: {}, statusForgotten: true });
    };
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, forget);
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, forget);
  }, []);
  const deletedHere = recordsDeleted !== null && recordsDeleted.topic === state.topic;
  const savedHere = state.answerResult?.saved === true && !(deletedHere && recordsDeleted.attemptId === state.attemptId);
  const answeredBefore = !deletedHere && state.questions.some((question) => question.status?.answered === true);
  const hasQuizRecord = state.topic === topic && (savedHere || answeredBefore);
  const cells = state.topic === topic ? questionCells(state, changes) : [];
  const progressKnown = state.progress !== "unavailable";
  const answeredCount = cells.filter((cell) => cell.answered).length;
  const questionCount = progressKnown ? cells.length : 0;
  useEffect(() => {
    reportQuizRecord?.(hasQuizRecord, questionCount === 0 ? null : { answered: answeredCount, total: questionCount });
  }, [hasQuizRecord, answeredCount, questionCount, reportQuizRecord]);

  useEffect(() => {
    if (correctAnswer !== null && mayTakeFocus(panelRef.current)) correctAnswerHeadingRef.current?.focus();
  }, [correctAnswer]);

  useEffect(() => {
    const target = answerBoxRef.current ?? finishedRef.current;
    if (focusAfterNext.current && target) {
      focusAfterNext.current = false;
      target.focus();
    }
    // 정답을 보는 때 초점이 떨어졌으면(누른 단추가 사라졌거나 막힘 — 정답이 없는 응답 · 기록을 이어 갈 수 없음) "다음 질문"으로
    const focused = document.activeElement;
    const focusLost = focused === null || focused === document.body || (focused as HTMLButtonElement).disabled === true;
    if (state.answerResult !== null && focusLost && mayTakeFocus(panelRef.current)) nextButtonRef.current?.focus();
  }, [state]);

  const goNext = () => {
    focusAfterNext.current = true;
    dispatch({ type: "next_requested" });
  };

  const { phase, notice } = state;
  const question = currentQuestion(state);
  const alert = notice && <p role="alert" className={styles.notice}>{noticeText(notice, phase)}</p>;

  // 진행(제목 · 칸)과 풀이 두 덩어리 — 주제 화면이 채팅을 펴면 풀이만 감춘다(CsTopicView.module.css)
  const panelOf = (solving: ReactNode) => (
    <div ref={panelRef} className={styles.panel}>
      <QuizProgress cells={cells} known={progressKnown} />
      <div data-quiz-solving="" className={styles.solving}>{solving}</div>
    </div>
  );

  if (phase === "no_quiz") return panelOf(<p className={styles.quiet}>이 주제에는 퀴즈가 없습니다.</p>);
  if (phase === "finished") {
    return panelOf(
      <p ref={finishedRef} tabIndex={-1} className={styles.quiet}>
        {total === 0 ? "지금 풀 질문이 없습니다 — 복습일이 되면 다시 나옵니다." : "다 풀었습니다. 복습일이 되면 다시 나옵니다."}
      </p>,
    );
  }
  if (phase === "load_failed") {
    return panelOf(
      <>
        {alert}
        <button type="button" className={`${button.secondary} ${styles.alone}`} onClick={() => dispatch({ type: "reload_requested" })}>다시 불러오기</button>
      </>,
    );
  }
  if (question === null) return panelOf(<>{alert}<p role="status" className={styles.quiet}>불러오는 중…</p></>);

  // 정답을 보는 때 — 답을 낸 응답이 온 뒤(정답을 다시 받는 중 포함). 그 전에는 정답 글이 DOM 에 없다.
  const reviewing = state.answerResult !== null;
  const position = total === null ? null : total - state.turn.length + 1;
  // 질문이 바뀌어 다시 부르는 동안은 쓴 답을 남긴 채 기다린다
  const answerLocked = phase !== "answering";

  return panelOf(
    <>
      {position !== null && <p className={styles.position}>{position} / {total}</p>}
      {state.progress === "unavailable" && <p className={styles.quiet}>기록을 불러올 수 없습니다 — 이번에 푼 것도 저장되지 않을 수 있습니다.</p>}
      <div className={styles.question}>
        <Markdown markdown={question.text} docPath={`${state.topic}/1-question.md`} linksInNewTab />
      </div>
      {phase === "loading" && <p role="status" className={styles.quiet}>불러오는 중…</p>}

      {!reviewing && (
        <>
          {alert}
          <label htmlFor={answerBoxId} className={styles.hiddenLabel}>답</label>
          <textarea id={answerBoxId} ref={answerBoxRef} className={styles.answerBox} rows={4} placeholder="기억나는 대로 내 답을 쓴다"
                    value={state.draft} readOnly={answerLocked}
                    onChange={(event) => dispatch({ type: "answer_changed", text: event.target.value })} />
          <button type="button" className={`${button.primary} ${styles.submit}`} disabled={answerLocked}
                  onClick={() => dispatch({ type: "submit_requested" })}>
            답 내기
          </button>
        </>
      )}

      {reviewing && (
        <>
          <section aria-label="내 답">
            <p className={styles.label}>내 답</p>
            <p className={styles.myAnswerText}>{state.draft}</p>
          </section>
          {alert}
          {notice?.kind === "correct_answer_unavailable" && (
            <button type="button" className={`${button.secondary} ${styles.alone}`} disabled={phase === "submitting"}
                    onClick={() => dispatch({ type: "correct_answer_retry_requested" })}>다시 시도</button>
          )}
          {correctAnswer && (
            <section aria-labelledby={correctAnswerHeadingId} className={styles.correctAnswer}>
              <div className={styles.correctAnswerHead}>
                <h3 id={correctAnswerHeadingId} ref={correctAnswerHeadingRef} tabIndex={-1} className={styles.label}>정답</h3>
                <p className={styles.correctAnswerTitle}>{correctAnswer.title}</p>
              </div>
              <div role="group" aria-label="정답의 글" tabIndex={0} className={styles.correctAnswerText}>
                <Markdown markdown={correctAnswer.text} docPath={`${state.topic}/3-answer.md`} />
              </div>
            </section>
          )}
          {/* 의견은 정답 아래 — 늦게 와도 읽던 정답이 밀리지 않는다. 저장된 답 · 보인 정답에만 청한다(질문마다 새로) */}
          {state.answerResult?.saved && correctAnswer && state.attemptId !== null && (
            <QuizOpinion key={state.attemptId} attemptId={state.attemptId} />
          )}
          {/* 채점과 다음 질문 — 칸의 바닥에 붙어 있어, 의견이 와도 자리가 움직이지 않는다 */}
          <div className={styles.actions}>
            {state.answerResult?.saved && (
              <div role="group" aria-label="스스로 채점" className={styles.grades}>
                {GRADE_CHOICES.map(({ grade, label }) => {
                  const chosen = state.grade === grade;
                  return (
                    <button key={grade} type="button" className={`${button.secondary} ${styles.gradeButton}`} aria-pressed={chosen}
                            disabled={(phase === "graded" && !chosen) || notice?.kind === "records_not_continuable"}
                            onClick={() => dispatch({ type: "grade_requested", grade })}>
                      {label}{chosen && <span aria-hidden="true">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
            <button ref={nextButtonRef} type="button" className={`${button.primary} ${styles.next}`} disabled={phase === "submitting" || phase === "grading"}
                    onClick={goNext}>다음 질문</button>
          </div>
        </>
      )}
    </>,
  );
}

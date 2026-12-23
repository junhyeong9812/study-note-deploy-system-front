"use client";
import { useEffect, useId, useRef, useState } from "react";
import Markdown from "@/features/wiki/ui/Markdown";
import { browserQuizApi } from "@/features/quiz/lib/browserQuizApi";
import {
  currentQuestion, quizTransition, runQuizEffect, startQuiz,
  type Grade, type NotSavedReason, type QuizEffect, type QuizEvent, type QuizFlowDeps, type QuizNotice, type QuizState,
} from "@/features/quiz/lib/quizFlow";
import QuizOpinion from "./QuizOpinion";
import { useQuizRecordReport } from "./QuizRecordContext";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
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
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const finishedRef = useRef<HTMLParagraphElement>(null);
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
    runEffects(flow, step.effects);
    return () => { if (flowRef.current === flow) flowRef.current = null; };
  }, [topic]);

  const correctAnswer = state.answerResult?.correctAnswer ?? null;

  // 이 주제의 기록이 있는지 주제 화면에 알린다(질문 칸의 안내 글자) — 주제가 바뀐 직후 앞 주제의 상태로는 알리지 않는다.
  // 기록을 지우면(푸터) 받아 둔 질문 목록의 "답함"과 그때 보던 답은 더 기록이 아니다 — 지운 뒤에 낸 답부터 다시 센다
  const reportQuizRecord = useQuizRecordReport();
  const [recordsDeleted, setRecordsDeleted] = useState<{ topic: string; attemptId: string | null } | null>(null);
  useEffect(() => {
    const forget = () => setRecordsDeleted({ topic: stateRef.current.topic, attemptId: stateRef.current.attemptId });
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, forget);
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, forget);
  }, []);
  const deletedHere = recordsDeleted !== null && recordsDeleted.topic === state.topic;
  const savedHere = state.answerResult?.saved === true && !(deletedHere && recordsDeleted.attemptId === state.attemptId);
  const answeredBefore = !deletedHere && state.questions.some((question) => question.status?.answered === true);
  const hasQuizRecord = state.topic === topic && (savedHere || answeredBefore);
  useEffect(() => {
    reportQuizRecord?.(hasQuizRecord);
  }, [hasQuizRecord, reportQuizRecord]);

  useEffect(() => {
    if (correctAnswer !== null) correctAnswerHeadingRef.current?.focus();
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
    if (state.answerResult !== null && focusLost) nextButtonRef.current?.focus();
  }, [state]);

  const goNext = () => {
    focusAfterNext.current = true;
    dispatch({ type: "next_requested" });
  };

  const { phase, notice } = state;
  const question = currentQuestion(state);
  const alert = notice && <p role="alert" className={styles.notice}>{noticeText(notice, phase)}</p>;

  if (phase === "no_quiz") return <p className={styles.quiet}>이 주제에는 퀴즈가 없습니다.</p>;
  if (phase === "finished") {
    return (
      <p ref={finishedRef} tabIndex={-1} className={styles.quiet}>
        {total === 0 ? "지금 풀 질문이 없습니다 — 복습일이 되면 다시 나옵니다." : "다 풀었습니다. 복습일이 되면 다시 나옵니다."}
      </p>
    );
  }
  if (phase === "load_failed") {
    return (
      <div className={styles.panel}>
        {alert}
        <button type="button" className={styles.button} onClick={() => dispatch({ type: "reload_requested" })}>다시 불러오기</button>
      </div>
    );
  }
  if (question === null) {
    return <div className={styles.panel}>{alert}<p role="status" className={styles.quiet}>불러오는 중…</p></div>;
  }

  // 정답을 보는 때 — 답을 낸 응답이 온 뒤(정답을 다시 받는 중 포함). 그 전에는 정답 글이 DOM 에 없다.
  const reviewing = state.answerResult !== null;
  const position = total === null ? null : total - state.turn.length + 1;
  // 질문이 바뀌어 다시 부르는 동안은 쓴 답을 남긴 채 기다린다
  const answerLocked = phase !== "answering";

  return (
    <div className={styles.panel}>
      {position !== null && <p className={styles.position}>{position} / {total}</p>}
      {state.progress === "unavailable" && <p className={styles.quiet}>기록을 불러올 수 없습니다 — 이번에 푼 것도 저장되지 않을 수 있습니다.</p>}
      <div className={styles.question}>
        <Markdown markdown={question.text} docPath={`${state.topic}/1-question.md`} linksInNewTab />
      </div>
      {phase === "loading" && <p role="status" className={styles.quiet}>불러오는 중…</p>}

      {!reviewing && (
        <>
          {alert}
          <label htmlFor={answerBoxId} className={styles.label}>답</label>
          <textarea id={answerBoxId} ref={answerBoxRef} className={styles.answerBox} rows={5}
                    value={state.draft} readOnly={answerLocked}
                    onChange={(event) => dispatch({ type: "answer_changed", text: event.target.value })} />
          <button type="button" className={styles.button} disabled={answerLocked}
                  onClick={() => dispatch({ type: "submit_requested" })}>
            답 내기
          </button>
        </>
      )}

      {reviewing && (
        <>
          <section aria-label="내 답" className={styles.myAnswer}>
            <p className={styles.label}>내 답</p>
            <p className={styles.myAnswerText}>{state.draft}</p>
          </section>
          {alert}
          {notice?.kind === "correct_answer_unavailable" && (
            <button type="button" className={styles.button} disabled={phase === "submitting"}
                    onClick={() => dispatch({ type: "correct_answer_retry_requested" })}>다시 시도</button>
          )}
          {correctAnswer && (
            <section aria-labelledby={correctAnswerHeadingId} className={styles.correctAnswer}>
              <h3 id={correctAnswerHeadingId} ref={correctAnswerHeadingRef} tabIndex={-1} className={styles.label}>정답</h3>
              <p className={styles.correctAnswerTitle}>{correctAnswer.title}</p>
              <Markdown markdown={correctAnswer.text} docPath={`${state.topic}/3-answer.md`} />
            </section>
          )}
          {state.answerResult?.saved && (
            <div role="group" aria-label="스스로 채점" className={styles.grades}>
              {GRADE_CHOICES.map(({ grade, label }) => {
                const chosen = state.grade === grade;
                return (
                  <button key={grade} type="button" className={styles.gradeButton} aria-pressed={chosen}
                          disabled={(phase === "graded" && !chosen) || notice?.kind === "records_not_continuable"}
                          onClick={() => dispatch({ type: "grade_requested", grade })}>
                    {chosen && <span aria-hidden="true">✓ </span>}{label}
                  </button>
                );
              })}
            </div>
          )}
          <button ref={nextButtonRef} type="button" className={styles.button} disabled={phase === "submitting" || phase === "grading"}
                  onClick={goNext}>다음 질문</button>
          {/* 의견은 단추들 아래 — 늦게 와도 단추의 자리가 움직이지 않는다. 저장된 답 · 보인 정답에만 청한다(질문마다 새로) */}
          {state.answerResult?.saved && correctAnswer && state.attemptId !== null && (
            <QuizOpinion key={state.attemptId} attemptId={state.attemptId} />
          )}
        </>
      )}
    </div>
  );
}

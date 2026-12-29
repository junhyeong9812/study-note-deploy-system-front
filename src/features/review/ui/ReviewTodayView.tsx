"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { STAGE_WORDS, reviewTodayOf, type ReviewItem, type ReviewTodayData } from "@/features/review/lib/reviewToday";
import { keptOrder, keyOf, reviewCells, reviewItemName, type ReviewCell } from "@/features/review/lib/reviewCells";
import { announceReviewTodayChanged } from "@/features/review/lib/reviewTodayCount";
import {
  codePointLength, hasForbiddenCharacter, lengthWithoutSpaces, type StudyGrade, type StudyQuizQuestion, type StudySuggestion,
} from "@/features/study/lib/studyTopic";
import { LOGIN_REQUIRED, suggestionRefusalOf } from "@/features/study/lib/suggestionRefusal";
import { isLoggedOut, useLatestAccount } from "@/shared/lib/account";
import { RECORD_FULL, RECORD_FULL_NOTICE } from "@/shared/lib/recordFull";
import {
  ConfirmForm, GRADE_WORDS, GiveUp, QuestionText, useAttemptId, type ConfirmActions, type SubmitOutcome,
} from "@/features/study/ui/StudyRetrieval";
import button from "@/shared/ui/button.module.css";
import NumberCell from "@/shared/ui/NumberCell";
import { isFocusLost, mayTakeFocus } from "@/shared/ui/mayTakeFocus";
import { useRecordDeletions } from "@/shared/ui/useRecordDeletions";
import pageTitle from "@/shared/ui/pageTitle.module.css";
import styles from "@/features/study/ui/StudyTopicView.module.css";
import review from "./ReviewTodayView.module.css";

/** 오늘의 복습 화면(`/review`) — 문제 하나씩. `initialData` 는 서버가 받은 오늘의 복습(상태로 거른 것) · 받지 못했으면 null.
 *  화면은 받은 목록으로 서고, 낸 뒤에는 응답(오늘의 복습 꼴)으로 다시 그린다(스스로 다음 상태를 짐작하지 않는다).
 *  backend 는 끝낸(DONE) 항목을 목록의 끝으로 옮기므로 지금 문제는 차례가 아니라 (주제 · 질문)으로 따라간다.
 *  확정 칸 · 포기는 단계 학습(3b)의 칸을 그대로 쓴다 — 요청만 복습의 경로(`/api/review/*`)로 보낸다. */
export interface ReviewTodayViewProps {
  initialData: ReviewTodayData | null;
}

/** 답의 상한(코드 포인트 — backend 의 입력 검사와 같은 값) */
const ANSWER_MAX_LENGTH = 4_000;
/** 받으면 목록을 다시 받는 409 — 지금 목록과 서버의 판정이 어긋났다(바꾼 질문 · 판 · 오늘 목록 · 대기 시도 · 지운 방문자) */
const RELOAD_CODES = ["variant_changed", "question_changed", "not_in_today", "pending_attempt", "not_current"];

const NOTICE = {
  answerSaved: "답을 저장했습니다.",
  confirmAnswerSaved: "답을 저장했습니다 — 정답의 요소마다 내 답에 있는지 골라 확정해 주세요.",
  gaveUp: "포기했습니다 — 정답을 보이고 틀림으로 남깁니다.",
  // give_up_only 의 포기 — 옛 판의 결과는 목록에서 빠질 수 있다(고침 3 의 2)
  gaveUpChanged: "내용이 바뀐 문제라 틀림으로 남겼습니다 — 정답은 위키에서 볼 수 있습니다.",
  already: "이미 낸 기록이 있어 처음 낸 것을 보입니다.",
  deleted: "기록을 지워 지금 목록을 다시 불러왔습니다.",
  reloaded: "오늘의 복습이 바뀌어 지금 목록을 다시 불러왔습니다.",
  dailyLimit: "오늘 낼 수 있는 수를 다 썼습니다 — 내일 이어 가세요.",
  invalid: "이 글은 받을 수 없습니다 — 길이를 확인해 주세요.",
  retryLater: "저장하지 못했습니다 — 잠시 뒤 다시 내 주세요.",
  contentChanged: "정리 글이 바뀌어 이 답을 확정할 수 없습니다 — 포기하고 정답을 보면 이 문제를 끝냅니다.",
  suggestionWaiting: "Claude 가 내 답을 살피는 중입니다 — 기다리는 동안 먼저 골라도 됩니다.",
  suggestionFilled: "Claude 의 제안을 채웠습니다 — 근거 구절을 살펴보고 확정해 주세요.",
} as const;

/** 지금 문제 — 따라가는 (주제 · 질문)이 목록에 있으면 그것, 아니면 끝내지 않은 첫 항목 · 없으면 null(오늘 복습 끝) */
function currentItemOf(data: ReviewTodayData, currentKey: string | null): ReviewItem | null {
  return data.items.find((item) => keyOf(item) === currentKey) ?? data.items.find((item) => item.state !== "DONE") ?? null;
}

/** 확정 칸 · 포기 칸(3b)이 읽는 질문의 꼴 — 그 상태가 가질 칸만 옮긴다(이름은 질문 번호 · 요소 · 제안 · 시도 id) */
function quizQuestionOf(item: ReviewItem): StudyQuizQuestion {
  const base: StudyQuizQuestion = { question: item.question, text: item.text, state: "ANSWER", hints_opened: 0, hint_texts: [] };
  if (item.state !== "CONFIRM" || item.give_up_only === true) return base;
  return {
    ...base, state: "CONFIRM", attempt_id: item.attempt_id, attempt_ordinal: 1, elements: item.elements ?? [],
    ...(item.suggestion !== undefined ? { suggestion: item.suggestion } : {}),
  };
}

/** 저장된 제안을 그 시도(아직 CONFIRM · 제안 없음)에 얹은 새 목록 — 얹을 곳이 없으면(확정 뒤 · 다른 시도) 같은 목록 */
function withSuggestion(data: ReviewTodayData, attemptId: string, suggestion: StudySuggestion): ReviewTodayData {
  let changed = false;
  const items = data.items.map((item) => {
    if (item.state !== "CONFIRM" || item.attempt_id !== attemptId || item.suggestion !== undefined) return item;
    changed = true;
    return { ...item, suggestion };
  });
  return changed ? { ...data, items } : data;
}

/** 답 칸(ANSWER) — 질문 · 내 답 · 답 내기 · 포기(확인 한 번 — 3b 의 칸) */
function ReviewAnswerForm({ item, actions }: { item: ReviewItem; actions: ConfirmActions }) {
  const fieldId = useId();
  const [text, setText] = useState("");
  const answerId = useAttemptId();
  const question = quizQuestionOf(item);
  const ready = lengthWithoutSpaces(text) > 0 && codePointLength(text) <= ANSWER_MAX_LENGTH && !hasForbiddenCharacter(text);
  const submit = async () => {
    if (!ready || actions.saving) return;
    answerId.settle(await actions.submitAnswer({ attempt_id: answerId.idFor(text), question: item.question, answer: text }));
  };
  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle} tabIndex={-1} data-step="ANSWER">복습 — 도움 없이 떠올려 쓰기</h2>
      <QuestionText text={item.text} topic={item.topic} file="1-question.md" />
      <label htmlFor={fieldId} className={styles.label}>내 답</label>
      <textarea id={fieldId} className={styles.textarea} rows={4} value={text} aria-describedby={`${fieldId}-hint`}
                onChange={(event) => setText(event.target.value)} />
      <p id={`${fieldId}-hint`} className={styles.hint}>복습에는 힌트가 없습니다 — 한 번 내면 이 문제의 채점으로 넘어갑니다.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.submit} disabled={!ready || actions.saving} onClick={submit}>답 내기</button>
        <GiveUp question={question} actions={actions} />
      </div>
    </div>
  );
}

/** 풀 수 없게 된 대기 시도(`give_up_only` — 고침 2 의 2) — 질문과 포기 칸(확인 한 번 · 새 시도 id)만 */
function GiveUpOnlyForm({ item, actions }: { item: ReviewItem; actions: ConfirmActions }) {
  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle} tabIndex={-1} data-step="GIVE_UP_ONLY">복습 — 이 답은 더 채점할 수 없습니다</h2>
      <QuestionText text={item.text} topic={item.topic} file="1-question.md" />
      <p className={styles.hint}>정리 글이 바뀌어 이 답을 채점할 수 없습니다 — 넘어가면 틀림으로 남기고 이 문제를 끝냅니다(정답은 위키에서 볼 수 있습니다).</p>
      <div className={styles.actions}>
        <GiveUp question={quizQuestionOf(item)} actions={actions} label="포기하고 넘어가기" />
      </div>
    </div>
  );
}

/** 스스로 채점(GRADE — self 모드) — 정답 글 · 맞음 · 부분 · 틀림 */
function SelfGradeForm({ item, saving, onGrade }: { item: ReviewItem; saving: boolean; onGrade: (grade: StudyGrade) => void }) {
  const myAnswer = item.my_answer;
  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle} tabIndex={-1} data-step="GRADE">채점 — 정답과 견주어 스스로 고르기</h2>
      <QuestionText text={item.text} topic={item.topic} file="1-question.md" />
      {myAnswer !== undefined && (
        <>
          <p className={styles.label}>내 답</p>
          <blockquote className={styles.prediction}>{myAnswer}</blockquote>
        </>
      )}
      <p className={styles.label}>정답</p>
      <blockquote className={styles.prediction}>{item.answer_text}</blockquote>
      <div role="group" aria-label="내 답은" className={styles.actions}>
        {(["CORRECT", "PARTIAL", "WRONG"] as const).map((grade) => (
          <button key={grade} type="button" className={styles.verdict} disabled={saving} onClick={() => onGrade(grade)}>{GRADE_WORDS[grade]}</button>
        ))}
      </div>
    </div>
  );
}

/** 결과의 다음 복습 줄 — 익힘이면 날짜 없이 · 날짜를 모르면 그리지 않는다 */
function NextReviewLine({ item }: { item: ReviewItem }) {
  if (item.stage === "MASTERED") return <p className={styles.record}>익힘 — 복습 끝</p>;
  if (item.next_review_on === undefined || item.next_review_on === null) return null;
  const stage = item.stage !== null ? STAGE_WORDS[item.stage] : undefined;
  return <p className={styles.record}>다음 복습: {item.next_review_on}{stage !== undefined ? ` (${stage})` : ""}</p>;
}

/** 왼쪽의 "오늘 복습할 것"(넓은 화면에서만 — css) — 보이기만 한다: 문제는 차례대로 하나씩 푼다. 아직 풀지 않은 문제의 질문은 싣지 않는다 */
function TodayList({ cells }: { cells: ReviewCell[] }) {
  return (
    <aside aria-label="오늘 복습할 것" className={review.list}>
      <p className={review.listTitle}>오늘 복습할 것</p>
      <ol>
        {cells.map(({ item, current, state, word }, index) => (
          <li key={keyOf(item)} aria-current={current ? "step" : undefined}>
            <NumberCell state={state} number={index + 1} silent />
            <div>
              <p className={review.itemName}>{reviewItemName(item)}</p>
              <p className={review.itemNote}>{word}{item.state === "DONE" && item.next_review_on ? ` · 다음 복습 ${item.next_review_on.slice(5)}` : ""}</p>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

/** 오늘 끝낸 것의 결과 — 모두 끝낸 뒤 */
function TodayResults({ cells }: { cells: ReviewCell[] }) {
  return (
    <ol aria-label="오늘의 결과" className={review.results}>
      {cells.map(({ item, state, word }, index) => (
        <li key={keyOf(item)}>
          <NumberCell state={state} number={index + 1} silent />
          <div>
            <p className={review.itemName}>{word} — {reviewItemName(item)}</p>
            <QuestionText text={item.text} topic={item.topic} file="1-question.md" />
            <NextReviewLine item={item} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 결과(DONE) — 채점 · 다음 복습 · 내 답 · 정답 글 · 바꾼 질문의 답 · 다음 문제 */
function ReviewResult({ item, onNext }: { item: ReviewItem; onNext: () => void }) {
  const myAnswer = item.my_answer;
  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle} tabIndex={-1} data-step="DONE">결과 — {item.grade ? GRADE_WORDS[item.grade] : ""}</h2>
      <NextReviewLine item={item} />
      <QuestionText text={item.text} topic={item.topic} file="1-question.md" />
      {myAnswer !== undefined && (
        <>
          <p className={styles.label}>내 답</p>
          <blockquote className={styles.prediction}>{myAnswer}</blockquote>
        </>
      )}
      {item.answer_text !== undefined && (
        <>
          <p className={styles.label}>정답</p>
          <blockquote className={styles.prediction}>{item.answer_text}</blockquote>
        </>
      )}
      {item.variant_answer !== undefined && (
        <>
          <p className={styles.label}>바꾼 질문의 답</p>
          <blockquote className={styles.prediction}>{item.variant_answer}</blockquote>
        </>
      )}
      <button type="button" className={styles.submit} onClick={onNext}>다음 문제</button>
    </div>
  );
}

export default function ReviewTodayView({ initialData }: ReviewTodayViewProps) {
  // 받은 목록도 상태로 다시 거른다(쪽이 이미 거른 것 — 같은 규칙을 그리기에서도)
  const [data, setData] = useState<ReviewTodayData | null>(() => (initialData === null ? null : reviewTodayOf(initialData)));
  const dataRef = useRef<ReviewTodayData | null>(data);
  const [order, setOrder] = useState<string[]>(() => (data === null ? [] : keptOrder([], data)));   // 번호의 차례 — 처음 받은 목록의 것
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [submittedHere, setSubmittedHere] = useState(false);   // 이 화면에서 낸 것이 있다 — 목록이 비어도 "오늘 복습 끝"
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);   // 같은 순간에 두 번 눌러도 요청은 하나
  const [contentChangedAttempts, setContentChangedAttempts] = useState<ReadonlySet<string>>(new Set());
  const requestedSuggestions = useRef(new Set<string>());
  const [suggestionRefusals, setSuggestionRefusals] = useState<Readonly<Record<string, string>>>({});
  const noteRefusal = useCallback((attemptId: string, refusal: string) =>
    setSuggestionRefusals((current) => (current[attemptId] === refusal ? current : { ...current, [attemptId]: refusal })), []);
  const account = useLatestAccount();
  // 낸 뒤 · 다음 문제로 간 뒤 초점 — 그린 뒤에 지금 칸의 제목으로
  const [focusRequest, setFocusRequest] = useState({ count: 0, onlyWhenLost: false });
  const requestFocus = useCallback((onlyWhenLost = false) => setFocusRequest(({ count }) => ({ count: count + 1, onlyWhenLost })), []);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusRequest.count === 0 || (focusRequest.onlyWhenLost && !isFocusLost()) || !mayTakeFocus(mainRef.current)) return;
    mainRef.current?.querySelector<HTMLElement>("[data-step]")?.focus();
  }, [focusRequest]);

  // 푸터에서 기록을 지우면 지금 목록을 바로 다시 받는다. 그 전에 보낸 요청의 응답(성공 · 실패 · 제안 · 옛 목록)은 상태에 쓰지 않는다
  const deletionsRef = useRecordDeletions(() => {
    if (dataRef.current === null) return;   // 보이는 기록이 없다
    savingRef.current = true;   // 다시 받는 동안만 — 보내 둔 요청이 잡고 있던 것도 여기서 넘겨받는다
    setSaving(true);
    setSubmittedHere(false);
    setContentChangedAttempts(new Set());
    requestedSuggestions.current = new Set();
    void reloadAfterDeletion();
  });

  const showData = useCallback((next: ReviewTodayData) => {
    dataRef.current = next;
    setData(next);
    setOrder((current) => keptOrder(current, next));
  }, []);

  /** 지금 목록 — 받지 못했으면 null · 받는 사이에 기록을 지웠으면 "stale" */
  const loadToday = useCallback(async (): Promise<ReviewTodayData | null | "stale"> => {
    const deletionsWhenSent = deletionsRef.current;
    let next: ReviewTodayData | null = null;
    try {
      const response = await fetch("/api/review/today", { cache: "no-store" });
      const envelope = await response.json().catch(() => null);
      if (response.ok && envelope?.success === true) next = reviewTodayOf(envelope.data);
    } catch {
      // 닿지 못함
    }
    return deletionsWhenSent === deletionsRef.current ? next : "stale";
  }, [deletionsRef]);

  /** 409 — 지금 목록과 서버가 어긋났다. 목록을 다시 받아 끝내지 않은 첫 문제부터 */
  const reload = useCallback(async () => {
    const next = await loadToday();
    if (next === "stale") return;
    if (next === null) {
      setNotice(NOTICE.retryLater);
      return;
    }
    showData(next);
    announceReviewTodayChanged(next);   // 머리띠의 "복습 N" — 이 목록의 수로
    setCurrentKey(null);
    setNotice(NOTICE.reloaded);
    requestFocus();
  }, [loadToday, requestFocus, showData]);

  /** 기록을 지운 뒤 — 번호도 새로 매기고, 쓰던 답이 있는 문제가 남아 있으면 그 문제에 머문다. 받지 못하면 지운 기록을 그리지 않는다(실패 안내).
   *  초점은 푸터의 단추에 있다 — 떨어졌을 때만 옮긴다 */
  async function reloadAfterDeletion() {
    const next = await loadToday();
    if (next === "stale") return;   // 또 지웠다 — 그때의 다시 받기가 맡는다
    const working = dataRef.current === null ? null : currentItemOf(dataRef.current, currentKey);
    dataRef.current = next;
    setData(next);
    if (next !== null) {
      setOrder(keptOrder([], next));
      setCurrentKey(working !== null && next.items.some((item) => keyOf(item) === keyOf(working) && item.state !== "DONE") ? keyOf(working) : null);
      setNotice(NOTICE.deleted);
      announceReviewTodayChanged(next);
    }
    savingRef.current = false;
    setSaving(false);
    requestFocus(true);
  }

  /** 답 · 포기 · 확정 · 스스로 채점을 낸다 — 성공이면 응답의 목록으로 다시 그리고 그 문제를 따라간다(끝났으면 결과를 보인다).
   *  실패면 알림만(쓴 글은 칸에 남는다) · 목록이 어긋난 409 는 목록을 다시 받는다 · 확정의 content_changed 는 그 확정 칸에 포기의 길 */
  const submit = useCallback(async (item: ReviewItem, path: string, body: Record<string, unknown>, savedNotice: string): Promise<SubmitOutcome> => {
    if (savingRef.current) return "failed";
    savingRef.current = true;
    setSaving(true);
    const deletionsWhenSent = deletionsRef.current;
    const isStale = () => deletionsWhenSent !== deletionsRef.current;   // 이미 지운 기록 — 지운 때 다시 받았다
    try {
      let response: Response;
      try {
        response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      } catch {
        if (!isStale()) setNotice(NOTICE.retryLater);
        return "failed";
      }
      const envelope = await response.json().catch(() => null);
      if (isStale()) return "failed";
      if (response.ok && envelope?.success === true) {
        const next = reviewTodayOf(envelope.data);
        if (next === null) {   // 저장은 되었을 수 있다 — 지금 목록을 다시 받는다
          await reload();
          return "saved";
        }
        showData(next);
        announceReviewTodayChanged(next);   // 머리띠의 "복습 N" — 이 목록의 수로
        setSubmittedHere(true);
        setCurrentKey(keyOf(item));
        setNotice(next.already === true ? NOTICE.already : savedNotice);
        requestFocus();
        return "saved";
      }
      const code = typeof envelope?.error?.code === "string" ? envelope.error.code : "";
      if (response.status === 409 && RELOAD_CODES.includes(code)) {
        await reload();
        return "failed";
      }
      if (response.status === 409 && code === "content_changed") {
        setNotice(NOTICE.contentChanged);
        return "content_changed";
      }
      if (code === "daily_limit") setNotice(NOTICE.dailyLimit);
      else if (code === "invalid_request") setNotice(NOTICE.invalid);
      else if (code === RECORD_FULL) setNotice(RECORD_FULL_NOTICE);
      else setNotice(NOTICE.retryLater);
      return code === "id_taken" ? "id_taken" : "failed";
    } finally {
      if (!isStale()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }, [deletionsRef, reload, showData]);

  /** 채점 제안을 청한다(시도마다 한 번) — 오면 그 시도가 아직 확정 전일 때만 얹는다. 로그인하지 않은 것을 알면 청하지 않는다.
   *  실패(403 · 409 · 429 · 503 · 닿지 못함 · 꼴이 틀림 · manual)면 까닭을 그 확정 칸에 보이고 직접 고르기 — 저절로 다시 청하지 않는다 */
  const requestSuggestion = useCallback(async (_question: string, attemptId: string) => {
    if (isLoggedOut(account)) {
      noteRefusal(attemptId, LOGIN_REQUIRED);
      return;
    }
    if (requestedSuggestions.current.has(attemptId)) return;
    requestedSuggestions.current.add(attemptId);
    setNotice(NOTICE.suggestionWaiting);
    let suggestion: StudySuggestion = { manual: true };
    let refusal = "";
    const deletionsWhenSent = deletionsRef.current;
    try {
      const response = await fetch("/api/review/suggestions", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attempt_id: attemptId }),
      });
      const envelope = await response.json().catch(() => null);
      if (!response.ok) refusal = await suggestionRefusalOf(response.status, envelope, account);
      const next = response.ok && envelope?.success === true ? reviewTodayOf(envelope.data) : null;
      const found = next?.items.find((item) => item.attempt_id === attemptId);
      if (found?.state === "CONFIRM" && found.suggestion !== undefined) suggestion = found.suggestion;
    } catch {
      // 닿지 못함 — 직접 고르기
    }
    if (deletionsWhenSent !== deletionsRef.current) return;   // 이미 지운 시도의 제안
    const current = dataRef.current;
    if (current === null) return;
    const merged = withSuggestion(current, attemptId, suggestion);
    if (merged === current) return;
    showData(merged);
    if (suggestion.manual) {
      noteRefusal(attemptId, refusal);
      setNotice((current) => (current === NOTICE.suggestionWaiting ? "" : current));   // 까닭은 확정 칸이 알린다 — 여기서 되풀이하지 않는다
    } else setNotice(NOTICE.suggestionFilled);
  }, [account, noteRefusal, deletionsRef, showData]);

  const goNext = () => {
    setCurrentKey(null);
    setNotice("");
    requestFocus();
  };

  if (data === null || data.progress === "unavailable") {
    return (
      <main ref={mainRef} className={`${styles.page} ${review.page}`}>
        <div className={pageTitle.head}><h1 className={pageTitle.title}>오늘의 복습</h1></div>
        <p tabIndex={-1} data-step="UNAVAILABLE" className={`${styles.notice} ${review.afterHead}`}>오늘의 복습을 불러오지 못했습니다 — 잠시 뒤 다시 와 주세요.</p>
      </main>
    );
  }

  const item = currentItemOf(data, currentKey);
  const total = data.items.length;
  const done = data.items.filter((candidate) => candidate.state === "DONE").length;
  const cells = reviewCells(data, order, item === null ? null : keyOf(item));
  const actions: ConfirmActions | null = item === null ? null : {
    topic: item.topic, saving, contentChangedAttempts, requestSuggestion, suggestionRefusals,
    // 내 답은 응답의 my_answer(고침 4 의 2) — 없으면 칸이 없다
    submittedAnswers: item.my_answer !== undefined ? { [item.question]: item.my_answer } : {},
    submitAnswer: async (body) => {
      const target = { topic: item.topic, question: item.question, question_hash: item.question_hash, variant: item.variant };
      if (body.give_up === true) {
        // 판이 바뀐 대기 시도(give_up_only · 확정이 content_changed 였던 시도)의 포기 — 옛 판의 결과는 목록에서 빠질 수 있다(고침 3 의 2)
        const contentChanged = item.give_up_only === true || (item.attempt_id !== undefined && contentChangedAttempts.has(item.attempt_id));
        return submit(item, "/api/review/give-ups", { attempt_id: body.attempt_id, ...target },
          contentChanged ? NOTICE.gaveUpChanged : NOTICE.gaveUp);
      }
      return submit(item, "/api/review/answers", { attempt_id: body.attempt_id, ...target, answer: body.answer ?? "" },
        item.mode === "elements" ? NOTICE.confirmAnswerSaved : NOTICE.answerSaved);
    },
    confirm: async (_question, body) => {
      const outcome = await submit(item, "/api/review/confirmations", body, "확정했습니다.");
      if (outcome === "content_changed") setContentChangedAttempts((current) => new Set(current).add(body.attempt_id));
      return outcome;
    },
  };
  const grade = (chosen: StudyGrade) => {
    if (item?.attempt_id === undefined) return;
    void submit(item, "/api/review/grades", { attempt_id: item.attempt_id, grade: chosen }, `채점했습니다 — ${GRADE_WORDS[chosen]}.`);
  };

  return (
    <main ref={mainRef} className={`${styles.page} ${review.page}`} data-listed={total > 0 ? "" : undefined}>
      {total > 0 && <TodayList cells={cells} />}
      <div className={review.work}>
        <div className={pageTitle.head}>
          <h1 className={pageTitle.title}>오늘의 복습</h1>
          {total > 0 && (
            <div className={review.progress}>
              <p className={review.cells}>
                {cells.map(({ item: listed, state, word }, index) => <NumberCell key={keyOf(listed)} state={state} number={index + 1} word={word} />)}
              </p>
              <p className={review.count}>오늘 {done} / {total}</p>
            </div>
          )}
        </div>
        <div className={review.notes}>
          {data.remaining > 0 && (
            <p className={styles.hint}>하루 상한 {data.cap}개까지 — 남은 {data.remaining}개는 내일로 미뤘습니다.</p>
          )}
          {data.truncated && <p className={styles.hint}>기록이 많아 최근 기록만으로 계산했습니다.</p>}
          <p role="status" tabIndex={-1} className={styles.status}>{notice}</p>
        </div>
        {item === null || actions === null ? (
          <div className={styles.step}>
            <p className={review.end} tabIndex={-1} data-step="END">
              {total === 0 && !submittedHere ? "오늘 복습할 것이 없습니다."
                : data.remaining > 0 ? `오늘 복습 끝 — 오늘 몫을 마쳤습니다. 남은 ${data.remaining}개는 내일 이어집니다.`
                  : data.truncated ? "오늘 복습 끝 — 오늘 몫을 마쳤습니다. 남은 것은 내일 이어집니다."
                    : "오늘 복습 끝 — 오늘 할 복습을 모두 마쳤습니다."}
            </p>
            {total > 0 && <TodayResults cells={cells} />}
            <p><Link href="/" className={button.secondary}>처음 화면으로 가기</Link></p>
          </div>
        ) : (
          <section aria-label={`복습 문제: ${item.topic}`} className={styles.section}>
            <p className={review.place}>{item.topic} · {item.question}</p>
            {item.give_up_only === true && <GiveUpOnlyForm key={`${keyOf(item)}\n${item.attempt_id}`} item={item} actions={actions} />}
            {item.state === "ANSWER" && <ReviewAnswerForm key={`${keyOf(item)}\n${item.variant}`} item={item} actions={actions} />}
            {item.state === "CONFIRM" && item.give_up_only !== true && <ConfirmForm key={item.attempt_id} question={quizQuestionOf(item)} actions={actions} />}
            {item.state === "GRADE" && item.give_up_only !== true && <SelfGradeForm item={item} saving={saving} onGrade={grade} />}
            {item.state === "DONE" && <ReviewResult item={item} onNext={goNext} />}
          </section>
        )}
      </div>
    </main>
  );
}

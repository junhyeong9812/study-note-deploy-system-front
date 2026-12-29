"use client";
import { forgetAbsentLearningHistory } from "@/features/learning/lib/learningHistoryCache";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import type { ChatTargetSection } from "@/features/quiz/ui/SectionedSummary";
import { INTRO_SECTION_ID } from "@/features/quiz/lib/summarySections";
import {
  codePointLength, hasForbiddenCharacter, hasLineBreak, isClosedSection, isRetrieving, lengthWithoutSpaces, studyTopicOf,
  type StudyContrastVerdict, type StudyQuizQuestion, type StudySection, type StudySuggestion, type StudyTopicData,
} from "@/features/study/lib/studyTopic";
import {
  CONNECT_STEP, GRADE_WORDS, IntegrationPanel, QuestionText, QuizList, StageProgress, questionStep, type QuizActions, type SubmitOutcome,
} from "./StudyRetrieval";
import { LOGIN_REQUIRED, suggestionRefusalOf } from "@/features/study/lib/suggestionRefusal";
import { isLoggedOut, useLatestAccount } from "@/shared/lib/account";
import { RECORD_FULL, RECORD_FULL_NOTICE } from "@/shared/lib/recordFull";
import { sectionCell, workingSection } from "@/features/study/lib/sectionCells";
import { nameWithoutNumber } from "@/features/learning/lib/topicCell";
import NumberCell, { type NumberCellState } from "@/shared/ui/NumberCell";
import { isFocusLost, mayTakeFocus } from "@/shared/ui/mayTakeFocus";
import { useRecordDeletions } from "@/shared/ui/useRecordDeletions";
import { useCompact } from "@/shared/ui/useCompact";
import { useSheet } from "@/shared/ui/useSheet";
import StudyDock, { type StudySheet } from "./StudyDock";
import styles from "./StudyTopicView.module.css";
import layout from "./StudyTopicLayout.module.css";

/** 단계 학습 화면(`/study/<주제>`) — 절마다 예측 → 대조 → 인출(3b) · 모든 절 뒤 통합. 화면은 `initialData` 로 서고, 낸 뒤에는 응답의 주제 상태로 다시 그린다
 *  (스스로 다음 상태를 짐작하지 않는다). 받은 상태는 쪽과 같은 규칙(`studyTopicOf`)으로 닫힌 절을 거른다.
 *  `initialData` 는 서버가 받은 주제 상태(닫힌 절의 제목 · 글을 걸러 낸 것) · 받지 못했으면 null. */
export interface StudyTopicViewProps {
  topic: string;
  initialData: StudyTopicData | null;
}

/** 예측의 하한 — 유니코드 공백(White_Space — `studyTopic.ts`)을 뺀 코드 포인트 수 */
const PREDICTION_MIN_LENGTH = 10;
/** 예측 · 대조의 설명의 상한(코드 포인트) — backend 의 입력 검사와 같은 값(넘으면 422) */
const PREDICTION_MAX_LENGTH = 4_000;
const EXPLANATION_MAX_LENGTH = 1_000;

const VERDICTS: { verdict: StudyContrastVerdict; text: string }[] = [
  { verdict: "SAME", text: "같았다" },
  { verdict: "SAME_DIRECTION", text: "방향은 같았다" },
  { verdict: "DIFFERENT", text: "달랐다" },
];
const verdictText = (verdict: StudyContrastVerdict) => VERDICTS.find((entry) => entry.verdict === verdict)?.text ?? verdict;


const NOTICE = {
  predictionSaved: "예측을 저장했습니다 — 절의 글이 열렸습니다. 읽고 내 예측과 견주어 보세요.",
  contrastSaved: "대조를 저장했습니다.",
  already: "이미 낸 기록이 있어 처음 낸 것을 보입니다.",
  deleted: "기록을 지워 지금 상태를 다시 불러왔습니다.",
  reloaded: "다른 곳에서 진행이 바뀌어 지금 상태를 다시 불러왔습니다.",
  dailyLimit: "오늘 낼 수 있는 수를 다 썼습니다 — 내일 이어 가세요.",
  invalid: "이 글은 받을 수 없습니다 — 길이와 줄바꿈을 확인해 주세요.",
  retryLater: "저장하지 못했습니다 — 잠시 뒤 다시 내 주세요.",
  hintOpened: "힌트를 열었습니다.",
  answerSaved: "답을 저장했습니다 — 정답의 요소마다 내 답에 있는지 골라 확정해 주세요.",
  gaveUp: "포기했습니다 — 정답을 보이고 틀림으로 남깁니다.",
  connectionSaved: "연결 쓰기를 저장했습니다.",
  suggestionWaiting: "Claude 가 내 답을 살피는 중입니다 — 기다리는 동안 먼저 골라도 됩니다.",
  suggestionFilled: "Claude 의 제안을 채웠습니다 — 근거 구절을 살펴보고 확정해 주세요.",
  reviewPending: "오늘 복습할 것이 남아 새 절을 열 수 없습니다 — 복습을 먼저 끝내 주세요. 쓰던 예측은 칸에 남겨 둡니다.",
} as const;

/** 초점을 줄 곳 — 열린 절의 제목 · 지금 할 일의 단계 제목(`data-step` — PREDICT · CONTRAST · `<질문>:ANSWER|CONFIRM|RESULT` · CONNECT) · 알림 줄 */
type FocusTarget = { sectionId: string } | { step: string } | "status";

/** 인출 중인 첫 질문 */
const workingQuestionOf = (quiz: StudyQuizQuestion[] | undefined) =>
  quiz?.find((question) => question.state === "ANSWER" || question.state === "CONFIRM" || question.state === "RETRY");

/** 새 상태에서 초점을 줄 곳 — 방금 예측해 열린 절(`openedSectionId`)이 열려 있으면 그 절의 제목,
 *  아니면 지금 할 일(열린 범위의 끝 — PREDICT · CONTRAST 절 · 퀴즈가 남은 절의 질문 · 통합)의 단계 제목, 할 일이 없으면 알림 줄 */
function focusTargetOf(data: StudyTopicData, openedSectionId?: string): FocusTarget {
  if (openedSectionId !== undefined && data.sections.some((section) => section.id === openedSectionId && !isClosedSection(section))) {
    return { sectionId: openedSectionId };
  }
  for (const section of data.sections) {
    if (section.state === "PREDICT" || section.state === "CONTRAST") return { step: section.state };
    const question = section.state === "QUIZ" ? workingQuestionOf(section.quiz) : undefined;
    if (question) return { step: questionStep(question) };
  }
  const integration = data.integration;
  if (integration?.state === "CONNECT") return { step: CONNECT_STEP };
  const question = integration?.state === "QUIZ" ? workingQuestionOf(integration.quiz) : undefined;
  return question ? { step: questionStep(question) } : "status";
}

/** 주제 상태의 모든 퀴즈(절마다 · 통합) */
const quizzesOf = (data: StudyTopicData): StudyQuizQuestion[][] =>
  [...data.sections.map((section) => section.quiz ?? []), data.integration?.quiz ?? []];

/** 이름으로 질문을 찾는다(이름은 주제 안에서 하나뿐) — 그 질문이 든 퀴즈도 */
function findQuestion(data: StudyTopicData, name: string): { question: StudyQuizQuestion; quiz: StudyQuizQuestion[] } | null {
  for (const quiz of quizzesOf(data)) {
    const question = quiz.find((candidate) => candidate.question === name);
    if (question) return { question, quiz };
  }
  return null;
}

/** 질문에 낸 뒤 초점 — 그 질문의 새 단계 제목. 끝났고(DONE) 그 퀴즈에 남은 질문이 없으면 다음 할 일 */
function questionFocusOf(data: StudyTopicData, name: string): FocusTarget {
  const found = findQuestion(data, name);
  if (found === null) return focusTargetOf(data);
  if (found.question.state === "DONE" && !isRetrieving(found.quiz)) return focusTargetOf(data);
  return { step: questionStep(found.question) };
}

/** 저장된 제안을 그 시도(아직 CONFIRM · 제안 없음)에 얹은 새 상태 — 얹을 곳이 없으면(확정 뒤 · 다른 시도) 같은 상태를 돌려준다 */
function withSuggestion(data: StudyTopicData, name: string, attemptId: string, suggestion: StudySuggestion): StudyTopicData {
  let changed = false;
  const apply = (quiz: StudyQuizQuestion[]) => quiz.map((question) => {
    if (question.question !== name || question.state !== "CONFIRM" || question.attempt_id !== attemptId || question.suggestion !== undefined) return question;
    changed = true;
    return { ...question, suggestion };
  });
  const sections = data.sections.map((section) => (section.quiz ? { ...section, quiz: apply(section.quiz) } : section));
  const integration = data.integration ? { ...data.integration, quiz: apply(data.integration.quiz) } : undefined;
  return changed ? { ...data, sections, ...(integration ? { integration } : {}) } : data;
}

/** 목차 — 열린 절은 제목의 링크, 제목을 받지 못한 절은 "절 N". 넓은 화면은 왼쪽 열에 늘 펴 있고(css), 좁은 화면은 아래 막대가 여는 시트다.
 *  처음은 접힘 — 서버의 HTML 부터 같다. 머리말은 넣지 않는다 */
function StudyContents({ topicName, data, open, onToggle }: { topicName: string; data: StudyTopicData; open: boolean; onToggle: () => void }) {
  const listId = useId();
  const rows = data.sections.filter((section) => section.id !== INTRO_SECTION_ID).map((section) => ({ section, ...sectionCell(section, data) }));
  const legend = new Map<string, NumberCellState>(rows.map(({ word, state }) => [word, state]));
  return (
    <nav aria-label="목차" className={layout.contents}>
      <p className={layout.contentsTitle}>{nameWithoutNumber(topicName)}</p>
      <button type="button" className={layout.contentsToggle} aria-expanded={open} aria-controls={listId} onClick={onToggle}>
        목차{open && <span aria-hidden="true">닫기</span>}
      </button>
      <ul id={listId} hidden={!open}>
        {rows.map(({ section, state, word }) => (
          <li key={section.order} aria-current={state === "now" ? "step" : undefined}>
            <NumberCell state={state} number={section.order} silent />
            {isClosedSection(section) ? `절 ${section.order}`
              : <a href={`#s-${section.id}`} aria-label={`${section.title} (${word})`}>{section.title}</a>}
          </li>
        ))}
      </ul>
      <p className={layout.legend}>{[...legend].map(([word, state]) => <span key={word}><NumberCell state={state} />{word}</span>)}</p>
    </nav>
  );
}

/** 받지 못함 · 학습 콘텐츠 없음의 안내 — 원래 주제 화면으로 가는 링크 */
/** `messageRef` — 보이던 화면이 이것으로 바뀌어 초점이 떨어지면 줄 곳 */
function StudyUnavailable({ topic, message, messageRef }: { topic: string; message: string; messageRef: RefObject<HTMLParagraphElement | null> }) {
  return (
    <main className={`${styles.page} ${layout.unavailable}`}>
      <p ref={messageRef} tabIndex={-1} className={styles.notice}>{message}</p>
      <p><Link href={`/wiki/${topic}`}>주제 화면으로 가기</Link></p>
    </main>
  );
}

/** 지금 절(PREDICT)의 예측 칸 — 읽기 전 질문 · 생각의 실마리(접힘) · 내 예측 · 예측 내기(건너뛰는 길은 없다) */
function PredictionForm({ topic, section, thinkingPrompts, saving, onSubmit }: {
  topic: string; section: StudySection; thinkingPrompts: string[]; saving: boolean;
  onSubmit: (body: Record<string, unknown>) => Promise<SubmitOutcome>;
}) {
  const fieldId = useId();
  const [text, setText] = useState("");
  // 마지막으로 낸 글과 그 id — 실패 뒤 같은 글로 다시 내면 같은 id(backend 가 처음 결과를 돌려준다 — 멱등)
  const attemptRef = useRef<{ text: string; id: string } | null>(null);
  const length = lengthWithoutSpaces(text);
  const ready = length >= PREDICTION_MIN_LENGTH && codePointLength(text) <= PREDICTION_MAX_LENGTH && !hasForbiddenCharacter(text);
  const submit = async () => {
    if (!ready || saving) return;
    if (attemptRef.current?.text !== text) attemptRef.current = { text, id: crypto.randomUUID() };
    const outcome = await onSubmit({ prediction_id: attemptRef.current.id, section_id: section.id, prediction: text });
    if (outcome === "id_taken") attemptRef.current = null;
  };
  return (
    <div className={styles.step}>
      <h3 className={styles.stepTitle} tabIndex={-1} data-step="PREDICT">예측 — 읽기 전에 생각해 보기</h3>
      <QuestionText text={section.pre_reading_question ?? ""} topic={topic} file="4-study.md" />
      <details className={styles.hints}>
        <summary>생각의 실마리</summary>
        <ul>{thinkingPrompts.map((prompt) => <li key={prompt}>{prompt}</li>)}</ul>
      </details>
      <label htmlFor={fieldId} className={styles.label}>내 예측</label>
      <textarea id={fieldId} className={styles.textarea} rows={4} value={text} aria-describedby={`${fieldId}-hint`}
                onChange={(event) => setText(event.target.value)} />
      <p id={`${fieldId}-hint`} className={styles.hint}>
        공백을 뺀 {PREDICTION_MIN_LENGTH}자 이상({length}자) — 틀려도 괜찮습니다. 내면 이 절의 글이 열립니다.
      </p>
      <button type="button" className={styles.submit} disabled={!ready || saving} onClick={submit}>예측 내기</button>
    </div>
  );
}

/** 대조 차례(CONTRAST)의 칸 — 내 예측 · 세 단추(고른 것만 aria-pressed) · "달랐다"면 한 줄 · 대조 내기 */
function ContrastForm({ section, saving, onSubmit }: {
  section: StudySection; saving: boolean;
  onSubmit: (body: Record<string, unknown>) => Promise<SubmitOutcome>;
}) {
  const fieldId = useId();
  const [verdict, setVerdict] = useState<StudyContrastVerdict | null>(null);
  const [explanation, setExplanation] = useState("");
  const attemptRef = useRef<{ key: string; id: string } | null>(null);
  const explained = lengthWithoutSpaces(explanation) > 0 && codePointLength(explanation) <= EXPLANATION_MAX_LENGTH &&
    !hasForbiddenCharacter(explanation) && !hasLineBreak(explanation);
  const ready = verdict !== null && (verdict !== "DIFFERENT" || explained);
  const submit = async () => {
    if (!ready || saving) return;
    const sentExplanation = verdict === "DIFFERENT" ? explanation : null;
    const key = `${verdict}\n${sentExplanation ?? ""}`;
    if (attemptRef.current?.key !== key) attemptRef.current = { key, id: crypto.randomUUID() };
    const outcome = await onSubmit({ contrast_id: attemptRef.current.id, section_id: section.id, verdict, explanation: sentExplanation });
    if (outcome === "id_taken") attemptRef.current = null;
  };
  return (
    <div className={styles.step}>
      <h3 className={styles.stepTitle} tabIndex={-1} data-step="CONTRAST">대조 — 내 예측과 견주기</h3>
      <p className={styles.label}>내 예측</p>
      <blockquote className={styles.prediction}>{section.prediction?.text}</blockquote>
      <div role="group" aria-label="내 예측은 이 절의 글과" className={styles.verdicts}>
        {VERDICTS.map((entry) => (
          <button key={entry.verdict} type="button" className={styles.verdict} aria-pressed={verdict === entry.verdict}
                  onClick={() => setVerdict(entry.verdict)}>
            {entry.text}
          </button>
        ))}
      </div>
      {verdict === "DIFFERENT" && (
        <>
          <label htmlFor={fieldId} className={styles.label}>어디서 왜 달랐나 (한 줄)</label>
          <input id={fieldId} className={styles.input} value={explanation} onChange={(event) => setExplanation(event.target.value)} />
        </>
      )}
      <button type="button" className={styles.submit} disabled={!ready || saving} onClick={submit}>대조 내기</button>
    </div>
  );
}

/** 대조를 낸 절(CONTRASTED)의 기록 — 내 예측과 고른 대조(·"달랐다"의 설명) */
function ContrastRecord({ section }: { section: StudySection }) {
  return (
    <div className={styles.step}>
      <p className={styles.label}>내 예측</p>
      <blockquote className={styles.prediction}>{section.prediction?.text}</blockquote>
      {section.contrast && (
        <p className={styles.record}>
          대조: {verdictText(section.contrast.verdict)}
          {section.contrast.explanation !== null && <> — {section.contrast.explanation}</>}
        </p>
      )}
    </div>
  );
}

/** 오늘 복습이 남아 잠긴 새 절(REVIEW_LOCKED)의 자리 — 남은 수와 오늘의 복습으로 가는 길(예측 칸 · 읽기 전 질문은 없다) */
function ReviewLockedNotice({ pending }: { pending: number | null }) {
  return (
    <div className={styles.step}>
      <p className={styles.notice}>
        {pending !== null && pending > 0 ? `오늘 복습 ${pending}개를 먼저` : "오늘 복습을 먼저"} 끝내면 이 절의 예측이 열립니다.
      </p>
      <p><Link href="/review">오늘의 복습으로 가기</Link></p>
    </div>
  );
}

export default function StudyTopicView({ topic, initialData }: StudyTopicViewProps) {
  const router = useRouter();
  const [data, setData] = useState<StudyTopicData | null>(initialData);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);   // 같은 순간에 두 번 눌러도 요청은 하나(그리기 전의 두 번째 누름)
  const [chatTarget, setChatTarget] = useState<ChatTargetSection | null>(null);
  const [chatFocusRequest, setChatFocusRequest] = useState(0);
  // 편 목차 · 연 질문 칸 — 좁은 화면에서는 아래에서 올라오는 시트. 폭이 바뀌면 닫는다(칸들은 그대로라 쓰던 답은 남는다)
  const [opened, setOpened] = useState<StudySheet | null>(null);
  const compact = useCompact();
  useEffect(() => { setOpened(null); }, [compact]);
  const sheet = compact ? opened : null;
  const closeSheet = useCallback(() => setOpened(null), []);
  const contentsRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLElement>(null);
  useSheet(contentsRef, sheet === "contents", closeSheet);
  useSheet(chatRef, sheet === "chat", closeSheet);
  // 낸 뒤 · 다시 받은 뒤 초점을 줄 곳 — 새 상태(`focusTargetOf`)로 정하고, 그 상태를 그린 뒤에 준다(BODY 에 남지 않게)
  const [focusRequest, setFocusTarget] = useState<FocusTarget | { whenLost: FocusTarget } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const studyRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (focusRequest === null) return;
    setFocusTarget(null);
    const onlyWhenLost = typeof focusRequest === "object" && "whenLost" in focusRequest;
    if (onlyWhenLost && !isFocusLost()) return;
    const focusTarget = onlyWhenLost ? focusRequest.whenLost : focusRequest;
    if (!mayTakeFocus(studyRef.current)) return;   // 시트를 열었거나 채팅에 쓰고 있다 — 알림(role=status)만 읽힌다
    let element: HTMLElement | null = null;
    if (focusTarget !== "status" && "sectionId" in focusTarget) {
      // 열린 그 절의 제목(마크다운의 머리 줄) — 글의 첫머리가 보이게. 초점을 받을 수 있게 tabindex=-1 을 단다
      element = document.getElementById(`s-${focusTarget.sectionId}`)?.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? null;
      element?.setAttribute("tabindex", "-1");
    } else if (focusTarget !== "status") {
      const step = focusTarget.step;
      element = Array.from(mainRef.current?.querySelectorAll<HTMLElement>("[data-step]") ?? []).find((candidate) => candidate.dataset.step === step) ?? null;
    }
    (element ?? statusRef.current)?.focus();
  }, [focusRequest]);
  // 정리 글의 경로 — backend 가 준 것(변천사 편 = post.md). 한 번 받은 경로는 이 화면에서 유지한다
  // (뒤의 응답에 칸이 없어도 2-summary.md 로 돌아가지 않는다 · 칸이 있으면 그 값) · 한 번도 받지 못했으면 지금처럼
  const [receivedSummaryPath, setReceivedSummaryPath] = useState(initialData?.summary_path);
  if (data?.summary_path !== undefined && data.summary_path !== receivedSummaryPath) setReceivedSummaryPath(data.summary_path);
  const summaryPath = receivedSummaryPath ?? `${topic}/2-summary.md`;

  // 제안의 응답이 올 때의 지금 상태 — 확정 뒤에 온 제안을 버리려고 본다
  const dataRef = useRef<StudyTopicData | null>(initialData);
  const requestedSuggestions = useRef(new Set<string>());
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({});
  const [contentChangedAttempts, setContentChangedAttempts] = useState<ReadonlySet<string>>(new Set());
  const [suggestionRefusals, setSuggestionRefusals] = useState<Readonly<Record<string, string>>>({});
  const noteRefusal = useCallback((attemptId: string, refusal: string) =>
    setSuggestionRefusals((current) => (current[attemptId] === refusal ? current : { ...current, [attemptId]: refusal })), []);
  const account = useLatestAccount();
  // 예측이 409 review_pending 을 받았다 — 다시 받지 않고(쓰던 예측 글을 지킨다) 오늘의 복습으로 가는 길을 보인다(S4 고침 1 의 10)
  const [reviewPending, setReviewPending] = useState(false);

  // 푸터에서 기록을 지우면 지금 상태를 바로 다시 받는다. 그 전에 보낸 요청의 응답(성공 · 실패 · 제안 · 옛 상태)은 쓰지 않는다
  const deletionsRef = useRecordDeletions(() => {
    if (dataRef.current === null) return;   // 보이는 기록이 없다
    savingRef.current = true;   // 다시 받는 동안만 — 보내 둔 요청이 잡고 있던 것도 여기서 넘겨받는다
    setSaving(true);
    setSubmittedAnswers({});
    setContentChangedAttempts(new Set());
    setReviewPending(false);
    requestedSuggestions.current = new Set();
    void reloadAfterDeletion();
  });

  /** 새 주제 상태로 다시 그린다 — 채팅의 대상 절이 더 이상 열린 절이 아니면 대상을 푼다 */
  const showData = useCallback((next: StudyTopicData) => {
    dataRef.current = next;
    setData(next);
    setChatTarget((target) =>
      target !== null && next.sections.some((section) => !isClosedSection(section) && section.id === target.id) ? target : null);
  }, []);

  /** 지금 상태 — 받지 못했으면 null · 받는 사이에 기록을 지웠으면 "stale" */
  const loadTopic = useCallback(async (): Promise<StudyTopicData | null | "stale"> => {
    const deletionsWhenSent = deletionsRef.current;
    let next: StudyTopicData | null = null;
    try {
      const response = await fetch(`/api/study/topic?topic=${encodeURIComponent(topic)}`, { cache: "no-store" });
      const envelope = await response.json().catch(() => null);
      if (response.ok && envelope?.success === true) next = studyTopicOf(envelope.data);
    } catch {
      // 닿지 못함
    }
    return deletionsWhenSent === deletionsRef.current ? next : "stale";
  }, [deletionsRef, topic]);

  /** 409 not_current — 다른 탭 · 판의 변화로 지금 절이 바뀌었다. 지금 상태를 다시 받아 그린다 */
  const reload = useCallback(async () => {
    const next = await loadTopic();
    if (next === "stale") return;
    if (next === null) {
      setNotice(NOTICE.retryLater);
      return;
    }
    showData(next);
    setNotice(NOTICE.reloaded);
    setFocusTarget(focusTargetOf(next));
  }, [loadTopic, showData]);

  /** 기록을 지운 뒤 — 받지 못하면 지운 기록을 그리지 않는다(실패 안내). 초점은 푸터의 단추에 있다 — 떨어졌을 때만 옮긴다 */
  async function reloadAfterDeletion() {
    const next = await loadTopic();
    if (next === "stale") return;   // 또 지웠다 — 그때의 다시 받기가 맡는다
    if (next === null) {
      dataRef.current = null;
      setData(null);
    } else {
      showData(next);
      setNotice(NOTICE.deleted);
    }
    savingRef.current = false;
    setSaving(false);
    setFocusTarget({ whenLost: next?.available ? focusTargetOf(next) : "status" });
  }

  /** 예측 · 대조 · 힌트 · 답 · 확정 · 연결 쓰기를 낸다 — 성공이면 응답의 주제 상태로 다시 그리고 `after` 가 정한 알림 · 초점(null 이면 초점을 옮기지 않는다).
   *  실패면 알림만(쓴 글은 칸에 남는다) · 409 not_current · content_changed 는 지금 상태를 다시 받는다 */
  const submit = useCallback(async (
    path: string, body: Record<string, unknown>, after: (next: StudyTopicData) => { notice: string; focus: FocusTarget | null },
  ): Promise<SubmitOutcome> => {
    if (savingRef.current) return "failed";
    savingRef.current = true;
    setSaving(true);
    const deletionsWhenSent = deletionsRef.current;
    const isStale = () => deletionsWhenSent !== deletionsRef.current;   // 이미 지운 기록 — 지운 때 다시 받았다
    try {
      let response: Response;
      try {
        response = await fetch(path, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
      } catch {
        if (!isStale()) setNotice(NOTICE.retryLater);
        return "failed";
      }
      const envelope = await response.json().catch(() => null);
      if (isStale()) return "failed";
      if (response.ok && envelope?.success === true) {
        forgetAbsentLearningHistory();   // 첫 예측만으로도 기록이 있는 방문자가 된다
        const next = studyTopicOf(envelope.data);
        if (next === null) {   // 저장은 되었을 수 있다 — 지금 상태를 다시 받는다
          await reload();
          return "saved";
        }
        showData(next);
        setReviewPending(false);
        const { notice: savedNotice, focus } = next.already === true ? { notice: NOTICE.already, focus: "status" as const } : after(next);
        setNotice(savedNotice);
        if (focus !== null) setFocusTarget(focus);
        return "saved";
      }
      const code = typeof envelope?.error?.code === "string" ? envelope.error.code : "";
      if (response.status === 409 && (code === "not_current" || code === "content_changed")) {
        await reload();
        return code === "content_changed" ? "content_changed" : "failed";
      }
      if (response.status === 409 && code === "review_pending") {
        setNotice(NOTICE.reviewPending);
        setReviewPending(true);
        return "failed";
      }
      if (code === "daily_limit") setNotice(NOTICE.dailyLimit);
      else if (code === "invalid_request") setNotice(NOTICE.invalid);
      else if (code === RECORD_FULL) {
        setNotice(RECORD_FULL_NOTICE);
        setFocusTarget("status");   // 알림 줄은 쪽의 머리에 있다 — 아래의 칸에서 내면 화면 밖이고, 다시 내도 풀리지 않는 까닭이라 꼭 보여야 한다
      }
      else setNotice(NOTICE.retryLater);
      return code === "id_taken" ? "id_taken" : "failed";
    } finally {
      if (!isStale()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }, [deletionsRef, reload, showData]);

  const submitPrediction = useCallback((body: Record<string, unknown>) =>
    submit("/api/study/predictions", { ...body, topic },
      (next) => ({ notice: NOTICE.predictionSaved, focus: focusTargetOf(next, body.section_id as string) })), [submit, topic]);
  const submitContrast = useCallback((body: Record<string, unknown>) =>
    submit("/api/study/contrasts", { ...body, topic }, (next) => ({ notice: NOTICE.contrastSaved, focus: focusTargetOf(next) })), [submit, topic]);

  /** 채점 제안을 청한다(시도마다 한 번) — 기다리는 동안 알림 · 오면 그 시도가 아직 확정 전일 때만 얹는다(확정 뒤에 온 제안은 버린다).
   *  로그인하지 않은 것을 알면 청하지 않는다. 실패(403 · 409 · 429 · 503 · 닿지 못함 · 꼴이 틀림 · `manual`)면 까닭을 그 확정 칸에 보이고 직접 고르기 — 저절로 다시 청하지 않는다. 다른 내기와 겹쳐도 된다 — 기다리는 동안 골라 확정할 수 있다 */
  const requestSuggestion = useCallback(async (name: string, attemptId: string) => {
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
      const response = await fetch("/api/study/suggestions", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attempt_id: attemptId }),
      });
      const envelope = await response.json().catch(() => null);
      if (!response.ok) refusal = await suggestionRefusalOf(response.status, envelope, account);
      const next = response.ok && envelope?.success === true ? studyTopicOf(envelope.data) : null;
      const found = next === null ? null : findQuestion(next, name);
      if (found?.question.state === "CONFIRM" && found.question.suggestion !== undefined) suggestion = found.question.suggestion;
    } catch {
      // 닿지 못함 — 직접 고르기
    }
    if (deletionsWhenSent !== deletionsRef.current) return;   // 이미 지운 시도의 제안
    const current = dataRef.current;
    if (current === null) return;
    const merged = withSuggestion(current, name, attemptId, suggestion);
    if (merged === current) return;
    dataRef.current = merged;
    setData(merged);
    if (suggestion.manual) {
      noteRefusal(attemptId, refusal);
      setNotice((current) => (current === NOTICE.suggestionWaiting ? "" : current));   // 까닭은 확정 칸이 알린다 — 여기서 되풀이하지 않는다
    } else setNotice(NOTICE.suggestionFilled);
  }, [account, noteRefusal, deletionsRef]);

  const quizActions: QuizActions = {
    topic, saving, submittedAnswers, contentChangedAttempts, requestSuggestion, suggestionRefusals,
    openHint: (body) => submit("/api/study/hints", { ...body, topic }, () => ({ notice: NOTICE.hintOpened, focus: null })),
    submitAnswer: async (body) => {
      const outcome = await submit("/api/study/answers", { ...body, topic },
        (next) => ({ notice: body.give_up ? NOTICE.gaveUp : NOTICE.answerSaved, focus: questionFocusOf(next, body.question) }));
      if (outcome === "saved" && body.answer !== undefined) {
        const answer = body.answer;
        setSubmittedAnswers((current) => ({ ...current, [body.question]: answer }));
      }
      return outcome;
    },
    confirm: async (name, body) => {
      const outcome = await submit("/api/study/confirmations", body, (next) => {
        const question = findQuestion(next, name)?.question;
        const word = question?.grade ? GRADE_WORDS[question.grade] : "";
        const retry = question?.state === "RETRY" ? " — 정답을 읽은 뒤 도움 없이 한 번 더 써 보세요." : "";
        return { notice: `확정했습니다 — 결과: ${word}${retry}`, focus: questionFocusOf(next, name) };
      });
      if (outcome === "content_changed") setContentChangedAttempts((current) => new Set(current).add(body.attempt_id));
      return outcome;
    },
    submitConnections: (body) => submit("/api/study/connections", { ...body, topic },
      (next) => ({ notice: NOTICE.connectionSaved, focus: focusTargetOf(next) })),
  };

  const askSection = (section: ChatTargetSection) => {
    setChatTarget(section);
    if (compact) setOpened("chat");
    setChatFocusRequest((count) => count + 1);
  };
  const pickInDock = (target: "study" | StudySheet) => {
    if (target !== "study") { setOpened((current) => (current === target ? null : target)); return; }
    // 시트를 닫으면 보던 자리로 돌아간다 — 학습을 보는 중에 다시 누르면 지금 할 곳으로
    if (sheet === null) mainRef.current?.querySelector("[data-working]")?.scrollIntoView?.({ block: "start" });
    setOpened(null);
  };
  const clearChatTarget = useCallback(() => setChatTarget(null), []);
  const openDoc = useCallback((docPath: string) => router.push(`/wiki/${docPath.replace(/\.md$/, "")}`), [router]);

  if (data === null) return <StudyUnavailable topic={topic} messageRef={statusRef} message="단계 학습의 상태를 불러오지 못했습니다 — 잠시 뒤 다시 와 주세요." />;
  if (!data.available) return <StudyUnavailable topic={topic} messageRef={statusRef} message="이 주제는 아직 단계로 공부할 수 없습니다." />;

  const topicName = topic.split("/").pop() ?? topic;
  const working = workingSection(data);
  // 인출 중인 절의 글은 그리지 않는다 — 받은 상태에 실려 와도(쪽 · 응답은 `studyTopicOf` 가 이미 거른다 · 같은 규칙을 그리기에서도)
  const integrationRetrieving = data.integration?.state === "QUIZ" && isRetrieving(data.integration.quiz);
  const bodyHidden = (section: StudySection) =>
    section.markdown === undefined || isRetrieving(section.quiz ?? []) || (integrationRetrieving && section.kind === "STAGED");
  // 가린 범위의 국면(고침 3 의 2) — 인출 중인 절 id 를 정렬해 이은 것 + 통합 인출 표지. 바뀌면 학습 채팅을 새로 세워
  // 화면의 대화를 비우고 그 국면의 기록을 다시 읽는다(기록 GET 은 그대로 — 국면은 backend 가 상태로 정한다). 같으면 그대로 둔다
  const retrievalPhase = [
    ...data.sections.filter((section) => section.id !== undefined && isRetrieving(section.quiz ?? [])).map((section) => section.id!).sort(),
    ...(integrationRetrieving ? ["integration"] : []),
  ].join(",");
  return (
    <main ref={mainRef} className={`${styles.page} ${layout.page}`} data-sheet={sheet ?? undefined}>
      <div className={layout.head}>
        <div className={layout.titleLine}>
          <h1 className={layout.title}>단계로 공부하기: {topicName}</h1>
          <p className={styles.back}><Link href={`/wiki/${topic}`}>주제 화면으로 가기</Link></p>
        </div>
        <StageProgress data={data} />
        <p role="status" ref={statusRef} tabIndex={-1} className={styles.status}>{notice}</p>
        {reviewPending && <p className={styles.back}><Link href="/review">오늘의 복습 먼저 하기</Link></p>}
      </div>
      <div className={layout.columns}>
        <div ref={contentsRef} className={layout.contentsPlace} role={sheet === "contents" ? "dialog" : undefined}
             aria-modal={sheet === "contents" ? true : undefined} aria-label={sheet === "contents" ? "목차" : undefined}
             onClick={(event) => { if (compact && (event.target as Element).closest("a")) closeSheet(); }}>
          <StudyContents topicName={topicName} data={data} open={opened === "contents"}
                         onToggle={() => setOpened((current) => (current === "contents" ? null : "contents"))} />
        </div>
        <div ref={studyRef} className={layout.study}>
          {data.sections.map((section) => {
            const closed = isClosedSection(section);
            const intro = section.id === INTRO_SECTION_ID;
            const cell = <NumberCell state={sectionCell(section, data).state} number={section.order} word={sectionCell(section, data).word} />;
            return (
              <section key={section.order} id={closed ? undefined : `s-${section.id}`} className={styles.section}
                       data-working={section === working ? "" : undefined}
                       aria-label={closed ? `절 ${section.order}` : intro ? undefined : `절 ${section.order}: ${section.title}`}>
                {closed ? (
                  <>
                    <p className={styles.number}>{cell} 절 {section.order}</p>
                    {section.state === "REVIEW_LOCKED" && <ReviewLockedNotice pending={data.review_gate?.pending ?? null} />}
                  </>
                ) : (
                  <>
                    {!intro && <span className={styles.sectionCell}>{cell}</span>}
                    {!intro && (
                      <button type="button" className={styles.askButton} aria-label={`이 절에 질문: ${section.title}`}
                              onClick={() => askSection({ id: section.id!, title: section.title! })}>
                        이 절에 질문
                      </button>
                    )}
                    {bodyHidden(section) ? (
                      <>
                        <h3 className={styles.sectionTitle}>{section.title}</h3>
                        <p className={styles.notice}>떠올려 쓰는 동안 이 절의 글은 가려 둡니다.</p>
                      </>
                    ) : (
                      <ClientMarkdown markdown={section.markdown ?? ""} docPath={summaryPath} onOpenDoc={openDoc} />
                    )}
                  </>
                )}
                {section.state === "PREDICT" && (
                  <PredictionForm key={section.id} topic={topic} section={section} thinkingPrompts={data.thinking_prompts} saving={saving} onSubmit={submitPrediction} />
                )}
                {section.state === "CONTRAST" && <ContrastForm key={section.id} section={section} saving={saving} onSubmit={submitContrast} />}
                {(section.state === "QUIZ" || section.state === "CONTRASTED") && <ContrastRecord section={section} />}
                {section.quiz && <QuizList quiz={section.quiz} actions={quizActions} />}
              </section>
            );
          })}
          {data.integration && <IntegrationPanel working={working === undefined} integration={data.integration} actions={quizActions} />}
        </div>
        <section ref={chatRef} aria-label="문서에게 질문" className={layout.chat}
                 role={sheet === "chat" ? "dialog" : undefined} aria-modal={sheet === "chat" ? true : undefined}>
          <ChatPanel key={retrievalPhase} docPath={summaryPath} studyTopic={topic}
                     targetSection={chatTarget} onClearTargetSection={clearChatTarget} focusRequest={chatFocusRequest}
                     onClose={sheet === "chat" ? closeSheet : undefined} />
        </section>
      </div>
      {sheet !== null && <div className={layout.backdrop} onClick={closeSheet} />}
      <StudyDock data={data} sheet={sheet} onPick={pickInDock} />
    </main>
  );
}

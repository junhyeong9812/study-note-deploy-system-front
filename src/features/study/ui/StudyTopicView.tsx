"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import type { ChatTargetSection } from "@/features/quiz/ui/SectionedSummary";
import { INTRO_SECTION_ID } from "@/features/quiz/lib/summarySections";
import {
  codePointLength, hasForbiddenCharacter, hasLineBreak, isClosedSection, lengthWithoutSpaces, studyTopicOf,
  type StudyContrastVerdict, type StudySection, type StudyTopicData,
} from "@/features/study/lib/studyTopic";
import styles from "./StudyTopicView.module.css";

/** 단계 학습 화면(`/study/<주제>`) — 절마다 예측 → 대조. 화면은 `initialData` 로 서고, 예측 · 대조를 낸 뒤에는 응답의 주제 상태로 다시 그린다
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


/** 낸 결과 — 저장(또는 이미 낸 것을 받음) · 실패(쓴 글을 두고 같은 id 로 다시 낼 수 있다) · 남의 id(새 id 로 다시) */
type SubmitOutcome = "saved" | "failed" | "id_taken";

const NOTICE = {
  predictionSaved: "예측을 저장했습니다 — 절의 글이 열렸습니다. 읽고 내 예측과 견주어 보세요.",
  contrastSaved: "대조를 저장했습니다.",
  already: "이미 낸 기록이 있어 처음 낸 것을 보입니다.",
  reloaded: "다른 곳에서 진행이 바뀌어 지금 상태를 다시 불러왔습니다.",
  dailyLimit: "오늘 낼 수 있는 수를 다 썼습니다 — 내일 이어 가세요.",
  invalid: "이 글은 받을 수 없습니다 — 길이와 줄바꿈을 확인해 주세요.",
  retryLater: "저장하지 못했습니다 — 잠시 뒤 다시 내 주세요.",
} as const;

/** 초점을 줄 곳 — 열린 절의 제목 · 지금 할 일(예측 · 대조)의 단계 제목 · 알림 줄 */
type FocusTarget = { sectionId: string } | { step: "PREDICT" | "CONTRAST" } | "status";

/** 새 상태에서 초점을 줄 곳 — 방금 예측해 열린 절(`openedSectionId`)이 열려 있으면 그 절의 제목,
 *  아니면 지금 할 일(PREDICT · CONTRAST 절 — 열린 범위의 끝이라 많아야 하나)의 단계 제목, 할 일이 없으면 알림 줄 */
function focusTargetOf(data: StudyTopicData, openedSectionId?: string): FocusTarget {
  if (openedSectionId !== undefined && data.sections.some((section) => section.id === openedSectionId && !isClosedSection(section))) {
    return { sectionId: openedSectionId };
  }
  const work = data.sections.find((section) => section.state === "PREDICT" || section.state === "CONTRAST");
  return work ? { step: work.state as "PREDICT" | "CONTRAST" } : "status";
}

/** 받지 못함 · 학습 콘텐츠 없음의 안내 — 원래 주제 화면으로 가는 링크 */
function StudyUnavailable({ topic, message }: { topic: string; message: string }) {
  return (
    <main className={styles.page}>
      <p className={styles.notice}>{message}</p>
      <p><Link href={`/wiki/${topic}`}>주제 화면으로 가기</Link></p>
    </main>
  );
}

/** 지금 절(PREDICT)의 예측 칸 — 읽기 전 질문 · 생각의 실마리(접힘) · 내 예측 · 예측 내기(건너뛰는 길은 없다) */
function PredictionForm({ section, thinkingPrompts, saving, onSubmit }: {
  section: StudySection; thinkingPrompts: string[]; saving: boolean;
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
      <p className={styles.question}>{section.pre_reading_question}</p>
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

export default function StudyTopicView({ topic, initialData }: StudyTopicViewProps) {
  const router = useRouter();
  const [data, setData] = useState<StudyTopicData | null>(initialData);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);   // 같은 순간에 두 번 눌러도 요청은 하나(그리기 전의 두 번째 누름)
  const [chatTarget, setChatTarget] = useState<ChatTargetSection | null>(null);
  const [chatFocusRequest, setChatFocusRequest] = useState(0);
  const [contentsOpen, setContentsOpen] = useState(false);   // 목차는 처음 접힘 — 서버의 HTML 부터 같다
  const contentsListId = useId();
  // 낸 뒤 · 다시 받은 뒤 초점을 줄 곳 — 새 상태(`focusTargetOf`)로 정하고, 그 상태를 그린 뒤에 준다(BODY 에 남지 않게)
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (focusTarget === null) return;
    setFocusTarget(null);
    let element: HTMLElement | null = null;
    if (focusTarget !== "status" && "sectionId" in focusTarget) {
      // 열린 그 절의 제목(마크다운의 머리 줄) — 글의 첫머리가 보이게. 초점을 받을 수 있게 tabindex=-1 을 단다
      element = document.getElementById(`s-${focusTarget.sectionId}`)?.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? null;
      element?.setAttribute("tabindex", "-1");
    } else if (focusTarget !== "status") {
      element = mainRef.current?.querySelector<HTMLElement>(`[data-step="${focusTarget.step}"]`) ?? null;
    }
    (element ?? statusRef.current)?.focus();
  }, [focusTarget]);
  const summaryPath = `${topic}/2-summary.md`;

  /** 새 주제 상태로 다시 그린다 — 채팅의 대상 절이 더 이상 열린 절이 아니면 대상을 푼다 */
  const showData = useCallback((next: StudyTopicData) => {
    setData(next);
    setChatTarget((target) =>
      target !== null && next.sections.some((section) => !isClosedSection(section) && section.id === target.id) ? target : null);
  }, []);

  /** 409 not_current — 다른 탭 · 판의 변화로 지금 절이 바뀌었다. 지금 상태를 다시 받아 그린다 */
  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/study/topic?topic=${encodeURIComponent(topic)}`, { cache: "no-store" });
      const envelope = await response.json().catch(() => null);
      const next = response.ok && envelope?.success === true ? studyTopicOf(envelope.data) : null;
      if (next === null) {
        setNotice(NOTICE.retryLater);
        return;
      }
      showData(next);
      setNotice(NOTICE.reloaded);
      setFocusTarget(focusTargetOf(next));
    } catch {
      setNotice(NOTICE.retryLater);
    }
  }, [topic, showData]);

  /** 예측 · 대조를 낸다 — 성공이면 응답의 주제 상태로 다시 그린다. 실패면 알림만(쓴 글은 칸에 남는다) */
  const submit = useCallback(async (path: string, body: Record<string, unknown>, savedNotice: string, openedSectionId?: string): Promise<SubmitOutcome> => {
    if (savingRef.current) return "failed";
    savingRef.current = true;
    setSaving(true);
    try {
      let response: Response;
      try {
        response = await fetch(path, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, topic }),
        });
      } catch {
        setNotice(NOTICE.retryLater);
        return "failed";
      }
      const envelope = await response.json().catch(() => null);
      if (response.ok && envelope?.success === true) {
        const next = studyTopicOf(envelope.data);
        if (next === null) {   // 저장은 되었을 수 있다 — 지금 상태를 다시 받는다
          await reload();
          return "saved";
        }
        showData(next);
        setNotice(next.already === true ? NOTICE.already : savedNotice);
        setFocusTarget(next.already === true ? "status" : focusTargetOf(next, openedSectionId));
        return "saved";
      }
      const code = typeof envelope?.error?.code === "string" ? envelope.error.code : "";
      if (response.status === 409 && code === "not_current") {
        await reload();
        return "failed";
      }
      if (code === "daily_limit") setNotice(NOTICE.dailyLimit);
      else if (code === "invalid_request") setNotice(NOTICE.invalid);
      else setNotice(NOTICE.retryLater);
      return code === "id_taken" ? "id_taken" : "failed";
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [topic, reload, showData]);

  const submitPrediction = useCallback((body: Record<string, unknown>) =>
    submit("/api/study/predictions", body, NOTICE.predictionSaved, body.section_id as string), [submit]);
  const submitContrast = useCallback((body: Record<string, unknown>) =>
    submit("/api/study/contrasts", body, NOTICE.contrastSaved), [submit]);

  const askSection = (section: ChatTargetSection) => {
    setChatTarget(section);
    setChatFocusRequest((count) => count + 1);
  };
  const clearChatTarget = useCallback(() => setChatTarget(null), []);
  const openDoc = useCallback((docPath: string) => router.push(`/wiki/${docPath.replace(/\.md$/, "")}`), [router]);

  if (data === null) return <StudyUnavailable topic={topic} message="단계 학습의 상태를 불러오지 못했습니다 — 잠시 뒤 다시 와 주세요." />;
  if (!data.available) return <StudyUnavailable topic={topic} message="이 주제는 아직 단계로 공부할 수 없습니다." />;

  const topicName = topic.split("/").pop() ?? topic;
  return (
    <main ref={mainRef} className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.title}>단계로 공부하기: {topicName}</h1>
        <p className={styles.back}><Link href={`/wiki/${topic}`}>주제 화면으로 가기</Link></p>
        <p role="status" ref={statusRef} tabIndex={-1} className={styles.status}>{notice}</p>
      </div>
      <div className={styles.columns}>
        <div className={styles.study}>
          <nav aria-label="목차" className={styles.contents}>
            <button type="button" className={styles.contentsToggle} aria-expanded={contentsOpen} aria-controls={contentsListId}
                    onClick={() => setContentsOpen((open) => !open)}>
              <span aria-hidden="true">{contentsOpen ? "▾ " : "▸ "}</span>목차
            </button>
            <ul id={contentsListId} hidden={!contentsOpen}>
              {data.sections.filter((section) => section.id !== INTRO_SECTION_ID).map((section) => (
                <li key={section.order}>
                  {isClosedSection(section) ? `절 ${section.order}` : <a href={`#s-${section.id}`}>{section.title}</a>}
                </li>
              ))}
            </ul>
          </nav>
          {data.sections.map((section) => {
            const closed = isClosedSection(section);
            const intro = section.id === INTRO_SECTION_ID;
            return (
              <section key={section.order} id={closed ? undefined : `s-${section.id}`} className={styles.section}
                       aria-label={closed ? `절 ${section.order}` : intro ? undefined : `절 ${section.order}: ${section.title}`}>
                {closed ? (
                  <p className={styles.number}>절 {section.order}</p>
                ) : (
                  <>
                    {!intro && (
                      <button type="button" className={styles.askButton} aria-label={`이 절에 질문: ${section.title}`}
                              onClick={() => askSection({ id: section.id!, title: section.title! })}>
                        이 절에 질문
                      </button>
                    )}
                    <ClientMarkdown markdown={section.markdown ?? ""} docPath={summaryPath} onOpenDoc={openDoc} />
                  </>
                )}
                {section.state === "PREDICT" && (
                  <PredictionForm key={section.id} section={section} thinkingPrompts={data.thinking_prompts} saving={saving} onSubmit={submitPrediction} />
                )}
                {section.state === "CONTRAST" && <ContrastForm key={section.id} section={section} saving={saving} onSubmit={submitContrast} />}
                {section.state === "CONTRASTED" && <ContrastRecord section={section} />}
              </section>
            );
          })}
        </div>
        <section aria-label="문서에게 질문" className={styles.chat}>
          <ChatPanel docPath={summaryPath} studyTopic={topic} fillContainer
                     targetSection={chatTarget} onClearTargetSection={clearChatTarget} focusRequest={chatFocusRequest} />
        </section>
      </div>
    </main>
  );
}

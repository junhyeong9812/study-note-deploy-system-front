"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  TRUNCATED_SUFFIX, applyStreamCut, closesEscalation, createSseParser, errorNotice, initialAnswerState, streamReducer, type AnswerState,
} from "../lib/chatStream";
import button from "@/shared/ui/button.module.css";
import { mayTakeFocus } from "@/shared/ui/mayTakeFocus";
import styles from "./ChatPanel.module.css";

/** 말풍선 하나 — `source` 는 Claude 의 것일 때만(꼬리표) · `escalationClosed` 는 그 말풍선에 단추를 내지 않을 때만(Claude 가 오늘 · 지금 답하지 않는 거절 · 넘긴 뒤 끊김 · 주인이 아닐 때 받은 escalated) */
interface ChatMessage { role: string; content: string; source?: "claude"; escalationClosed?: true }

const OWNER_ONLY_NOTICE = "이 브라우저는 주인으로 표시되어 있지 않아요.";
/** 단추의 응답 가운데 자동 넘김과 같은 문구 · 같은 단추 규칙을 쓰는 코드(꼬리표 없음) */
const CLAUDE_REFUSALS = new Set(["claude_busy", "claude_limit", "claude_disabled", "claude_timeout", "escalate_failed"]);

/** 이력의 항목 — 출처는 정확히 "claude" 일 때만 싣는다(그 밖의 값은 꼬리표 없음) */
function historyMessage(item: { role?: unknown; content?: unknown; source?: unknown }): ChatMessage {
  const message: ChatMessage = { role: String(item.role), content: String(item.content ?? "") };
  return item.source === "claude" ? { ...message, source: "claude" } : message;
}

/** 스트림의 상태 → 마지막 말풍선(출처 · 거절의 표시는 있을 때만) */
function answerMessage(state: AnswerState): ChatMessage {
  return {
    role: "assistant", content: state.content,
    ...(state.source ? { source: state.source } : {}),
    ...(state.escalationClosed ? { escalationClosed: true as const } : {}),
  };
}

/** 단추(`POST /api/chat/escalate`)의 응답 → 말풍선. 봉투가 아니면(`null`) 그 밖의 실패 */
function escalateMessage(body: { success?: unknown; data?: { answer?: unknown; truncated?: unknown }; error?: { code?: unknown } } | null): ChatMessage {
  if (body?.success === true && typeof body.data?.answer === "string") {
    return { role: "assistant", content: body.data.answer + (body.data.truncated === true ? TRUNCATED_SUFFIX : ""), source: "claude" };
  }
  const code = typeof body?.error?.code === "string" ? body.error.code : "";
  if (code === "owner_only") return { role: "assistant", content: OWNER_ONLY_NOTICE };
  if (CLAUDE_REFUSALS.has(code)) {
    const refusal: ChatMessage = { role: "assistant", content: errorNotice(code, true) };
    return closesEscalation(code) ? { ...refusal, escalationClosed: true } : refusal;
  }
  return {
    role: "assistant", source: "claude",
    content: code === "escalate_unavailable" ? "지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다." : "Claude 응답에 실패했습니다.",
  };
}

/** 우측 채팅 패널 — 현재 문서에 대해 묻는다. 스트림 타자 렌더 + 에스컬레이션 수동 트리거(주인에게만).
 *  주인 여부는 그려진 뒤 front 의 `/api/owner` 로 묻는다(판정은 backend) — 답을 받기 전 · 실패하면 주인이 아니다. 브라우저에 쥐어 두지 않는다.
 *  높이는 부모 칸이 정한다 — 이 패널은 늘 그 칸을 가득 채운다.
 *  companionDocPath: 함께 보는 글(분할 창의 왼쪽 글) — 있으면 질문 · 넘김의 본문에 `companion_doc_path` 로 싣고, 없으면 그 칸을 싣지 않는다. 기록은 docPath 에 붙는다.
 *  knowsProgress: 이 주제의 퀴즈 기록이 있다(cs 주제 화면이 퀴즈에서 받아 넘긴다) — 입력 칸의 안내 글자만 바꾼다. 요청의 꼴은 그대로(진행은 backend 가 싣는다).
 *  targetSection: 대상 절(cs 주제 화면의 "이 절에 질문") — 있으면 머리에 `대상: <제목>` 과 "대상 풀기"(onClearTargetSection), 질문 · 넘김의 본문에 `section_id`.
 *    없으면 그 칸을 싣지 않는다. 기록은 그대로 docPath 하나에 붙는다.
 *  focusRequest: 바뀔 때마다 입력 칸에 초점(화면은 옮기지 않는다 — 부르는 쪽이 정한다). "대상 풀기" 뒤에도 입력 칸으로.
 *    답을 받는 중(입력 칸이 잠김)이면 답이 끝난 뒤에 준다.
 *  studyTopic: 단계 학습 화면(`/study/<주제>`)의 채팅 — 있으면 질문 · 넘김의 본문에 `study_topic`(함께 보는 글은 싣지 않는다 — backend 가 422) ·
 *    기록은 `GET /api/chat/history?study_topic=<주제>`(위키 채팅의 기록과 다른 키 — `doc_path` 없이). 없으면 지금 그대로.
 *  fold: 대화를 접는 칸(cs 주제 화면의 큰 화면) — 접힌 동안 대화와 글의 경로를 감추고 입력 줄은 남긴다. 질문을 보내면 편다(onChange). 접힌 채 대화가 없으면 펼 것이 없어 단추도 없다.
 *  onClose: 시트로 열린 칸의 "닫기". */
export default function ChatPanel({
  docPath, companionDocPath, knowsProgress = false, targetSection = null, onClearTargetSection, focusRequest = 0, studyTopic, fold, onClose,
}: {
  docPath: string; companionDocPath?: string; knowsProgress?: boolean;
  targetSection?: { id: string; title: string } | null; onClearTargetSection?: () => void; focusRequest?: number; studyTopic?: string;
  fold?: { open: boolean; onChange: (open: boolean) => void }; onClose?: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [owner, setOwnerState] = useState(false);
  const ownerRef = useRef(false);                      // 스트림이 이벤트를 받는 순간의 주인 여부(시작할 때 잡아 두지 않는다)
  const setOwner = (value: boolean) => { ownerRef.current = value; setOwnerState(value); };
  const scrollRef = useRef<HTMLDivElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const requestBody = (question: string) => JSON.stringify({
    doc_path: docPath, ...(companionDocPath && !studyTopic ? { companion_doc_path: companionDocPath } : {}), question,
    ...(targetSection ? { section_id: targetSection.id } : {}),
    ...(studyTopic ? { study_topic: studyTopic } : {}),
  });

  // 입력 칸의 초점 — 잠겨 있으면(답을 받는 중) 미뤄 두었다가 풀리면 준다
  const focusWaitingRef = useRef(false);
  const focusInput = () => {
    const inputElement = inputRef.current;
    if (inputElement === null || inputElement.disabled) { focusWaitingRef.current = true; return; }
    focusWaitingRef.current = false;
    inputElement.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (focusRequest > 0) focusInput();
  }, [focusRequest]);
  useEffect(() => {
    if (busy || !focusWaitingRef.current) return;
    if (mayTakeFocus(panelRef.current)) focusInput();
    else focusWaitingRef.current = false;   // 그 사이 다른 시트를 열었거나 다른 칸에 쓰고 있다 — 나중에 빼앗지 않게 미룬 것도 버린다
  }, [busy]);

  useEffect(() => {                                    // 페이지(doc)별 이력 로드 — 단계 학습의 채팅은 주제별(위키 채팅의 기록을 보이지 않는다)
    const historyAbort = new AbortController();
    setMessages([]);
    const historyQuery = studyTopic ? `study_topic=${encodeURIComponent(studyTopic)}` : `doc_path=${encodeURIComponent(docPath)}`;
    fetch(`/api/chat/history?${historyQuery}`, { signal: historyAbort.signal })
      .then((response) => response.json())
      .then((body) => { if (body.success) setMessages((body.data.messages ?? []).map(historyMessage)); })
      .catch(() => {});
    return () => {
      // 문서를 바꾸거나 패널을 닫으면 진행 중 요청을 끊는다 —
      // 대기 자리를 붙잡지 않고, 늦게 온 응답이 다른 문서 화면을 덮어쓰지 않게
      historyAbort.abort();
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      setBusy(false);
    };
  }, [docPath, studyTopic]);

  useEffect(() => {                                    // 주인인가 — 패널을 그리거나 문서를 옮길 때마다 한 번
    const ownerAbort = new AbortController();
    setOwner(false);
    fetch("/api/owner", { cache: "no-store", signal: ownerAbort.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!ownerAbort.signal.aborted) setOwner(response.ok && body?.success === true && body?.data?.owner === true);
      })
      .catch(() => {});                                // 묻지 못하면 주인이 아니다(닫힌 쪽)
    return () => ownerAbort.abort();
  }, [docPath]);

  // 대화가 바뀌면 끝으로. 칸이 감춰진 동안(닫힌 시트 · 접힌 칸)에는 스크롤되지 않으므로 처음 보일 때로 미룬다 —
  // 그 사이 대화가 바뀌지 않았으면 미룬 것이 없어, 올려 읽던 자리가 남는다
  const endWaitingRef = useRef(false);
  const scrollToEnd = () => {
    const list = scrollRef.current;
    if (list === null) return;
    list.scrollTo({ top: list.scrollHeight });
    if (list.clientHeight > 0) endWaitingRef.current = false;
  };
  useEffect(() => {
    endWaitingRef.current = true;
    scrollToEnd();
  }, [messages]);
  useEffect(scrollToEnd, [fold?.open]);   // 펼 때 끝으로
  useEffect(() => {
    if (scrollRef.current === null || typeof ResizeObserver === "undefined") return;   // jsdom 에는 없다
    const observer = new ResizeObserver(() => { if (endWaitingRef.current) scrollToEnd(); });
    observer.observe(scrollRef.current);
    return () => observer.disconnect();
  }, []);

  const send = async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput(""); setBusy(true);
    fold?.onChange(true);
    setMessages((previous) => [...previous,
      { role: "user", content: question }, { role: "assistant", content: "" }]);
    const streamAbort = new AbortController();
    streamAbortRef.current = streamAbort;
    let answer = initialAnswerState;
    const showAnswer = (next: AnswerState) => {
      answer = next;
      if (streamAbort.signal.aborted) return;     // 떠난 문서의 응답은 화면에 쓰지 않는다
      setMessages((previous) => {
        const updated = [...previous];
        updated[updated.length - 1] = answerMessage(next);
        return updated;
      });
    };
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: requestBody(question),
        signal: streamAbort.signal,
      });
      if (!response.ok || !response.body) throw new Error(String(response.status));
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parse = createSseParser();
      while (!answer.finished) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const event of parse(decoder.decode(value, { stream: true }))) {
          showAnswer(streamReducer(ownerRef.current)(answer, event));   // 받는 순간의 주인 여부가 정하는 것: claude_* · llm_unreachable 의 문구와 단추의 닫힘(escalated 의 안내 · 꼬리표는 방문자도 본다)
        }
      }
      showAnswer(applyStreamCut(answer));           // 끝 표시 없이 닫혔으면 실패로 끝낸다
    } catch {
      showAnswer(applyStreamCut(answer));
    } finally {
      if (streamAbortRef.current === streamAbort) {
        streamAbortRef.current = null;
        setBusy(false);
      }
    }
  };

  const escalate = async () => {
    const lastQuestion = [...messages].reverse().find((m) => m.role === "user")?.content;
    if (!lastQuestion || busy) return;
    setBusy(true);
    setMessages((previous) => [...previous,
      { role: "assistant", content: "Claude에게 물어보는 중… (수십 초 걸릴 수 있어요)", source: "claude" }]);
    try {
      let body = null;
      try {
        const response = await fetch("/api/chat/escalate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: requestBody(lastQuestion),
        });
        body = await response.json().catch(() => null);   // 봉투가 아니면 그 밖의 실패로
      } catch { /* 닿지 못함 — 그 밖의 실패로 */ }
      if (body?.success !== true && body?.error?.code === "owner_only") setOwner(false);   // backend 가 주인이 아니라고 했다 — 단추를 거둔다
      const answer = escalateMessage(body);
      setMessages((previous) => {
        const next = [...previous];
        next[next.length - 1] = answer;
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  const lastIsAnswer = messages.length > 0 &&
    messages[messages.length - 1].role === "assistant" &&
    messages[messages.length - 1].source !== "claude" && !messages[messages.length - 1].escalationClosed && !busy;

  const folded = fold !== undefined && !fold.open;
  const messagesId = useId();
  return (
    <div ref={panelRef} className={styles.panel} data-folded={folded ? (messages.length > 0 ? "messages" : "empty") : undefined}>
      <div className={styles.head}>
        <div className={styles.titleLine}>
          <h2 className={styles.title}>문서에게 질문</h2>
          {fold && (fold.open || messages.length > 0) && (
            <button type="button" className={styles.textButton} aria-expanded={fold.open} aria-controls={messagesId}
                    onClick={() => fold.onChange(!fold.open)}>
              {fold.open ? "대화 접기" : "대화 펼치기"}
            </button>
          )}
          {onClose && <button type="button" className={`${styles.textButton} ${styles.closeButton}`} onClick={onClose}>닫기</button>}
        </div>
        <div className={styles.path}>{docPath}</div>
        {companionDocPath && <div className={styles.path}>함께 보는 글: {companionDocPath.replace(/\.md$/, "")}</div>}
        {targetSection && (
          <div className={styles.target}>
            <span className={styles.targetTitle}>대상: <b>{targetSection.title}</b></span>
            <button type="button" className={styles.clearTarget} aria-label="대상 풀기"
                    onClick={() => { onClearTargetSection?.(); focusInput(); }}>
              ✕
            </button>
          </div>
        )}
      </div>
      <div id={messagesId} ref={scrollRef} className={styles.messages}>
        {messages.length === 0 && (
          <p className={styles.guide}>이 문서 내용에 대해 물어보세요. 답변은 문서를 근거로 로컬 모델이 만듭니다.</p>
        )}
        {messages.map((message, index) => (
          <div key={index} className={message.role === "user" ? styles.mine : styles.answer}>
            {message.source === "claude" && <div className={styles.source}>Claude</div>}
            {message.content}
            {busy && index === messages.length - 1 && message.role === "assistant" && "▌"}
          </div>
        ))}
        {owner && lastIsAnswer && (
          <button type="button" className={`${button.secondary} ${styles.escalate}`} onClick={escalate}>더 정확한 답변 (Claude)</button>
        )}
      </div>
      <form className={styles.form} onSubmit={(event) => { event.preventDefault(); send(); }}>
        <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} className={styles.input}
          placeholder={busy ? "답변 생성 중…" : knowsProgress ? "이 주제의 내 답과 진행을 알고 답합니다" : "질문 입력"}
          disabled={busy} />
        <button type="submit" disabled={busy} className={`${button.secondary} ${styles.send}`}>보내기</button>
      </form>
    </div>
  );
}

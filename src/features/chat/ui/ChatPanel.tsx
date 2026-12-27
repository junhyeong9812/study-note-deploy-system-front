"use client";
import { useEffect, useRef, useState } from "react";
import {
  TRUNCATED_SUFFIX, applyStreamCut, closesEscalation, createSseParser, errorNotice, initialAnswerState, streamReducer, type AnswerState,
} from "../lib/chatStream";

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
 *  fillContainer: 높이를 부모 칸이 정한다(모든 화면이 이것을 쓴다) — 없으면 머리띠 아래 화면 높이에 붙는다.
 *  companionDocPath: 함께 보는 글(분할 창의 왼쪽 글) — 있으면 질문 · 넘김의 본문에 `companion_doc_path` 로 싣고, 없으면 그 칸을 싣지 않는다. 기록은 docPath 에 붙는다.
 *  knowsProgress: 이 주제의 퀴즈 기록이 있다(cs 주제 화면이 퀴즈에서 받아 넘긴다) — 입력 칸의 안내 글자만 바꾼다. 요청의 꼴은 그대로(진행은 backend 가 싣는다).
 *  targetSection: 대상 절(cs 주제 화면의 "이 절에 질문") — 있으면 머리에 `대상: <제목>` 과 "대상 풀기"(onClearTargetSection), 질문 · 넘김의 본문에 `section_id`.
 *    없으면 그 칸을 싣지 않는다. 기록은 그대로 docPath 하나에 붙는다.
 *  focusRequest: 바뀔 때마다 입력 칸에 초점(화면은 옮기지 않는다 — 부르는 쪽이 정한다). "대상 풀기" 뒤에도 입력 칸으로.
 *    답을 받는 중(입력 칸이 잠김)이면 답이 끝난 뒤에 준다.
 *  studyTopic: 단계 학습 화면(`/study/<주제>`)의 채팅 — 있으면 질문 · 넘김의 본문에 `study_topic`(함께 보는 글은 싣지 않는다 — backend 가 422) ·
 *    기록은 `GET /api/chat/history?study_topic=<주제>`(위키 채팅의 기록과 다른 키 — `doc_path` 없이). 없으면 지금 그대로. */
export default function ChatPanel({
  docPath, companionDocPath, fillContainer = false, knowsProgress = false, targetSection = null, onClearTargetSection, focusRequest = 0, studyTopic,
}: {
  docPath: string; companionDocPath?: string; fillContainer?: boolean; knowsProgress?: boolean;
  targetSection?: { id: string; title: string } | null; onClearTargetSection?: () => void; focusRequest?: number; studyTopic?: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [owner, setOwnerState] = useState(false);
  const ownerRef = useRef(false);                      // 스트림이 이벤트를 받는 순간의 주인 여부(시작할 때 잡아 두지 않는다)
  const setOwner = (value: boolean) => { ownerRef.current = value; setOwnerState(value); };
  const scrollRef = useRef<HTMLDivElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);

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
    if (!busy && focusWaitingRef.current) focusInput();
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

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const send = async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput(""); setBusy(true);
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

  return (
    <div style={fillContainer
      ? { display: "flex", flexDirection: "column", height: "100%" }
      : { display: "flex", flexDirection: "column", height: "calc(100vh - var(--header-h))", position: "sticky", top: "var(--header-h)" }}>
      <div style={{ padding: "0.7rem 1rem", borderBottom: "1px solid var(--line)",
                    fontWeight: 700, fontSize: "0.9rem" }}>
        문서에게 질문
        <div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--muted)",
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {docPath}
        </div>
        {companionDocPath && (
          <div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--muted)",
                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            함께 보는 글: {companionDocPath.replace(/\.md$/, "")}
          </div>
        )}
        {targetSection && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400, fontSize: "0.72rem", color: "var(--accent)" }}>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              대상: {targetSection.title}
            </span>
            <button type="button" onClick={() => { onClearTargetSection?.(); focusInput(); }} aria-label="대상 풀기"
              style={{ border: "none", background: "none", color: "var(--muted)", cursor: "pointer", padding: "0 0.2rem", fontSize: "0.8rem" }}>
              ✕
            </button>
          </div>
        )}
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "0.8rem 1rem",
                                    display: "flex", flexDirection: "column", gap: "0.6rem" }}>
        {messages.length === 0 && (
          <p style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
            이 문서 내용에 대해 물어보세요. 답변은 문서를 근거로 로컬 모델이 만듭니다.
          </p>
        )}
        {messages.map((message, index) => (
          <div key={index} style={{
            alignSelf: message.role === "user" ? "flex-end" : "flex-start",
            maxWidth: "92%", padding: "0.5rem 0.75rem", borderRadius: 10,
            fontSize: "0.84rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.55,
            background: message.role === "user" ? "var(--accent-bg)" : "var(--code-bg)",
            border: message.source === "claude" ? "1px solid var(--accent)" : "none",
          }}>
            {message.source === "claude" && (
              <div style={{ fontSize: "0.68rem", color: "var(--accent)", marginBottom: 3 }}>Claude</div>
            )}
            {message.content}
            {busy && index === messages.length - 1 && message.role === "assistant" && "▌"}
          </div>
        ))}
        {owner && lastIsAnswer && (
          <button onClick={escalate}
            style={{ alignSelf: "flex-start", fontSize: "0.75rem", color: "var(--accent)",
                     background: "none", border: "1px solid var(--line)", borderRadius: 6,
                     padding: "0.25rem 0.6rem", cursor: "pointer" }}>
            더 정확한 답변 (Claude)
          </button>
        )}
      </div>
      <form onSubmit={(event) => { event.preventDefault(); send(); }}
        style={{ display: "flex", gap: 6, padding: "0.7rem 0.9rem",
                 borderTop: "1px solid var(--line)" }}>
        <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)}
          placeholder={busy ? "답변 생성 중…" : knowsProgress ? "이 주제의 내 답과 진행을 알고 답합니다" : "질문 입력"}
          disabled={busy}
          style={{ flex: 1, padding: "0.5rem 0.8rem", borderRadius: 8,
                   border: "1px solid var(--line)", background: "var(--code-bg)",
                   color: "var(--fg)", fontSize: "0.85rem", outline: "none" }} />
        <button type="submit" disabled={busy} aria-label="보내기"
          style={{ border: "none", borderRadius: 8, cursor: busy ? "default" : "pointer",
                   background: "var(--accent)", color: "#fff", width: 38, fontSize: "1rem" }}>
          →
        </button>
      </form>
    </div>
  );
}

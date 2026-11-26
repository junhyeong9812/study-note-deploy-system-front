"use client";
import { useEffect, useRef, useState } from "react";
import {
  applyStreamCut, createSseParser, initialAnswerState, streamReducer, type AnswerState,
} from "../lib/chatStream";

interface ChatMessage { role: string; content: string; source?: "local" | "claude" }

const OWNER_ONLY_NOTICE = "이 브라우저는 주인으로 표시되어 있지 않아요.";

/** 우측 채팅 패널 — 현재 문서에 대해 묻는다. 스트림 타자 렌더 + 에스컬레이션 수동 트리거(주인에게만).
 *  주인 여부는 그려진 뒤 front 의 `/api/owner` 로 묻는다(판정은 backend) — 답을 받기 전 · 실패하면 주인이 아니다. 브라우저에 쥐어 두지 않는다.
 *  fillContainer: 높이를 부모 칸이 정한다(cs 주제 화면의 질문 칸) — 없으면 지금처럼 화면 높이에 붙는다(오른쪽 aside · 드로어 · 하단 시트). */
export default function ChatPanel({ docPath, fillContainer = false }: { docPath: string; fillContainer?: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const streamAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {                                    // 페이지(doc)별 이력 로드
    const historyAbort = new AbortController();
    setMessages([]);
    fetch(`/api/chat/history?doc_path=${encodeURIComponent(docPath)}`, { signal: historyAbort.signal })
      .then((response) => response.json())
      .then((body) => { if (body.success) setMessages(body.data.messages); })
      .catch(() => {});
    return () => {
      // 문서를 바꾸거나 패널을 닫으면 진행 중 요청을 끊는다 —
      // 대기 자리를 붙잡지 않고, 늦게 온 응답이 다른 문서 화면을 덮어쓰지 않게
      historyAbort.abort();
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      setBusy(false);
    };
  }, [docPath]);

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
    const applyEvent = streamReducer(owner);           // 꺼졌을 때 Claude 를 말하는 것은 주인에게만
    const showAnswer = (next: AnswerState) => {
      answer = next;
      if (streamAbort.signal.aborted) return;     // 떠난 문서의 응답은 화면에 쓰지 않는다
      setMessages((previous) => {
        const updated = [...previous];
        updated[updated.length - 1] = { ...updated[updated.length - 1], content: next.content };
        return updated;
      });
    };
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ doc_path: docPath, question }),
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
          showAnswer(applyEvent(answer, event));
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
      const response = await fetch("/api/chat/escalate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_path: docPath, question: lastQuestion }),
      });
      const body = await response.json();
      const ownerOnly = !body.success && body.error?.code === "owner_only";
      if (ownerOnly) setOwner(false);                 // backend 가 주인이 아니라고 했다 — 단추를 거둔다
      setMessages((previous) => {
        const next = [...previous];
        next[next.length - 1] = body.success
          ? { role: "assistant", content: body.data.answer, source: "claude" }
          : ownerOnly
          ? { role: "assistant", content: OWNER_ONLY_NOTICE }
          : { role: "assistant", source: "claude",
              content: body.error?.code === "escalate_unavailable"
                ? "지금은 로컬 답변만 가능합니다 (Claude 브리지 오프라인)."
                : "Claude 응답에 실패했습니다." };
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  const lastIsAnswer = messages.length > 0 &&
    messages[messages.length - 1].role === "assistant" &&
    messages[messages.length - 1].source !== "claude" && !busy;

  return (
    <div style={fillContainer
      ? { display: "flex", flexDirection: "column", height: "100%" }
      : { display: "flex", flexDirection: "column", height: "calc(100vh - 53px)", position: "sticky", top: 53 }}>
      <div style={{ padding: "0.7rem 1rem", borderBottom: "1px solid var(--line)",
                    fontWeight: 700, fontSize: "0.9rem" }}>
        문서에게 질문
        <div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--muted)",
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {docPath}
        </div>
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
            fontSize: "0.84rem", whiteSpace: "pre-wrap", lineHeight: 1.55,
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
        <input value={input} onChange={(event) => setInput(event.target.value)}
          placeholder={busy ? "답변 생성 중…" : "질문 입력"}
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

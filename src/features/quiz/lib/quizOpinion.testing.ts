/** 테스트 전용 — 채점 의견(`POST /api/quiz/opinions`)의 스트림과 다시 보기의 `opinion` 칸을 만든다.
 *  사건의 꼴은 채팅과 같다(queued · start · token · done · error — `chatStream.ts` 가 읽는 꼴). 의견의 마지막 줄은 `[권하는 채점: 맞음|부분|틀림]`. */
import { act } from "@testing-library/react";

export type OpinionEvent = [name: string, data: unknown];

/** 사건 하나의 SSE 글 */
export function sseBlock(name: string, data: unknown = {}): string {
  return `event:${name}\ndata:${JSON.stringify(data)}\n\n`;
}

/** 한 번에 다 오는 의견의 스트림 응답 */
export function opinionSse(events: OpinionEvent[]): Response {
  const text = events.map(([name, data]) => sseBlock(name, data)).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** 의견 글 — 본문 줄들 + 마지막 줄의 권하는 채점(없으면 본문만) */
export function opinionText(body: string, suggested: "맞음" | "부분" | "틀림" | null): string {
  return suggested === null ? body : `${body}\n[권하는 채점: ${suggested}]`;
}

/** 모델이 새로 만든 의견 — start · 글을 둘로 나눈 token · done */
export function freshOpinionEvents(text: string): OpinionEvent[] {
  const half = Math.ceil(text.length / 2);
  return [["start", {}], ["token", { text: text.slice(0, half) }], ["token", { text: text.slice(half) }], ["done", {}]];
}

/** 저장된 의견을 다시 냄 — token 하나 + done(backend 의 약속) */
export function storedOpinionEvents(text: string): OpinionEvent[] {
  return [["token", { text }], ["done", {}]];
}

/** 손으로 흘리는 의견의 스트림 — 사건을 하나씩 보내고, 닫거나 끊는다. 받는 쪽이 이미 끊었으면 보내기는 조용히 지나간다 */
export function manualOpinionStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(streamController) { controller = streamController; } });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  return {
    response: () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
    send: async (name: string, data: unknown = {}) => {
      await act(async () => {
        try { controller.enqueue(encoder.encode(sseBlock(name, data))); } catch { /* 받는 쪽이 끊었다 */ }
        await settle();
      });
    },
    close: async () => {
      await act(async () => {
        try { controller.close(); } catch { /* 이미 닫힘 */ }
        await settle();
      });
    },
  };
}

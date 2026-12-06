/** 채점 의견 — front 의 `POST /api/quiz/opinions` 를 부르고 스트림을 읽는다. 사건의 꼴은 채팅과 같다(`createSseParser`).
 *  의견은 믿을 수 없는 모델의 글이다 — 채점을 고르지 않고 보여 주기만 한다. */
import { createSseParser } from "@/features/chat/lib/chatStream";

/** 의견을 받은 끝 — 끝까지 받음 · 다시 청할 수 있음(자리가 참 · 같은 시도의 의견을 만드는 중) · 받지 못함 */
export type OpinionOutcome = "done" | "retryable" | "failed";

export type SuggestedGrade = "맞음" | "부분" | "틀림";

const SUGGESTED_GRADE_LINE = /^\[권하는 채점: (맞음|부분|틀림)\]$/;

/** 의견의 마지막 줄이 `[권하는 채점: X]` 꼴이면 그 줄을 뗀 글과 X — 꼴이 아니면 글 그대로와 null. 가운데 줄은 보지 않는다 */
export function splitSuggestedGrade(opinion: string): { text: string; suggested: SuggestedGrade | null } {
  const trimmed = opinion.trimEnd();
  const lastLineStart = trimmed.lastIndexOf("\n") + 1;
  const matched = SUGGESTED_GRADE_LINE.exec(trimmed.slice(lastLineStart).trim());
  if (matched === null) return { text: opinion, suggested: null };
  return { text: trimmed.slice(0, lastLineStart).trimEnd(), suggested: matched[1] as SuggestedGrade };
}

/** 거절의 봉투에서 다시 청할 수 있는 것 — 503 `busy` · 409 `in_progress`. 봉투가 아닌 몸은 받지 못함 */
async function rejectionOutcome(response: Response): Promise<OpinionOutcome> {
  let code: unknown = null;
  try { code = ((await response.json()) as { error?: { code?: unknown } } | null)?.error?.code; } catch { /* JSON 이 아닌 몸 */ }
  const retryable = (response.status === 503 && code === "busy") || (response.status === 409 && code === "in_progress");
  return retryable ? "retryable" : "failed";
}

/** 시도 하나의 의견을 청한다 — 토큰이 올 때마다 `onToken`. 끝 표시(done) 없이 닫히거나 error 사건이면 받지 못함.
 *  `signal` 이 끊기면 읽기를 멈추고 받지 못함으로 끝낸다(부르는 쪽이 이미 떠났다) */
export async function requestOpinion(attemptId: string, signal: AbortSignal, onToken: (text: string) => void): Promise<OpinionOutcome> {
  try {
    const response = await fetch("/api/quiz/opinions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ attempt_id: attemptId }),
      signal,
    });
    if (!response.ok) return await rejectionOutcome(response);
    if (response.body === null) return "failed";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parse = createSseParser();
    for (;;) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) return "failed";
      for (const event of parse(decoder.decode(value, { stream: true }))) {
        if (event.type === "token") onToken(event.text);
        else if (event.type === "done") return "done";
        else if (event.type === "error") return "failed";
      }
    }
  } catch {
    return "failed";   // 닿지 못함 · 끊음
  }
}

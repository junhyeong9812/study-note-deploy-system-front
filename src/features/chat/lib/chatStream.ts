/** 채팅 SSE 스트림 — backend가 보내는 이벤트(queued·start·token·error·done, 질문을 Claude 로 넘길 때 escalated·truncated)를 읽고 화면 문구로 옮긴다. */

export type ChatStreamEvent =
  | { type: "queued"; position: number }
  | { type: "start" }
  | { type: "token"; text: string }
  | { type: "error"; code: string }
  | { type: "done" }
  | { type: "escalated" }      // 로컬 모델에 연결되지 못해 backend 가 Claude 로 넘겼다(주인 · 방문자 모두)
  | { type: "truncated" };     // Claude 의 답이 길어 뒷부분이 잘렸다

function toEvent(name: string, data: string): ChatStreamEvent | null {
  let payload: Record<string, unknown> = {};
  try { payload = data ? JSON.parse(data) : {}; } catch { return null; }
  switch (name) {
    case "queued": return { type: "queued", position: Number(payload.position) || 1 };
    case "start": return { type: "start" };
    case "token": return typeof payload.text === "string" ? { type: "token", text: payload.text } : null;
    case "error": return { type: "error", code: typeof payload.code === "string" ? payload.code : "internal" };
    case "done": return { type: "done" };
    case "escalated": return { type: "escalated" };
    case "truncated": return { type: "truncated" };
    default: return null;                       // 계약 밖 이벤트·주석 줄은 버린다
  }
}

/** 조각나서 도착하는 SSE 텍스트를 이어 붙여 완성된 이벤트만 돌려준다(빈 줄이 이벤트 경계). */
export function createSseParser() {
  let buffer = "";
  return function feed(chunk: string): ChatStreamEvent[] {
    buffer = (buffer + chunk).replace(/\r\n/g, "\n");   // 이어 붙인 뒤 정규화 — \r 과 \n 이 조각 경계에서 갈려도 된다
    const events: ChatStreamEvent[] = [];
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let name = "message";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) name = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
      }
      const event = toEvent(name, dataLines.join("\n"));
      if (event) events.push(event);
      boundary = buffer.indexOf("\n\n");
    }
    return events;
  };
}

/** 대기 문구 — position은 llm이 알려준 대기 순번(1부터) */
export function queuedNotice(position: number): string {
  return `대기 중 (앞에 ${position}명)`;
}

export const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
/** 넘긴 뒤 스트림이 끊겼을 때 끝에 붙는 한 줄(주인 · 방문자 모두 — backend 는 답을 이력에 먼저 쓰고 보낸다) */
export const CUT_AFTER_ESCALATION_SUFFIX = "\n\n(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)";
/** 잘린 Claude 의 답 끝에 붙는 한 줄(앞의 빈 줄 포함) */
export const TRUNCATED_SUFFIX = "\n\n(답이 길어 뒷부분이 잘렸어요)";

/** Claude 가 답하지 못한 까닭 — 주인에게만(자동 넘김의 `error{code}` 와 단추의 응답이 같은 코드를 쓴다) */
const CLAUDE_NOTICES: Record<string, string> = {
  claude_limit: "오늘 Claude 답변을 다 썼어요.",
  claude_disabled: "지금은 Claude 답변을 꺼 두었어요.",
  claude_busy: "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요.",
  claude_timeout: "Claude 도 응답하지 못했어요.",
  claude_unavailable: "Claude 도 응답하지 못했어요.",
  escalate_failed: "Claude 도 응답하지 못했어요.",
};

/** 오늘 · 지금 Claude 가 답하지 않는 거절 — 그 뒤에는 Claude 단추를 거둔다(다시 눌러도 같은 거절) */
export function closesEscalation(code: string): boolean {
  return code === "claude_limit" || code === "claude_disabled";
}

/** 오류 문구 — 줄이 밀린 것과 서버가 꺼진 것을 구별한다. Claude 를 말하는 것은 주인에게만(모르면 주인이 아닌 쪽) */
export function errorNotice(code: string, owner = false): string {
  switch (code) {
    case "queue_full":
    case "queue_timeout":
      return "지금 질문이 몰려 있어요. 잠시 후 다시 시도해주세요.";
    case "llm_unreachable":
      return owner
        ? "로컬 모델 서버가 꺼져 있어요. 아래 Claude 버튼으로 물어볼 수 있어요."
        : "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요.";
    default:
      return (owner ? CLAUDE_NOTICES[code] : undefined) ?? "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
  }
}

/** 답변 말풍선의 상태 — 이벤트 하나를 받을 때마다 다음 상태로 넘어간다 */
export interface AnswerState {
  content: string;       // 말풍선에 보이는 글 (대기·오류 문구 또는 답변)
  answering: boolean;    // 답변 글자가 한 번이라도 도착했나 — 그 전의 content는 상태 문구다
  finished: boolean;     // done 또는 error로 끝났나
  source?: "claude";     // 말풍선이 Claude 의 것(넘기는 중 · 답) — 있을 때만 싣는다
  escalationClosed?: true;   // 이 말풍선에 단추를 내지 않는다 — Claude 가 오늘 · 지금 답하지 않는 거절 · 넘긴 뒤 끊김 · 주인이 아닐 때 받은 escalated. 있을 때만 싣는다
}

export const initialAnswerState: AnswerState = { content: "", answering: false, finished: false };

function nextAnswerState(state: AnswerState, event: ChatStreamEvent, owner: boolean): AnswerState {
  if (state.finished) return state;
  switch (event.type) {
    case "queued":
      return state.answering || state.source ? state : { ...state, content: queuedNotice(event.position) };
    case "start":
      return state.answering || state.source ? state : { ...state, content: "" };
    case "token":   // 넘기는 중의 안내 문구도 상태 문구다 — 첫 답 글자가 대신한다
      return { ...state, answering: true, content: (state.answering ? state.content : "") + event.text };
    case "escalated":   // 답 글자 전에 한 번만(어긋난 차례는 무시)
      if (state.answering || state.source) return state;
      // 주인 여부와 무관하게 같은 안내 · 출처(방문자의 질문도 Claude 로 넘어간다). 단추는 ChatPanel 이 주인에게만 낸다.
      // 받은 순간 주인이 아니면(판정 전 · 실패 · 방문자) 이 말풍선의 단추를 거둔다 — 판정이 뒤에 참으로 와도, claude_* 거절 · done 뒤에도 내지 않는다
      return owner
        ? { ...state, content: ESCALATED_NOTICE, source: "claude" }
        : { ...state, content: ESCALATED_NOTICE, source: "claude", escalationClosed: true };
    case "truncated":   // Claude 의 답이 온 뒤에만 · 한 번만
      return state.source && state.answering && !state.content.endsWith(TRUNCATED_SUFFIX)
        ? { ...state, content: state.content + TRUNCATED_SUFFIX } : state;
    case "error": {
      if (state.source === "claude" && !event.code.startsWith("claude_")) {
        // 넘긴 뒤 끊김 · Claude 의 거절이 아닌 오류 — 한도를 쓴 답이 이력에 있을 수 있다: 단추를 내지 않고 새로 고치라고 알린다
        return state.answering
          ? { content: state.content + CUT_AFTER_ESCALATION_SUFFIX, answering: true, finished: true, source: "claude", escalationClosed: true }
          : { content: errorNotice("internal") + CUT_AFTER_ESCALATION_SUFFIX, answering: false, finished: true, escalationClosed: true };
      }
      const notice = errorNotice(event.code, owner);
      // 답변이 나오다 끊겼으면 받은 글은 두고 아래에 알린다. 실패는 Claude 의 답이 아니다 — 출처를 뗀다
      const content = state.answering ? `${state.content}\n\n${notice}` : notice;
      const failed: AnswerState = { content, answering: state.answering, finished: true };
      return state.escalationClosed || (owner && closesEscalation(event.code)) ? { ...failed, escalationClosed: true } : failed;
    }
    case "done":
      return { ...state, finished: true };
  }
}

/** 이벤트 하나를 받은 다음 상태 — 주인이 아닌 쪽의 문구(두 인자 그대로: `reduce` 가 넘기는 차례 번호를 받지 않는다) */
export function applyStreamEvent(state: AnswerState, event: ChatStreamEvent): AnswerState {
  return nextAnswerState(state, event, false);
}

/** 주인 여부를 문구에 옮기는 상태 전이 — 주인이면 꺼졌을 때 Claude 단추를 알린다 */
export function streamReducer(owner: boolean): (state: AnswerState, event: ChatStreamEvent) => AnswerState {
  return (state, event) => nextAnswerState(state, event, owner);
}

/** 끝 표시(done·error) 없이 스트림이 닫혔을 때 */
export function applyStreamCut(state: AnswerState): AnswerState {
  return state.finished ? state : applyStreamEvent(state, { type: "error", code: "internal" });
}

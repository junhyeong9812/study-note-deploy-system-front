/** 로드맵에게 묻기의 상태 — `/learn` 의 칸(`RoadmapAgentPanel`)과 푸터의 고지가 함께 읽는다. 브라우저에서만 부른다.
 *  컴포넌트 밖에 두는 까닭: 답을 기다리다 다른 쪽에 다녀와도 기다리는 질문이 남고, 연속으로 눌러도 보내는 질문은 하나다. */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import type { LearningProgress, LearningTopicRef } from "@/features/learning/lib/learningPaths";

export interface RoadmapMessage { role: "user" | "assistant"; content: string; recommendations?: LearningTopicRef[] }
/** 방금 받은 답 — 저장된 것은 다시 받은 대화 안에 있으면 버린다. `position` 은 받을 때의 대화 길이(그 자리에 끼워 보인다) */
interface ReceivedAnswer { question: string; answer: string; recommendations: LearningTopicRef[]; saved: boolean; position: number }

export interface RoadmapState {
  /** 칸이 펼쳐졌나 */
  open: boolean;
  /** backend 가 준 대화 — 받기 전 · 기능이 꺼짐 · 이 주소가 없는 옛 backend 면 null(칸을 그리지 않는다) */
  conversation: { progress: LearningProgress; messages: RoadmapMessage[] } | null;
  /** 기능은 있는데 저장소 장애로 대화를 받지 못했다 */
  loadFailed: boolean;
  receivedAnswers: ReceivedAnswer[];
  /** 답을 기다리는 질문 */
  pendingQuestion: string | null;
  /** 입력 칸의 글 */
  draft: string;
  /** 거절의 까닭과 다음에 할 일 · 답이 잘렸다는 알림 */
  notice: string | null;
  /** 쪽을 그린 뒤 방문자가 바뀌었다 — 쪽의 진행은 앞사람의 것이다 */
  visitorChanged: boolean;
}

export const ROADMAP_QUESTION_MAX_LENGTH = 1_000;

const INITIAL_STATE: RoadmapState = {
  open: false, conversation: null, loadFailed: false, receivedAnswers: [], pendingQuestion: null, draft: "", notice: null, visitorChanged: false,
};

const TRUNCATED_NOTICE = "답이 길어 뒷부분을 잘랐습니다. 더 필요하면 나누어 물어 주세요.";
const NO_ANSWER_NOTICE = "답을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.";
const STORAGE_NOTICE = "학습 기록이나 글을 읽지 못해 답을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.";
/** 거절의 낱말 → 까닭과 다음에 할 일. 없는 낱말은 `NO_ANSWER_NOTICE` */
const REFUSAL_NOTICES: Record<string, string> = {
  daily_limit: "오늘 물을 수 있는 횟수를 다 썼습니다. 내일 다시 열립니다.",
  claude_limit: "Claude 가 답할 수 있는 횟수를 모두 썼습니다. 한 시간쯤 뒤나 내일 다시 보내 주세요.",
  claude_disabled: "지금은 Claude 를 꺼 두어 답할 수 없습니다. 진행과 다음 주제는 이 화면에서 그대로 볼 수 있습니다.",
  claude_busy: "다른 질문에 답하는 중입니다. 잠시 뒤 다시 보내 주세요.",
  claude_timeout: "시간 안에 답이 오지 않았습니다. 잠시 뒤 다시 보내거나 질문을 짧게 줄여 보내 주세요.",
  visitor_changed: "그 사이 로그인 상태나 기록이 바뀌었습니다. 다시 보내 주세요.",
  no_record: "학습 기록이 없어 물을 수 없습니다. 퀴즈를 풀거나 글을 다 읽은 뒤 다시 물어 주세요.",
  storage_unavailable: STORAGE_NOTICE,
  content_unavailable: STORAGE_NOTICE,
  invalid_request: `질문을 보내지 못했습니다. ${ROADMAP_QUESTION_MAX_LENGTH}자 이하로 줄여 다시 보내 주세요.`,
};

let state = INITIAL_STATE;
const listeners = new Set<() => void>();
/** 화면에 선 칸의 수 — 0 이면 `/learn` 을 떠난 것 */
let panels = 0;
/** 마지막으로 보낸 조회의 차례 — 늦게 온 앞의 답이 뒤의 답을 덮지 않게 */
let latestLoad = 0;

function update(changes: Partial<RoadmapState>): void {
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 지금 상태 — 서버 렌더와 이어받기에서는 처음 상태(칸이 없다) */
export function useRoadmapState(): RoadmapState {
  return useSyncExternalStore(subscribe, () => state, () => INITIAL_STATE);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isTopicRefs = (value: unknown): value is LearningTopicRef[] =>
  Array.isArray(value) && value.every((item) => isObject(item) && typeof item.topic === "string" && typeof item.name === "string");
const isMessage = (value: unknown): value is RoadmapMessage =>
  isObject(value) && (value.role === "user" || value.role === "assistant") && typeof value.content === "string" &&
  (value.recommendations === undefined || isTopicRefs(value.recommendations));

const errorCodeOf = (body: unknown): unknown => (body as { error?: { code?: unknown } } | null)?.error?.code;
/** 성공 봉투의 data — 아니면 null */
function dataOf(status: number, body: unknown): Record<string, unknown> | null {
  return status === 200 && isObject(body) && body.success === true && isObject(body.data) ? body.data : null;
}

type ConversationLoad =
  | { kind: "loaded"; conversation: NonNullable<RoadmapState["conversation"]> }
  | { kind: "off" }              // 기능이 꺼짐
  | { kind: "storage_failed" }   // 이 주소가 있는 backend 의 저장소 장애
  | { kind: "unknown" };         // 옛 backend(없는 주소에 500) · 닿지 못함 · 꼴이 틀린 답

async function fetchConversation(): Promise<ConversationLoad> {
  try {
    const { status, body } = await callQuizRoute("/api/learning/roadmap/messages");
    const code = errorCodeOf(body);
    if (status === 503 && (code === "storage_unavailable" || code === "content_unavailable")) return { kind: "storage_failed" };
    const data = dataOf(status, body);
    if (data?.available === false) return { kind: "off" };
    if (data?.available !== true || !Array.isArray(data.messages) || !data.messages.every(isMessage)) return { kind: "unknown" };
    const progress = data.progress;
    if (progress !== "none" && progress !== "loaded" && progress !== "unavailable") return { kind: "unknown" };
    return { kind: "loaded", conversation: { progress, messages: data.messages } };
  } catch {
    return { kind: "unknown" };
  }
}

/** 대화를 받는다. 이미 보이는 대화가 있으면 받지 못해도 그대로 둔다 */
export async function loadRoadmapConversation(): Promise<void> {
  latestLoad += 1;
  const thisLoad = latestLoad;
  const load = await fetchConversation();
  if (thisLoad !== latestLoad) return;
  if (load.kind === "loaded") {
    const { progress, messages } = load.conversation;
    // 저장된 답은 받은 대화에 들어 있을 때만 버린다 — 방금 본 답이 사라지지 않게
    const isIncluded = ({ question }: ReceivedAnswer) => messages.some(({ role, content }) => role === "user" && content === question);
    const receivedAnswers = state.receivedAnswers.filter((received) => !received.saved || (progress === "loaded" && !isIncluded(received)));
    update({ conversation: load.conversation, loadFailed: false, receivedAnswers });
  } else if (load.kind === "off") {
    update({ conversation: null, loadFailed: false });
  } else if (load.kind === "storage_failed" && state.conversation === null) {
    update({ loadFailed: true });
  }
}

/** 칸이 섰다 — 대화를 받는다. 돌려주는 함수는 칸이 떠날 때: 대화는 버리고(돌아오면 다시 받는다) 쓰던 글과 기다리는 질문은 남긴다 */
export function enterRoadmapPanel(): () => void {
  panels += 1;
  void loadRoadmapConversation();
  return () => {
    panels -= 1;
    latestLoad += 1;   // 떠 있던 조회의 답은 버린다
    update({ ...INITIAL_STATE, draft: state.draft, pendingQuestion: state.pendingQuestion, open: state.pendingQuestion !== null });
  };
}

/** 방문자가 바뀌었다(다른 탭의 로그인 · 로그아웃 · 기록 지우기) — 앞사람의 대화를 치우고 다시 받는다 */
export function resetRoadmapVisitor(): void {
  update({
    conversation: state.conversation && { ...state.conversation, messages: [] }, receivedAnswers: [], visitorChanged: true,
  });
  void loadRoadmapConversation();
}

export function setRoadmapOpen(open: boolean): void { update({ open }); }
export function setRoadmapDraft(draft: string): void { update({ draft }); }

type QuestionOutcome = { kind: "answered"; answer: Omit<ReceivedAnswer, "question" | "position">; truncated: boolean } | { kind: "refused"; code: unknown };

async function sendQuestion(question: string): Promise<QuestionOutcome> {
  try {
    const { status, body } = await callQuizRoute("/api/learning/roadmap/questions", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question }),
    });
    const data = dataOf(status, body);
    if (typeof data?.answer !== "string" || typeof data.saved !== "boolean" || typeof data.truncated !== "boolean" || !isTopicRefs(data.recommendations)) {
      return { kind: "refused", code: errorCodeOf(body) };
    }
    return { kind: "answered", answer: { answer: data.answer, recommendations: data.recommendations, saved: data.saved }, truncated: data.truncated };
  } catch {
    return { kind: "refused", code: null };
  }
}

/** 질문 하나를 보낸다 — 기다리는 질문이 있거나 학습 기록이 없으면(읽지 못한 것도) 보내지 않는다. 거절되면 질문을 입력 칸에 돌려놓는다 */
export async function askRoadmap(written: string): Promise<void> {
  const question = written.trim();
  if (question === "" || state.pendingQuestion !== null || state.conversation?.progress !== "loaded") return;
  update({ pendingQuestion: question, notice: null, draft: state.draft.trim() === question ? "" : state.draft });
  const outcome = await sendQuestion(question);
  if (outcome.kind === "answered") {
    const received = { ...outcome.answer, question, position: state.conversation?.messages.length ?? 0 };
    // 떠나 있는 동안 저장된 답은 돌아오면 대화로 받는다 — 저장되지 않은 답만 쥔다
    const kept = received.saved && panels === 0 ? state.receivedAnswers : [...state.receivedAnswers, received];
    update({ pendingQuestion: null, receivedAnswers: kept, notice: outcome.truncated ? TRUNCATED_NOTICE : null });
    if (panels > 0) await loadRoadmapConversation();
    return;
  }
  const code = typeof outcome.code === "string" ? outcome.code : "";
  update({ pendingQuestion: null, draft: state.draft === "" ? question : state.draft, notice: Object.hasOwn(REFUSAL_NOTICES, code) ? REFUSAL_NOTICES[code] : NO_ANSWER_NOTICE });
  if ((code === "visitor_changed" || code === "no_record") && panels > 0) resetRoadmapVisitor();
}

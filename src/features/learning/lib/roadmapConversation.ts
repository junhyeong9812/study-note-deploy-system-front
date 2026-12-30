/** 로드맵에게 묻기의 상태 — `/learn` 의 칸(`RoadmapAgentPanel`)과 푸터의 고지가 함께 읽는다. 브라우저에서만 부른다.
 *  컴포넌트 밖에 두는 까닭: 답을 기다리다 다른 쪽에 다녀와도 기다리는 질문이 남고, 연속으로 눌러도 보내는 질문은 하나다. */
import { useSyncExternalStore } from "react";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { refreshAccount, type Account } from "@/shared/lib/account";
import type { LearningProgress, LearningTopicRef } from "@/features/learning/lib/learningPaths";

export interface RoadmapMessage { role: "user" | "assistant"; content: string; recommendations?: LearningTopicRef[] }
/** 방금 받은 답 — 저장된 것은 다시 받은 대화 안에 있으면 버린다. `position` 은 받을 때의 대화 길이(그 자리에 끼워 보인다 —
 *  대화를 아직 받지 않았으면 `AT_THE_END` 이고, 받을 때 그 길이로 정해진다) */
interface ReceivedAnswer { question: string; answer: string; recommendations: LearningTopicRef[]; saved: boolean; position: number }
const AT_THE_END = Number.POSITIVE_INFINITY;

export interface RoadmapState {
  /** 칸이 펼쳐졌나 */
  open: boolean;
  /** backend 가 준 대화 — 받기 전 · 기능이 꺼짐 · 이 주소가 없는 옛 backend 면 null(칸을 그리지 않는다).
   *  `ofCurrentVisitor` 는 지금 사람에게서 받은 것인가 — 사람이 바뀐 뒤 다시 받기 전에는 거짓(`progress` 가 앞사람의 것이다) */
  conversation: { progress: LearningProgress; messages: RoadmapMessage[]; ofCurrentVisitor: boolean } | null;
  /** 기능은 있는데 저장소 장애로 대화를 받지 못했다 */
  loadFailed: boolean;
  /** 조회의 답(꺼짐 · 실패도)을 한 번은 받았다 — 받기 전에는 칸이 설지 모른다 */
  settled: boolean;
  receivedAnswers: ReceivedAnswer[];
  /** 답을 기다리는 질문 */
  pendingQuestion: string | null;
  /** 답이 오기 전에 끊긴 질문과 보내기 전의 대화 — 답이 늦게 저장됐는지 다시 불러올 때 견준다 */
  disconnected: { question: string; messagesBefore: RoadmapMessage[] } | null;
  /** 입력 칸의 글 */
  draft: string;
  /** 거절의 까닭과 다음에 할 일 · 답이 잘렸다는 알림 */
  notice: string | null;
  /** 대화를 다시 받는 일의 알림 — 불러오는 중 · 받지 못함 */
  loadNotice: string | null;
  /** 쪽을 그린 뒤 방문자가 바뀌었다 — 쪽의 진행은 앞사람의 것이다 */
  visitorChanged: boolean;
  /** backend 가 로그인을 청했다(401) — 화면이 아는 로그인 상태보다 앞선다. 다른 사람이 로그인하면 풀린다 */
  loginRequired: boolean;
}

export const ROADMAP_QUESTION_MAX_LENGTH = 1_000;

const INITIAL_STATE: RoadmapState = {
  open: false, conversation: null, loadFailed: false, settled: false, receivedAnswers: [], pendingQuestion: null, disconnected: null, draft: "",
  notice: null, loadNotice: null, visitorChanged: false, loginRequired: false,
};

/** 보낼 글이 상한을 넘었나 — backend 와 같이 앞뒤 공백을 떼고 코드 포인트로 센다 */
export const isTooLongQuestion = (written: string): boolean => [...written.trim()].length > ROADMAP_QUESTION_MAX_LENGTH;

const LOADING_NOTICE = "대화를 불러오는 중입니다.";
const STILL_FAILED_NOTICE = "이번에도 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
const STALE_CONVERSATION_NOTICE = "학습 기록이나 대화를 다시 읽지 못해 앞서 받은 대화를 보이고 있습니다.";
const TRUNCATED_NOTICE = "답이 길어 뒷부분을 잘랐습니다. 더 필요하면 나누어 물어 주세요.";
const NO_ANSWER_NOTICE = "답을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.";
const NOT_YET_SAVED_NOTICE = "아직 답이 저장되지 않았습니다. 잠시 뒤 다시 확인하거나 질문을 다시 보내 주세요.";
const UNCONFIRMED_PERSON_NOTICE = "답이 저장되지 않았고 로그인 상태도 확인하지 못해 보여 줄 수 없습니다. 잠시 뒤 다시 보내 주세요.";
/** 끊긴 질문이 있는 동안의 글(`disconnected`) — 옆에 "다시 불러오기"를 둔다 */
export const DISCONNECTED_NOTICE = "답을 받지 못했습니다. 연결이 끊긴 사이 답이 늦게 저장될 수 있으니, 잠시 뒤 '다시 불러오기'로 확인해 주세요.";
const STORAGE_NOTICE = "학습 기록이나 글을 읽지 못해 답을 받지 못했습니다. 잠시 뒤 다시 보내 주세요.";
/** 거절의 낱말 → 까닭과 다음에 할 일. 없는 낱말은 `NO_ANSWER_NOTICE` */
const REFUSAL_NOTICES: Record<string, string> = {
  daily_limit: "오늘 물을 수 있는 횟수를 다 썼습니다. 내일 다시 열립니다.",
  daily_limit_all: "오늘 사이트 전체에서 물을 수 있는 횟수를 모두 썼습니다. 내일 다시 열립니다.",
  login_required: "로그인하지 않아 질문을 보내지 못했습니다.",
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
/** 방문자의 세대 — 사람이 바뀌거나 기록이 지워지면 는다. 보낼 때와 다르면 그 답도 거절도 앞사람의 것이라 버린다 */
let visitorGeneration = 0;
/** 마지막으로 알려진 사람 — 모르면 null. 칸이 없는 쪽에서 바뀐 것도 돌아왔을 때 알게 컴포넌트 밖에 둔다 */
let knownPerson: string | null = null;
const ANONYMOUS = "anonymous";
/** 입력 칸의 글(보내지 못해 돌려놓은 질문 포함)을 쓴 사람 — 그때 몰랐으면 null. 로그인하지 않은 동안 남긴 글을 다른 계정에게 보이지 않으려고 둔다 */
let draftAuthor: string | null = null;
let hearsDeletion = false;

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
    return { kind: "loaded", conversation: { progress, messages: data.messages, ofCurrentVisitor: true } };
  } catch {
    return { kind: "unknown" };
  }
}

/** 조회의 답을 상태에 옮긴다 */
function applyLoad(load: ConversationLoad, { retried = false, keepsDraft = false } = {}): void {
  const hasConversation = state.conversation?.progress === "loaded" &&
    (state.conversation.ofCurrentVisitor || state.receivedAnswers.length > 0 || state.pendingQuestion !== null);
  if (load.kind === "off") {
    update({ conversation: null, loadFailed: false, loadNotice: null });
  } else if (load.kind !== "loaded" || load.conversation.progress === "unavailable") {
    // 받지 못했다 — 보이던 대화는 그대로 두고 까닭만 알린다
    if (hasConversation) update({ loadNotice: retried ? STILL_FAILED_NOTICE : STALE_CONVERSATION_NOTICE });
    else if (load.kind === "loaded") update({ conversation: load.conversation, loadFailed: false, loadNotice: retried ? STILL_FAILED_NOTICE : null });
    else update({ loadFailed: state.loadFailed || (load.kind === "storage_failed" && state.conversation === null), loadNotice: retried ? STILL_FAILED_NOTICE : null });
  } else if (load.conversation.progress === "none") {
    // 기록이 없다 — 있던 기록이 지워졌으면(다른 탭) 여기 남은 것은 모두 지워진 기록의 것이다
    const wasNone = state.conversation?.progress === "none";
    if (state.pendingQuestion !== null) visitorGeneration += 1;
    update({
      conversation: load.conversation, loadFailed: false, loadNotice: null, receivedAnswers: [], pendingQuestion: null, disconnected: null,
      draft: keepsDraft || wasNone ? state.draft : "", visitorChanged: state.visitorChanged || state.conversation?.progress === "loaded",
    });
  } else {
    const { messages } = load.conversation;
    // 저장된 답은 받은 대화에 들어 있을 때만 버린다 — 방금 본 답이 사라지지 않게
    const isIncluded = ({ question }: ReceivedAnswer) => messages.some(({ role, content }) => role === "user" && content === question);
    const receivedAnswers = state.receivedAnswers.filter((received) => !received.saved || !isIncluded(received))
      .map((received) => (received.position === AT_THE_END ? { ...received, position: messages.length } : received));
    const { disconnected } = state;
    const lateAnswerCame = disconnected !== null && hasNewAnswer(disconnected.messagesBefore, messages, disconnected.question);
    update({
      conversation: load.conversation, loadFailed: false, receivedAnswers,
      loadNotice: disconnected !== null && !lateAnswerCame && retried ? NOT_YET_SAVED_NOTICE : null,
      // 돌려놓은 질문은 사용자가 고치지 않았을 때만 치운다
      ...(lateAnswerCame ? { disconnected: null, draft: state.draft === disconnected.question ? "" : state.draft } : {}),
    });
  }
}

/** 대화를 받는다. 이미 보이는 대화가 있으면 받지 못해도 그대로 둔다 */
export async function loadRoadmapConversation(options: { retried?: boolean; keepsDraft?: boolean } = {}): Promise<void> {
  latestLoad += 1;
  const thisLoad = latestLoad;
  const load = await fetchConversation();
  if (thisLoad !== latestLoad) return;
  applyLoad(load, options);
  if (!state.settled) update({ settled: true });
}

/** "다시 불러오기" — 부르는 중과 또 실패했음을 알린다 */
export function retryRoadmapConversation(): void {
  update({ loadNotice: LOADING_NOTICE });
  void loadRoadmapConversation({ retried: true });
}

/** 방문자가 바뀌었다(로그인 · 로그아웃 · 기록 지우기) — 앞사람의 대화 · 기다리는 질문 · 쓰던 글을 치우고 다시 받는다.
 *  거절(409 · 401)로 알게 된 것이면 방금 돌려놓은 질문과 그 까닭은 남긴다. 로그인한 것이면 쓰던 글만 남긴다 */
function resetVisitor({ keepsDraft, keepsNotice = keepsDraft }: { keepsDraft: boolean; keepsNotice?: boolean }): void {
  visitorGeneration += 1;
  update({
    conversation: state.conversation && { ...state.conversation, messages: [], ofCurrentVisitor: false },
    receivedAnswers: [], pendingQuestion: null, disconnected: null, loadNotice: null, loginRequired: false,
    draft: keepsDraft ? state.draft || (state.pendingQuestion ?? "") : "",   // 기다리던 질문의 답은 버린다 — 글은 남긴다
    ...(keepsNotice ? {} : { notice: null }),
    // 칸이 막 선 것이면 쪽도 막 받은 것이다 — 앞사람의 진행이 아니다
    visitorChanged: state.visitorChanged || state.conversation !== null || state.loadFailed,
  });
  if (panels > 0) void loadRoadmapConversation({ keepsDraft });
}

/** 로그인 상태를 받았다 — 알던 사람과 다르면 바뀐 것이다. 처음 알게 된 것과 확인하지 못한 것은 바뀐 것이 아니다 */
export function noteRoadmapAccount(account: Account | null | undefined): void {
  if (!account) return;
  const person = account.kind === "member" ? `member ${account.login}` : ANONYMOUS;
  const previous = knownPerson;
  knownPerson = person;
  if (previous === null) draftAuthor = person;   // 누구인지 모르는 채 쓴 글은 처음 알게 된 사람의 것으로 본다
  if (previous === null || previous === person) return;
  // 로그인하지 않은 채 쓴 글은 로그인한 뒤에도 그 사람의 것이다 — 앞서 다른 계정이 쓴 글이면 지운다
  const keepsDraft = draftAuthor === ANONYMOUS || draftAuthor === person;
  draftAuthor = person;
  resetVisitor({ keepsDraft, keepsNotice: false });
}

/** 칸이 섰다 — 대화를 받는다. `deletionEvent` 는 푸터가 기록을 지웠을 때의 window 사건(칸을 떠나 있어도 듣는다).
 *  돌려주는 함수는 칸이 떠날 때: 대화는 버리고(돌아오면 다시 받는다) 쓰던 글 · 기다리는 질문 · 끊긴 질문은 남긴다 */
export function enterRoadmapPanel(deletionEvent: string): () => void {
  panels += 1;
  if (!hearsDeletion) window.addEventListener(deletionEvent, () => resetVisitor({ keepsDraft: false }));
  hearsDeletion = true;
  // 남겨 둔 것이 없으면 앞서 알던 사람과 견줄 것도 없다
  if (state.pendingQuestion === null && state.draft === "" && state.receivedAnswers.length === 0 && state.disconnected === null) knownPerson = null;
  void loadRoadmapConversation();
  return () => {
    panels -= 1;
    latestLoad += 1;   // 떠 있던 조회의 답은 버린다
    const { draft, pendingQuestion, disconnected } = state;
    update({ ...INITIAL_STATE, draft, pendingQuestion, disconnected, open: state.pendingQuestion !== null });
  };
}

export function setRoadmapOpen(open: boolean): void { update({ open }); }
export function setRoadmapDraft(draft: string): void {
  draftAuthor = knownPerson;
  update({ draft });
}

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

/** 답이 오지 않고 끊겼나 — 거절의 낱말이 없거나(닿지 못함 · 앞단의 HTML 오류) 중계가 backend 에 닿지 못했다. 답은 저장됐을 수 있다 */
const isDisconnected = (code: string) => code === "" || code === "backend_unreachable";

/** 보내기 전의 대화 `before` 뒤에 이 질문과 답이 새로 붙었나 — 예전에 한 같은 질문은 아니다(항목 수의 상한에 차면 길이는 같고 글이 밀린다) */
function hasNewAnswer(before: RoadmapMessage[], after: RoadmapMessage[], question: string): boolean {
  // 짝이 하나 늘었으면 그 뒤에 다른 탭의 질문이 더 붙었어도 새 답이다
  const answeredTimes = (messages: RoadmapMessage[]) =>
    messages.filter(({ role, content }, index) => role === "user" && content === question && messages[index + 1]?.role === "assistant").length;
  if (answeredTimes(after) > answeredTimes(before)) return true;
  const [asked, answer] = after.slice(-2);
  if (asked?.role !== "user" || asked.content !== question || answer?.role !== "assistant") return false;
  return after.length === before.length && after.some(({ role, content }, index) => role !== before[index].role || content !== before[index].content);
}

/** 질문 하나를 보낸다 — 로그인하지 않은 것을 알거나, 기다리는 질문이 있거나 학습 기록이 없으면(읽지 못한 것도) 보내지 않는다. 거절되면 질문을 입력 칸에 돌려놓는다.
 *  기다리는 사이 방문자가 바뀌었으면 답도 거절도 버린다 */
export async function askRoadmap(written: string): Promise<void> {
  const question = written.trim();
  if (question === "" || isTooLongQuestion(question) || state.pendingQuestion !== null || state.conversation?.progress !== "loaded") return;
  const generation = visitorGeneration;
  const messagesBefore = state.conversation.messages;
  update({ pendingQuestion: question, disconnected: null, notice: null, loadNotice: null, draft: state.draft.trim() === question ? "" : state.draft });
  if (knownPerson === null) {
    // 보낼 때의 사람을 알아 두어야 저장되지 않은 답이 왔을 때 견줄 수 있다
    noteRoadmapAccount(await refreshAccount());
    if (generation !== visitorGeneration) return;
    if (knownPerson === ANONYMOUS) {
      update({ pendingQuestion: null, draft: state.draft === "" ? question : state.draft, notice: REFUSAL_NOTICES.login_required, loginRequired: true });
      return;
    }
  }
  const personKnown = knownPerson !== null;
  draftAuthor = knownPerson;   // 거절되면 입력 칸으로 돌아오는 글이다
  const outcome = await sendQuestion(question);
  if (generation !== visitorGeneration) {
    // 버린다 — 저장됐다면 서버가 지금 사람의 대화로 준다
    if (panels > 0) await loadRoadmapConversation({ keepsDraft: true });
    return;
  }
  const restoredDraft = () => (state.draft === "" ? question : state.draft);
  if (outcome.kind === "answered") {
    if (!outcome.answer.saved) {
      // 저장되지 않은 까닭이 방문자의 바뀜일 수 있다 — 다른 사람의 화면에 붙이기 전에 확인한다
      const account = await refreshAccount();
      noteRoadmapAccount(account);
      if (generation !== visitorGeneration) return;
      // 보낼 때 누구였는지 몰랐으면 견줄 수 없다. 로그인 기능이 꺼져 있으면 바뀔 사람이 없다
      if (!personKnown && account?.kind !== "off") {
        update({ pendingQuestion: null, draft: restoredDraft(), notice: UNCONFIRMED_PERSON_NOTICE });
        if (panels > 0) await loadRoadmapConversation({ keepsDraft: true });
        return;
      }
    }
    const received = { ...outcome.answer, question, position: state.conversation?.messages.length ?? AT_THE_END };
    // 떠나 있는 동안 저장된 답은 돌아오면 대화로 받는다 — 저장되지 않은 답만 쥔다
    const kept = received.saved && panels === 0 ? state.receivedAnswers : [...state.receivedAnswers, received];
    update({ pendingQuestion: null, receivedAnswers: kept, notice: outcome.truncated ? TRUNCATED_NOTICE : null });
    if (panels > 0) await loadRoadmapConversation();
    return;
  }
  const code = typeof outcome.code === "string" ? outcome.code : "";
  if (isDisconnected(code)) {
    const load = await fetchConversation();
    if (generation !== visitorGeneration) return;
    if (load.kind === "loaded" && load.conversation.progress === "loaded" && hasNewAnswer(messagesBefore, load.conversation.messages, question)) {
      latestLoad += 1;   // 이보다 먼저 떠난 조회에는 이 답이 없을 수 있다
      update({ pendingQuestion: null });
      if (panels > 0) applyLoad(load);
      return;
    }
    update({ pendingQuestion: null, draft: restoredDraft(), disconnected: { question, messagesBefore } });
    return;
  }
  update({ pendingQuestion: null, draft: restoredDraft(), notice: Object.hasOwn(REFUSAL_NOTICES, code) ? REFUSAL_NOTICES[code] : NO_ANSWER_NOTICE });
  if (code === "login_required") {
    // 로그인한 줄 알고 물었으면 세션이 끝난 것이다 — 앞사람의 대화와 진행을 치운다. 돌려놓은 질문은 로그인 상태가 늦게 갱신돼도 남긴다
    const sessionEnded = knownPerson !== null && knownPerson !== ANONYMOUS;
    knownPerson = ANONYMOUS;
    if (!sessionEnded) draftAuthor = ANONYMOUS;
    if (sessionEnded && panels > 0) resetVisitor({ keepsDraft: true });
    update({ loginRequired: true });
    void refreshAccount();
    return;
  }
  if (code !== "visitor_changed" && code !== "no_record") return;
  knownPerson = null;   // 바뀐 것은 이미 알았다 — 로그인 상태가 늦게 갱신돼도 돌려놓은 질문을 또 지우지 않는다
  if (panels > 0) resetVisitor({ keepsDraft: true });
}

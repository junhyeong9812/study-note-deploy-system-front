import { describe, expect, it } from "vitest";
import * as chatStream from "./chatStream";
import { errorNotice, initialAnswerState, streamReducer, type AnswerState } from "./chatStream";

/*
 * 방문자의 질문도 Claude 로(명세 2026-12-03 chat-visitor-escalation §2 불변식 10) — 스트림의 상태 전이.
 * 고정하는 계약:
 * - 주인이 아닌 쪽(`streamReducer(false)` · `applyStreamEvent`)도 `escalated` 를 받으면 주인과 같은 글 · 출처:
 *   글 "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요" · source "claude". 그 뒤 token · truncated · done 도 주인과 같다.
 *   다른 것 하나: `escalationClosed` 가 참이다(그 말풍선에는 판정이 뒤에 참으로 와도 단추를 내지 않는다 — 리뷰 1차).
 * - 넘기지 않았으면(`llm_unreachable`) 지금의 방문자 글 그대로 — 한도 · 남은 횟수 · Claude 를 말하지 않는다.
 * - 넘긴 뒤 Claude 가 거절(`claude_*`)하면 방문자에게는 지금의 일반 실패 글 · 출처 없음 — 주인용 글("오늘 Claude 답변을 다 썼어요" 등)이 아니다.
 * - 주인 쪽의 전이는 지금과 같다(chatStreamEscalate.test.ts 의 주인 테스트가 그대로 지킨다).
 */

const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
const VISITOR_DOWN = "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요.";
const GENERIC_FAILURE = "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
const OWNER_REFUSAL_NOTICES = [
  "오늘 Claude 답변을 다 썼어요.",
  "지금은 Claude 답변을 꺼 두었어요.",
  "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요.",
  "Claude 도 응답하지 못했어요.",
];
const CLAUDE_REFUSALS = ["claude_busy", "claude_limit", "claude_disabled", "claude_timeout", "claude_unavailable"];

type Event = { type: string; [key: string]: unknown };
type State = AnswerState & { source?: string; escalationClosed?: boolean };
const reducer = (owner: boolean) => streamReducer(owner) as unknown as (state: State, event: Event) => State;
const applyStreamEvent = chatStream.applyStreamEvent as unknown as (state: State, event: Event) => State;
const run = (events: Event[], owner: boolean) => events.reduce(reducer(owner), initialAnswerState as State);

describe("방문자 — escalated 를 받으면 주인과 같은 안내 · 출처", () => {
  it("escalated → 안내 문구 · 출처 Claude (대기 뒤에 와도)", () => {
    const state = run([{ type: "queued", position: 1 }, { type: "escalated" }], false);
    expect(state.content).toBe(ESCALATED_NOTICE);
    expect(state.source).toBe("claude");
    expect(state.finished).toBe(false);
  });

  it("주인이 아닌 쪽의 기본 전이(applyStreamEvent)도 같다", () => {
    const state = applyStreamEvent(initialAnswerState as State, { type: "escalated" });
    expect(state.content).toBe(ESCALATED_NOTICE);
    expect(state.source).toBe("claude");
  });

  it.each([
    ["escalated 만", [{ type: "escalated" }]],
    ["escalated → 답 → done", [{ type: "escalated" }, { type: "token", text: "Claude 의 " }, { type: "token", text: "답" }, { type: "done" }]],
    ["escalated → 답 → truncated → done", [{ type: "escalated" }, { type: "token", text: "긴 답" }, { type: "truncated" }, { type: "done" }]],
    ["start → escalated → 답 → done", [{ type: "start" }, { type: "escalated" }, { type: "token", text: "답" }, { type: "done" }]],
  ] as [string, Event[]][])("%s — 방문자의 글 · 출처 · 진행은 주인과 같고, 그 말풍선은 단추를 거둔다(escalationClosed)", (_label, events) => {
    // 리뷰 1차로 바뀜: 전에는 주인과 완전히 같음(toEqual). escalated 를 받은 순간 주인이 아니면 escalationClosed 를 단다 —
    // 판정이 뒤에 참으로 와도 Claude 가 이미 답한 그 말풍선에 단추를 내지 않기 위해(화면은 방문자에게 그대로)
    const { escalationClosed, ...visitorRest } = run(events, false);
    expect(visitorRest).toEqual(run(events, true));
    expect(escalationClosed).toBe(true);
  });

  it("escalated 뒤 답은 안내 문구를 대신하고 출처 Claude 로 끝난다", () => {
    const state = run([{ type: "escalated" }, { type: "token", text: "Claude 의 답" }, { type: "done" }], false);
    expect(state.content).toBe("Claude 의 답");
    expect(state.source).toBe("claude");
    expect(state.finished).toBe(true);
  });
});

describe("방문자 — 넘기지 않았으면 지금의 글", () => {
  it("llm_unreachable → 지금의 방문자 글(한도 · 남은 횟수 · Claude 를 말하지 않는다)", () => {
    const state = run([{ type: "queued", position: 1 }, { type: "start" }, { type: "error", code: "llm_unreachable" }], false);
    expect(state.content).toBe(VISITOR_DOWN);
    expect(state.content).not.toMatch(/claude|한도|남은|회/i);
    expect(state.source).toBeUndefined();
  });
});

describe("방문자 — 넘긴 뒤 Claude 가 거절하면 일반 실패 글", () => {
  it.each(CLAUDE_REFUSALS)("escalated → error{%s} → 일반 실패 글 · 출처 없음 · 주인용 글이 아니다", (code) => {
    const state = run([{ type: "escalated" }, { type: "error", code }], false);
    expect(state.content).toBe(GENERIC_FAILURE);
    expect(state.finished).toBe(true);
    expect(state.source).toBeUndefined();
    for (const notice of OWNER_REFUSAL_NOTICES) expect(state.content).not.toContain(notice);
  });

  it.each(CLAUDE_REFUSALS)("답 글자 뒤 error{%s} → 받은 글 아래에 일반 실패 글", (code) => {
    const state = run([{ type: "escalated" }, { type: "token", text: "부분 답" }, { type: "error", code }], false);
    expect(state.content).toBe(`부분 답\n\n${GENERIC_FAILURE}`);
    for (const notice of OWNER_REFUSAL_NOTICES) expect(state.content).not.toContain(notice);
  });

  it.each(CLAUDE_REFUSALS)("errorNotice(%s) 의 방문자 글은 지금 그대로", (code) => {
    expect(errorNotice(code, false)).toBe(GENERIC_FAILURE);
    expect(errorNotice(code)).toBe(GENERIC_FAILURE);
  });
});

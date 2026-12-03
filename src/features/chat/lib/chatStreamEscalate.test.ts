import { describe, expect, it } from "vitest";
import * as chatStream from "./chatStream";
import { createSseParser, errorNotice, initialAnswerState, streamReducer, type AnswerState } from "./chatStream";

/*
 * ⑪ 5b — 자동 넘김(로컬 모델에 연결되지 못해 backend 가 주인의 질문을 Claude 로 넘김)의 이벤트 해석 · 상태 전이 · 문구. 정본: 명세 §20.3 · §20.5 · §21-4.
 * 고정하는 계약:
 * - 새 이벤트 `escalated{}` → `{type:"escalated"}` · `truncated{}` → `{type:"truncated"}`(계약 안 — 버리지 않는다). 지금의 다섯은 그대로.
 * - 상태(`AnswerState`)에 칸 둘을 **있을 때만** 싣는다(로컬의 상태는 지금과 칸까지 같다):
 *   `source?: "claude"` — 말풍선의 출처가 Claude(꼬리표) · `escalationClosed?: true` — Claude 가 오늘 · 지금 답하지 않는 거절(`claude_limit` · `claude_disabled`)로 끝남(단추를 거둔다).
 * - 주인(`streamReducer(true)`):
 *   `escalated`(답 글자가 오기 전) → 글 "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요" · source "claude".
 *   그 뒤 `token` 은 그 문구를 **대신한다**. `truncated`(답이 온 뒤) → 답 끝에 "\n\n(답이 길어 뒷부분이 잘렸어요)" 한 번. `done` 으로 끝.
 *   `escalated` 뒤 `error{code}` → 글은 그 코드의 문구로 **바뀌고** source 는 없어진다(답이 아니다). 끝 표시 없이 닫히면(applyStreamCut) 지금의 일반 실패 문구 · source 없음.
 *   어긋난 차례(두 번째 `escalated` · 답 글자 뒤의 `escalated` · 답 전의 `truncated`)는 무시한다 — 던지지 않는다.
 * - 주인이 아님(`streamReducer(false)` · `applyStreamEvent`): `escalated` 는 주인과 같은 안내 · 출처(방문자 넘김 명세 2026-12-03 불변식 10 으로 바뀜) · `claude_*` 오류는 일반 실패 문구.
 * - 문구(주인): claude_limit "오늘 Claude 답변을 다 썼어요." · claude_disabled "지금은 Claude 답변을 꺼 두었어요." ·
 *   claude_busy "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요." · claude_timeout · claude_unavailable "Claude 도 응답하지 못했어요."
 */

const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
const TRUNCATED_LINE = "(답이 길어 뒷부분이 잘렸어요)";
const GENERIC_FAILURE = "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
const CLAUDE_NOTICES: Record<string, string> = {
  claude_limit: "오늘 Claude 답변을 다 썼어요.",
  claude_disabled: "지금은 Claude 답변을 꺼 두었어요.",
  claude_busy: "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요.",
  claude_timeout: "Claude 도 응답하지 못했어요.",
  claude_unavailable: "Claude 도 응답하지 못했어요.",
};

// 새 이벤트 · 새 칸은 구현 전의 꼴에 없다 — 테스트가 컴파일되게 넓힌 꼴로 적는다
type Event = { type: string; [key: string]: unknown };
type State = AnswerState & { source?: string; escalationClosed?: boolean };
const reducer = (owner: boolean) => streamReducer(owner) as unknown as (state: State, event: Event) => State;
const applyStreamEvent = chatStream.applyStreamEvent as unknown as (state: State, event: Event) => State;
const applyStreamCut = chatStream.applyStreamCut as unknown as (state: State) => State;
const run = (events: Event[], owner = true) => events.reduce(reducer(owner), initialAnswerState as State);

describe("SSE 해석 — 새 이벤트는 계약 안", () => {
  it("escalated · truncated 를 이벤트로 읽는다(backend 의 꼴 `event:escalated\\ndata:{}` 그대로)", () => {
    const parse = createSseParser();
    const events = parse("event:escalated\ndata:{}\n\nevent:token\ndata:{\"text\":\"답\"}\n\nevent:truncated\ndata:{}\n\nevent:done\ndata:{}\n\n");
    expect(events).toEqual([{ type: "escalated" }, { type: "token", text: "답" }, { type: "truncated" }, { type: "done" }]);
  });

  it("지금의 이벤트와 모르는 이벤트의 처리는 그대로", () => {
    const parse = createSseParser();
    expect(parse("event: queued\ndata: {\"position\":2}\n\nevent: unknown\ndata: {}\n\nevent: start\ndata: {}\n\n"))
      .toEqual([{ type: "queued", position: 2 }, { type: "start" }]);
  });
});

describe("주인 — 자동 넘김의 상태 전이", () => {
  it("escalated → 안내 문구 · 출처 Claude", () => {
    const state = run([{ type: "queued", position: 1 }, { type: "escalated" }]);
    expect(state).toEqual({ content: ESCALATED_NOTICE, answering: false, finished: false, source: "claude" });
  });

  it("escalated 뒤 token 은 안내 문구를 대신한다(덧붙이지 않는다) — done 으로 끝, 출처 Claude", () => {
    const state = run([{ type: "escalated" }, { type: "token", text: "Claude 의 답" }, { type: "done" }]);
    expect(state).toEqual({ content: "Claude 의 답", answering: true, finished: true, source: "claude" });
  });

  it("truncated 면 답 끝에 한 줄 — 두 번 와도 한 번", () => {
    const state = run([{ type: "escalated" }, { type: "token", text: "긴 답" }, { type: "truncated" }, { type: "truncated" }, { type: "done" }]);
    expect(state.content).toBe(`긴 답\n\n${TRUNCATED_LINE}`);
    expect(state.source).toBe("claude");
  });

  it.each(Object.entries(CLAUDE_NOTICES))("escalated 뒤 error{%s} → 그 문구로 바뀌고 출처 표시는 없다", (code, notice) => {
    const state = run([{ type: "escalated" }, { type: "error", code }]);
    expect(state.content).toBe(notice);
    expect(state.finished).toBe(true);
    expect(state.source).toBeUndefined();
  });

  it.each([["claude_limit", true], ["claude_disabled", true], ["claude_busy", undefined], ["claude_timeout", undefined], ["claude_unavailable", undefined]])(
    "error{%s} 뒤 escalationClosed = %s (오늘 · 지금 Claude 가 답하지 않는 거절만)",
    (code, closed) => {
      expect(run([{ type: "escalated" }, { type: "error", code }]).escalationClosed).toBe(closed);
    },
  );

  // 명세 §23 ② 로 바뀜(5b 리뷰 루프 1): 넘김 뒤 끝 표시 없이 닫히면 일반 실패 문구 끝에 끊김 한 줄 · 출처 없음(답 글자가 없었다)
  it("escalated 뒤 끝 표시 없이 닫히면 일반 실패 문구 + 끊김 한 줄 · 출처 없음", () => {
    const state = applyStreamCut(run([{ type: "escalated" }]));
    expect(state.content).toBe(`${GENERIC_FAILURE}\n\n(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)`);
    expect(state.finished).toBe(true);
    expect(state.source).toBeUndefined();
  });

  it("escalated 없이 온 token 은 지금 그대로(로컬) — source 칸이 없다", () => {
    expect(run([{ type: "start" }, { type: "token", text: "로컬 답" }, { type: "done" }]))
      .toEqual({ content: "로컬 답", answering: true, finished: true });
  });

  it("어긋난 차례에서도 던지지 않는다 — 두 번째 escalated · 답 글자 뒤의 escalated · 답 전의 truncated 는 무시", () => {
    expect(run([{ type: "escalated" }, { type: "escalated" }]))
      .toEqual({ content: ESCALATED_NOTICE, answering: false, finished: false, source: "claude" });
    expect(run([{ type: "token", text: "로컬 답" }, { type: "escalated" }]))
      .toEqual({ content: "로컬 답", answering: true, finished: false });
    expect(run([{ type: "escalated" }, { type: "truncated" }]).content).toBe(ESCALATED_NOTICE);
    expect(run([{ type: "token", text: "로컬 답" }, { type: "truncated" }]).content).toBe("로컬 답");
    expect(run([{ type: "escalated" }, { type: "done" }, { type: "escalated" }]).finished).toBe(true);
  });
});

describe("주인이 아님 — 거절의 글은 Claude 를 말하지 않는다", () => {
  // 방문자 넘김(명세 2026-12-03 불변식 10)으로 바뀜: 넘어가면 방문자에게도 주인과 같은 안내 · 출처
  it("escalated 는 주인과 같은 안내 문구 · 출처 Claude", () => {
    const state = run([{ type: "queued", position: 1 }, { type: "escalated" }], false);
    expect(state.content).toBe(ESCALATED_NOTICE);
    expect(state.source).toBe("claude");
    expect(applyStreamEvent(initialAnswerState as State, { type: "escalated" }).source).toBe("claude");
  });

  it.each(Object.keys(CLAUDE_NOTICES))("error{%s} → 일반 실패 문구", (code) => {
    expect(errorNotice(code, false)).toBe(GENERIC_FAILURE);
    expect(errorNotice(code)).toBe(GENERIC_FAILURE);
    expect(run([{ type: "error", code }], false).content).toBe(GENERIC_FAILURE);
  });

  it.each(Object.entries(CLAUDE_NOTICES))("주인에게 errorNotice(%s, true) 는 명세의 문구", (code, notice) => {
    expect(errorNotice(code, true)).toBe(notice);
  });
});

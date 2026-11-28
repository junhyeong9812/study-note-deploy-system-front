import { describe, expect, it } from "vitest";
import * as chatStream from "./chatStream";
import { initialAnswerState, type AnswerState, type ChatStreamEvent } from "./chatStream";

// 주인 여부를 받는 꼴(구현 전에는 인자가 없다 — 테스트가 컴파일되게 꼴만 적는다)
const errorNotice = chatStream.errorNotice as (code: string, owner?: boolean) => string;
const streamReducer = (chatStream as unknown as { streamReducer?: (owner: boolean) => (state: AnswerState, event: ChatStreamEvent) => AnswerState }).streamReducer;
const { applyStreamEvent, applyStreamCut } = chatStream;

/*
 * ⑪ 2c — 꺼졌을 때의 문구가 주인 여부로 갈린다(설계 §6: 주인이 아닌 방문자에게는 Claude 를 말하지 않는다).
 * 고정하는 계약: `errorNotice(code, owner = false)` · `streamReducer(owner)` → `(state, event) => AnswerState`(주인 여부를 문구에 옮기는 상태 전이).
 * 기존 `applyStreamEvent(state, event)` 는 그대로 두 인자이고 주인이 아닌 쪽(닫힌 쪽)의 문구를 낸다 — `events.reduce(applyStreamEvent, …)` 가
 * 셋째 인자로 차례 번호를 넘기므로 셋째 인자를 더하지 않는다. `applyStreamCut(state)` 의 문구는 주인 여부와 무관.
 */

const OWNER_DOWN = "로컬 모델 서버가 꺼져 있어요. 아래 Claude 버튼으로 물어볼 수 있어요.";
const VISITOR_DOWN = "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요.";

describe("꺼졌을 때의 문구 — 주인 여부", () => {
  it("주인이면 지금 문구(아래 Claude 버튼)", () => {
    expect(errorNotice("llm_unreachable", true)).toBe(OWNER_DOWN);
  });

  it("주인이 아니면 Claude 를 말하지 않는 문구", () => {
    expect(errorNotice("llm_unreachable", false)).toBe(VISITOR_DOWN);
    expect(errorNotice("llm_unreachable", false)).not.toMatch(/claude/i);
  });

  it("주인 여부를 넘기지 않으면 주인이 아닌 문구(닫힌 쪽)", () => {
    expect(errorNotice("llm_unreachable")).toBe(VISITOR_DOWN);
  });

  it.each([["queue_full"], ["queue_timeout"], ["internal"], ["upstream"]])("다른 오류(%s)의 문구는 주인 여부와 무관하게 지금 그대로", (code) => {
    const now = code.startsWith("queue")
      ? "지금 질문이 몰려 있어요. 잠시 후 다시 시도해주세요."
      : "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
    expect(errorNotice(code, true)).toBe(now);
    expect(errorNotice(code, false)).toBe(now);
  });

  it("streamReducer(owner) 는 스트림의 error 이벤트에 주인 여부를 옮긴다 — reduce 로 써도 차례 번호가 주인이 되지 않는다", () => {
    expect(streamReducer, "streamReducer 가 없다").toBeTypeOf("function");
    const down: ChatStreamEvent[] = [{ type: "queued", position: 1 }, { type: "start" }, { type: "error", code: "llm_unreachable" }];
    expect(down.reduce(streamReducer!(true), initialAnswerState).content).toBe(OWNER_DOWN);
    expect(down.reduce(streamReducer!(false), initialAnswerState).content).toBe(VISITOR_DOWN);
  });

  it("기존 applyStreamEvent 는 주인이 아닌 쪽의 문구 — reduce 로 써도(차례 번호가 셋째 인자로 와도)", () => {
    const down: ChatStreamEvent[] = [{ type: "queued", position: 1 }, { type: "start" }, { type: "error", code: "llm_unreachable" }];
    expect(down.reduce(applyStreamEvent, initialAnswerState).content).toBe(VISITOR_DOWN);
  });

  it("끝 표시 없이 닫힌 스트림의 문구는 지금 그대로(Claude 를 말하지 않는다)", () => {
    expect(applyStreamCut(initialAnswerState).content).toBe("응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.");
  });
});

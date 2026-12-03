// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * ⑪ 5b 리뷰 루프 1 의 반영(명세 §23) — 주인 쪽에서 Claude 의 답이 로컬의 답처럼 보여 한도를 한 번 더 쓰게 하는 길 둘.
 * ① 이벤트를 **받는 순간**의 주인 여부로 해석한다(스트림을 시작할 때 잡아 두지 않는다):
 *    - 판정이 스트림 도중 참이 되고 그 뒤에 `escalated` 가 오면 → 안내 · 꼬리표 · 답 뒤에 단추 없음.
 *    - `escalated` 를 받은 순간 주인이 아니어도(판정 전 · 실패 · 방문자) → 주인과 같은 안내 · 꼬리표(방문자 넘김 명세 2026-12-03 불변식 10 으로 바뀜)
 *      · **그 말풍선에는 단추를 내지 않는다** — 판정이 뒤에 참으로 와도.
 *    - 판정 전에 물었고 로컬의 답이면 지금 그대로(판정이 참이 되면 단추). 꺼짐 문구도 받는 순간의 주인 여부로.
 * ② 넘김 뒤의 끊김: `escalated` 뒤 끝 표시 없이 닫히거나(소켓 끊김 · 그냥 닫힘) `claude_*` 가 아닌 오류로 끝나면 —
 *    답 글자가 왔으면 꼬리표가 남고 · 없었으면 꼬리표 없음 · 어느 쪽이든 단추 없음 ·
 *    글 끝에 "\n\n(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)"(주인에게만). 답 글자가 없었으면 글은
 *    "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.\n\n(연결이 끊겼어요 — …)". 주인이 아니어도 같다(방문자 넘김 명세 2026-12-03 으로 바뀜 — 방문자의 답도 이력에 남는다).
 *    `claude_*` 거절은 지금 규칙 그대로. 그 뒤 새 질문의 말풍선은 깨끗하다.
 */

const DOC_PATH = "cs/os/process/2-summary.md";
const BUTTON_NAME = "더 정확한 답변 (Claude)";
const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
const CUT_LINE = "(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)";
const GENERIC_FAILURE = "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
const OWNER_DOWN = "로컬 모델 서버가 꺼져 있어요. 아래 Claude 버튼으로 물어볼 수 있어요.";
const LOCAL_HISTORY = [{ role: "user", content: "프로세스란?" }, { role: "assistant", content: "로컬의 답" }];

/** 손으로 흘리는 SSE — 이벤트를 하나씩 보내고, 닫거나 끊는다 */
function manualStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(streamController) { controller = streamController; } });
  return {
    response: () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
    send: async (name: string, data: unknown = {}) => {
      await act(async () => {
        controller.enqueue(encoder.encode(`event:${name}\ndata:${JSON.stringify(data)}\n\n`));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    },
    close: async () => { await act(async () => { controller.close(); await new Promise((resolve) => setTimeout(resolve, 20)); }); },
    cut: async () => { await act(async () => { controller.error(new TypeError("network error")); await new Promise((resolve) => setTimeout(resolve, 20)); }); },
  };
}

function deferredOwner() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((settle) => { resolve = settle; });
  return {
    reply: () => promise,
    answer: async (owner: boolean | "fail") => {
      await act(async () => {
        resolve(owner === "fail" ? backendResponse(500, { success: false, error: { code: "internal_error" } }) : backendResponse(200, { success: true, data: { owner } }));
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    },
  };
}

let calls: BackendCall[] = [];
let ownerReply: () => Response | Promise<Response>;
let chatReplies: (() => Response)[] = [];

beforeEach(() => {
  calls = [];
  chatReplies = [];
  ownerReply = () => backendResponse(200, { success: true, data: { owner: true } });
  fakeFrontRoutes(async (call) => {
    calls.push(call);
    switch (call.url.pathname) {
      case "/api/owner": return ownerReply();
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: LOCAL_HISTORY } });
      case "/api/chat": return chatReplies.shift()!();
      case "/api/chat/escalate": return backendResponse(200, { success: true, data: { answer: "단추의 답", truncated: false } });
      default: return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

async function settle() { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); }); }
async function renderPanel() {
  render(<ChatPanel docPath={DOC_PATH} />);
  await screen.findByText("로컬의 답");
  await settle();
}
async function ask(question: string) {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), question);
  await user.click(screen.getByRole("button", { name: "보내기" }));
}
const button = () => screen.queryByRole("button", { name: BUTTON_NAME, hidden: true });
const escalateCalls = () => calls.filter((call) => call.url.pathname === "/api/chat/escalate");
function hasClaudeTag(text: string | RegExp): boolean {
  return [...screen.getByText(text).children].some((child) => child.textContent === "Claude");
}
/** 마지막 말풍선(답)의 글 — 꼬리표 · 바쁜 동안의 커서를 뺀 것 */
function lastBubbleText(text: string | RegExp): string {
  const bubble = screen.getByText(text);
  return [...bubble.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("").replace(/▌$/, "");
}

describe("① 이벤트를 받는 순간의 주인 여부", () => {
  it("판정이 스트림 도중 참이 되고 그 뒤에 escalated 가 오면 → 안내 · 꼬리표 · 답 뒤에 단추 없음", async () => {
    const owner = deferredOwner();
    ownerReply = owner.reply;
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await stream.send("start");
    await owner.answer(true);
    await stream.send("escalated");
    expect(screen.getByText(new RegExp(`^${ESCALATED_NOTICE}`))).toBeVisible();
    expect(hasClaudeTag(new RegExp(`^${ESCALATED_NOTICE}`))).toBe(true);
    await stream.send("token", { text: "넘김의 답" });
    await stream.send("done");
    await settle();
    expect(hasClaudeTag("넘김의 답")).toBe(true);
    expect(button()).toBeNull();
    expect(escalateCalls()).toEqual([]);
  });

  it.each([
    ["판정이 뒤에 참으로 옴", true as const],
    ["판정이 실패함", "fail" as const],
    ["방문자", false as const],
  ])("escalated 를 받은 순간 판정 전 — %s: 주인과 같은 안내 · 꼬리표, 그 말풍선에는 단추가 없다", async (_label, verdict) => {
    // 방문자 넘김(명세 2026-12-03 불변식 10)으로 바뀜: 전에는 안내 · 꼬리표 없이 답만 · DOM 에 claude 글자 없음
    const owner = deferredOwner();
    ownerReply = owner.reply;
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await stream.send("escalated");
    expect(screen.getByText(new RegExp(`^${ESCALATED_NOTICE}`))).toBeVisible();
    expect(hasClaudeTag(new RegExp(`^${ESCALATED_NOTICE}`))).toBe(true);
    await stream.send("token", { text: "넘김의 답" });
    await stream.send("done");
    await settle();
    await owner.answer(verdict);
    await settle();
    expect(screen.getByText("넘김의 답")).toBeVisible();
    expect(hasClaudeTag("넘김의 답")).toBe(true);
    expect(button()).toBeNull();
    expect(escalateCalls()).toEqual([]);
  });

  it.each(["claude_limit", "claude_disabled", "claude_busy", "claude_timeout", "claude_unavailable"])(
    "escalated 를 받은 순간 판정 전 — 판정이 뒤에 참으로 옴: error{%s} 거절 뒤에도 그 말풍선에는 단추가 없다",
    async (code) => {
      // 리뷰 1차(방문자 넘김 2026-12-03)의 재현: escalated 를 받은 순간 주인이 아니었으면 판정이 뒤에 참이 되어도 단추를 내지 않는다(front README)
      const owner = deferredOwner();
      ownerReply = owner.reply;
      const stream = manualStream();
      chatReplies = [stream.response];
      await renderPanel();
      await ask("다시 물음");
      await stream.send("escalated");
      await stream.send("error", { code });
      await settle();
      await owner.answer(true);
      await settle();
      expect(button()).toBeNull();
      expect(escalateCalls()).toEqual([]);
    },
  );

  it("판정 전에 물었고 로컬의 답이면 지금 그대로 — 판정이 참이 되면 단추가 뜬다", async () => {
    const owner = deferredOwner();
    ownerReply = owner.reply;
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await stream.send("start");
    await stream.send("token", { text: "새 로컬의 답" });
    await stream.send("done");
    await settle();
    expect(button()).toBeNull();
    await owner.answer(true);
    expect(await screen.findByRole("button", { name: BUTTON_NAME })).toBeVisible();
  });

  it("꺼짐(llm_unreachable)도 받는 순간의 주인 여부로 — 판정이 참이 된 뒤에 온 오류면 주인의 문구", async () => {
    const owner = deferredOwner();
    ownerReply = owner.reply;
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await owner.answer(true);
    await stream.send("error", { code: "llm_unreachable" });
    expect(await screen.findByText(OWNER_DOWN)).toBeVisible();
  });
});

describe("② 넘김 뒤의 끊김 — 주인", () => {
  async function escalatedThen(finish: (stream: ReturnType<typeof manualStream>) => Promise<void>, withToken: boolean) {
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await stream.send("escalated");
    if (withToken) await stream.send("token", { text: "넘김의 부분 답" });
    await finish(stream);
    await settle();
  }

  it.each([
    ["소켓이 끊김", (stream: ReturnType<typeof manualStream>) => stream.cut()],
    ["끝 표시 없이 닫힘", (stream: ReturnType<typeof manualStream>) => stream.close()],
    ["error{internal}", (stream: ReturnType<typeof manualStream>) => stream.send("error", { code: "internal" })],
    ["error{upstream}", (stream: ReturnType<typeof manualStream>) => stream.send("error", { code: "upstream" })],
  ])("답 글자 뒤 %s → 꼬리표가 남고 · 끝에 끊김 한 줄 · 단추 없음", async (_label, finish) => {
    await escalatedThen(finish, true);
    expect(lastBubbleText(/^넘김의 부분 답/)).toBe(`넘김의 부분 답\n\n${CUT_LINE}`);
    expect(hasClaudeTag(/^넘김의 부분 답/)).toBe(true);
    expect(button()).toBeNull();
  });

  it.each([
    ["소켓이 끊김", (stream: ReturnType<typeof manualStream>) => stream.cut()],
    ["끝 표시 없이 닫힘", (stream: ReturnType<typeof manualStream>) => stream.close()],
    ["error{internal}", (stream: ReturnType<typeof manualStream>) => stream.send("error", { code: "internal" })],
  ])("답 글자 전 %s → 꼬리표 없음 · 일반 실패 문구 + 끊김 한 줄 · 단추 없음", async (_label, finish) => {
    await escalatedThen(finish, false);
    expect(lastBubbleText(new RegExp(`^${GENERIC_FAILURE}`))).toBe(`${GENERIC_FAILURE}\n\n${CUT_LINE}`);
    expect(hasClaudeTag(new RegExp(`^${GENERIC_FAILURE}`))).toBe(false);
    expect(screen.queryByText(new RegExp(ESCALATED_NOTICE))).toBeNull();
    expect(button()).toBeNull();
  });

  it.each([["claude_busy", true], ["claude_limit", false]])("claude_* 거절(%s)은 지금 규칙 그대로 — 끊김 한 줄 없음 · 단추 %s", async (code, buttonAfter) => {
    await escalatedThen((stream) => stream.send("error", { code }), false);
    expect(document.body.textContent).not.toContain(CUT_LINE);
    if (buttonAfter) expect(button()).toBeVisible();
    else expect(button()).toBeNull();
  });

  it("끊긴 뒤 새 질문의 말풍선은 깨끗하다 — 로컬의 답 · 꼬리표 없음 · 단추 있음", async () => {
    const cutStream = manualStream();
    const localStream = manualStream();
    chatReplies = [cutStream.response, localStream.response];
    await renderPanel();
    await ask("다시 물음");
    await cutStream.send("escalated");
    await cutStream.send("token", { text: "넘김의 부분 답" });
    await cutStream.cut();
    await settle();
    await ask("새 물음");
    await localStream.send("start");
    await localStream.send("token", { text: "새 로컬의 답" });
    await localStream.send("done");
    await settle();
    expect(lastBubbleText("새 로컬의 답")).toBe("새 로컬의 답");
    expect(hasClaudeTag("새 로컬의 답")).toBe(false);
    expect(button()).toBeVisible();
  });
});

describe("② 넘김 뒤의 끊김 — 주인이 아님", () => {
  // 방문자 넘김(명세 2026-12-03 불변식 10 · 11)으로 바뀜: 전에는 일반 문구 · claude 글자 없음. 이제 넘어간 방문자의 말풍선은 주인과 같다
  it("방문자도 주인과 같다 — 꼬리표가 남고 · 끝에 끊김 한 줄 · 단추 없음", async () => {
    ownerReply = () => backendResponse(200, { success: true, data: { owner: false } });
    const stream = manualStream();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    await stream.send("escalated");
    await stream.send("token", { text: "부분 답" });
    await stream.cut();
    await settle();
    expect(lastBubbleText(/^부분 답/)).toBe(`부분 답\n\n${CUT_LINE}`);
    expect(hasClaudeTag(/^부분 답/)).toBe(true);
    expect(button()).toBeNull();
  });
});

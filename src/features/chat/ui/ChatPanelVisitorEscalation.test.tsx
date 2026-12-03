// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * 방문자의 질문도 Claude 로(명세 2026-12-03 chat-visitor-escalation §2 불변식 10) — 방문자의 화면.
 * 고정하는 계약:
 * - 방문자(주인이 아님)가 스트림의 `escalated` 를 받으면 주인과 같은 안내
 *   "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요" 와 말풍선의 꼬리표 "Claude" · 답이 오면 답이 안내를 대신하고 꼬리표가 남는다.
 * - 넘기지 않았으면(`llm_unreachable`) 지금의 글 "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요." — DOM 에 claude · 한도 · 남은 횟수가 없다.
 * - 넘긴 뒤 Claude 가 거절(`claude_*`)하면 지금의 일반 실패 글 — 주인용 글("오늘 Claude 답변을 다 썼어요" 등)이 보이지 않는다.
 * - 단추 "더 정확한 답변 (Claude)" 는 방문자에게 어느 경우에도 DOM 에 없다(Claude 의 답 뒤 · 거절 뒤 · 로컬의 답 뒤).
 * - 방문자는 `/api/chat/escalate` 를 부르지 않는다.
 * - 채팅 칸의 안내문("답변은 문서를 근거로 로컬 모델이 만듭니다")은 고치지 않는다.
 */

const DOC_PATH = "cs/os/process/2-summary.md";
const BUTTON_NAME = "더 정확한 답변 (Claude)";
const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
const VISITOR_DOWN = "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요.";
const GENERIC_FAILURE = "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
const OWNER_REFUSAL_NOTICES = [
  "오늘 Claude 답변을 다 썼어요.",
  "지금은 Claude 답변을 꺼 두었어요.",
  "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요.",
  "Claude 도 응답하지 못했어요.",
];
const EMPTY_PANEL_NOTICE = "이 문서 내용에 대해 물어보세요. 답변은 문서를 근거로 로컬 모델이 만듭니다.";
const LOCAL_HISTORY = [{ role: "user", content: "프로세스란?" }, { role: "assistant", content: "로컬의 답" }];

let calls: BackendCall[] = [];
let history: unknown[] = LOCAL_HISTORY;
let chatReplies: (() => Response)[] = [];

/** backend 의 꼴 그대로(`event:<이름>\ndata:<JSON>`) */
function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** 넘기는 중에 멈춰 있는 스트림 — `finish` 로 답을 보내고 닫는다 */
function heldEscalation() {
  let finish!: () => void;
  const response = () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode("event:escalated\ndata:{}\n\n"));
      finish = () => {
        controller.enqueue(encoder.encode("event:token\ndata:{\"text\":\"방문자가 받은 Claude 의 답\"}\n\nevent:done\ndata:{}\n\n"));
        controller.close();
      };
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
  return { response, finish: () => finish() };
}

beforeEach(() => {
  calls = [];
  history = LOCAL_HISTORY;
  chatReplies = [];
  fakeFrontRoutes(async (call) => {
    calls.push(call);
    switch (call.url.pathname) {
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: history } });
      case "/api/chat": return chatReplies.shift()!();
      default: return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

async function settle() { await new Promise((resolve) => setTimeout(resolve, 30)); }
async function renderPanel(firstText = "로컬의 답") {
  render(<ChatPanel docPath={DOC_PATH} />);
  await screen.findByText(firstText);
  await settle();
}
async function ask(question: string) {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), question);
  await user.click(screen.getByRole("button", { name: "보내기" }));
}
function hasClaudeTag(text: string | RegExp): boolean {
  return [...screen.getByText(text).children].some((child) => child.textContent === "Claude");
}
const button = () => screen.queryByRole("button", { name: BUTTON_NAME, hidden: true });
const escalateCalls = () => calls.filter((call) => call.url.pathname === "/api/chat/escalate");

describe("방문자 — 넘어가면 주인과 같은 안내와 출처", () => {
  it("넘기는 중의 말풍선은 안내 문구 · 꼬리표 Claude, 답이 오면 답이 안내를 대신하고 꼬리표가 남는다", async () => {
    const stream = heldEscalation();
    chatReplies = [stream.response];
    await renderPanel();
    await ask("다시 물음");
    const noticeAtStart = new RegExp(`^${ESCALATED_NOTICE}`);
    expect(await screen.findByText(noticeAtStart)).toBeVisible();
    expect(hasClaudeTag(noticeAtStart)).toBe(true);
    expect(button()).toBeNull();
    stream.finish();
    expect(await screen.findByText("방문자가 받은 Claude 의 답")).toBeVisible();
    await settle();
    expect(hasClaudeTag("방문자가 받은 Claude 의 답")).toBe(true);
    expect(screen.queryByText(new RegExp(ESCALATED_NOTICE))).toBeNull();
  });

  it("잘린 답은 끝에 한 줄 · 꼬리표", async () => {
    chatReplies = [() => sse([["escalated", {}], ["token", { text: "긴 답" }], ["truncated", {}], ["done", {}]])];
    await renderPanel();
    await ask("다시 물음");
    const bubble = await screen.findByText(/긴 답/);
    await settle();
    expect(bubble.textContent).toContain("긴 답\n\n(답이 길어 뒷부분이 잘렸어요)");
    expect(hasClaudeTag(/긴 답/)).toBe(true);
  });
});

describe("방문자 — 넘기지 않았으면 지금의 글", () => {
  it("llm_unreachable → 지금의 방문자 글 · DOM 에 claude · 한도 · 남은 횟수가 없다", async () => {
    chatReplies = [() => sse([["error", { code: "llm_unreachable" }]])];
    await renderPanel();
    await ask("다시 물음");
    expect(await screen.findByText(VISITOR_DOWN)).toBeVisible();
    await settle();
    expect(document.body.innerHTML).not.toMatch(/claude/i);
    expect(document.body.textContent).not.toMatch(/한도|남은/);
    expect(button()).toBeNull();
  });
});

describe("방문자 — 넘긴 뒤 Claude 가 거절하면 일반 실패 글", () => {
  it.each(["claude_busy", "claude_limit", "claude_disabled", "claude_timeout", "claude_unavailable"])(
    "escalated → error{%s} → 일반 실패 글 · 주인용 글 없음 · 꼬리표 없음 · 단추 없음",
    async (code) => {
      chatReplies = [() => sse([["escalated", {}], ["error", { code }]])];
      await renderPanel();
      await ask("다시 물음");
      expect(await screen.findByText(GENERIC_FAILURE)).toBeVisible();
      await settle();
      for (const notice of OWNER_REFUSAL_NOTICES) expect(document.body.textContent).not.toContain(notice);
      expect(hasClaudeTag(GENERIC_FAILURE)).toBe(false);
      expect(screen.queryByText(new RegExp(ESCALATED_NOTICE))).toBeNull();
      expect(button()).toBeNull();
    },
  );
});

describe("방문자 — 단추는 어느 경우에도 없다", () => {
  it.each([
    ["Claude 의 답 뒤", [["escalated", {}], ["token", { text: "Claude 의 답" }], ["done", {}]], "Claude 의 답"],
    ["Claude 의 잘린 답 뒤", [["escalated", {}], ["token", { text: "잘린 답" }], ["truncated", {}], ["done", {}]], /^잘린 답/],
    ["claude_busy 거절 뒤(주인이면 단추가 다시 뜨는 거절)", [["escalated", {}], ["error", { code: "claude_busy" }]], GENERIC_FAILURE],
    ["claude_timeout 거절 뒤", [["escalated", {}], ["error", { code: "claude_timeout" }]], GENERIC_FAILURE],
    ["로컬의 답 뒤", [["start", {}], ["token", { text: "새 로컬의 답" }], ["done", {}]], "새 로컬의 답"],
    ["꺼짐 뒤", [["error", { code: "llm_unreachable" }]], VISITOR_DOWN],
  ] as [string, [string, unknown][], string | RegExp][])("%s → 단추가 DOM 에 없고 /api/chat/escalate 를 부르지 않는다", async (_label, events, shown) => {
    chatReplies = [() => sse(events)];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText(shown);
    await settle();
    expect(button()).toBeNull();
    expect(escalateCalls()).toEqual([]);
  });

  it("Claude 의 답을 받은 뒤 이어서 로컬의 답을 받아도 단추가 없다", async () => {
    chatReplies = [
      () => sse([["escalated", {}], ["token", { text: "Claude 의 답" }], ["done", {}]]),
      () => sse([["start", {}], ["token", { text: "다음 로컬의 답" }], ["done", {}]]),
    ];
    await renderPanel();
    await ask("첫 물음");
    await screen.findByText("Claude 의 답");
    await settle();
    await ask("둘째 물음");
    await screen.findByText("다음 로컬의 답");
    await settle();
    expect(button()).toBeNull();
    expect(escalateCalls()).toEqual([]);
  });

  it("이력의 Claude 답(source claude)을 다시 그려도 꼬리표만 · 단추 없음", async () => {
    history = [...LOCAL_HISTORY, { role: "user", content: "또 물음" }, { role: "assistant", content: "이력의 Claude 답", source: "claude" }];
    await renderPanel("이력의 Claude 답");
    expect(hasClaudeTag("이력의 Claude 답")).toBe(true);
    expect(button()).toBeNull();
  });
});

describe("채팅 칸의 안내문은 그대로", () => {
  it("말풍선이 없을 때의 안내문은 지금 글 그대로", async () => {
    history = [];
    render(<ChatPanel docPath={DOC_PATH} />);
    expect(await screen.findByText(EMPTY_PANEL_NOTICE)).toBeVisible();
  });
});

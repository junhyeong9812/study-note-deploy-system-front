// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * ⑪ 5b — 채팅 패널의 자동 넘김 · 거절 · 단추의 응답 · 이력의 출처. 정본: 명세 §20.3 · §20.4 · §20.5.
 * 고정하는 계약:
 * - 자동 넘김의 답 말풍선에 꼬리표 "Claude"(말풍선 안 첫 줄) · 그 답 뒤에는 "더 정확한 답변 (Claude)" 단추가 없다.
 *   넘기는 중(`escalated` 뒤, 답 전)의 말풍선 = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요" + 꼬리표.
 *   `truncated` 면 답 끝에 "(답이 길어 뒷부분이 잘렸어요)".
 * - 자동 넘김의 거절(`error{claude_*}`): 말풍선은 그 코드의 문구 · 꼬리표 없음. 그 뒤 단추는 —
 *   `claude_limit` · `claude_disabled` 뒤에는 없다(다시 눌러도 같은 거절) · `claude_busy` · `claude_timeout` · `claude_unavailable` 뒤에는 있다(다시 해 볼 수 있다).
 * - 단추의 응답: 200 `{answer, truncated}` → 답(+ 잘림 한 줄) · 꼬리표. 429 `claude_busy` · `claude_limit` · `claude_disabled` · 504 `claude_timeout` ·
 *   503 `escalate_failed`("Claude 도 응답하지 못했어요.") → 자동 넘김과 같은 문구 · 꼬리표 없음 · 단추의 규칙도 같다.
 *   `escalate_unavailable` → "지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다." · `owner_only` · 그 밖은 지금 그대로. 응답이 JSON 이 아니면 "Claude 응답에 실패했습니다."로 끝난다("묻는 중"에 남지 않는다 · 입력이 다시 열린다).
 * - 이력: `source` 가 정확히 "claude" 인 항목만 꼬리표(새로 고친 뒤에도). 다른 값 · 문자열이 아닌 값 · 칸 없음은 꼬리표 없음.
 * - 방문자(주인이 아님): `escalated` 뒤의 답은 주인과 같이 꼬리표 Claude · 단추 없음(방문자 넘김 명세 2026-12-03 불변식 10 으로 바뀜).
 *   `claude_*` 거절은 일반 실패 문구 — DOM 에 "claude" 라는 글자가 없다(2c 그대로).
 */

const DOC_PATH = "cs/os/process/2-summary.md";
const BUTTON_NAME = "더 정확한 답변 (Claude)";
const ESCALATED_NOTICE = "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요";
const TRUNCATED_LINE = "(답이 길어 뒷부분이 잘렸어요)";
const GENERIC_FAILURE = "응답 생성에 실패했습니다. 잠시 후 다시 시도해주세요.";
const NOTICES: Record<string, string> = {
  claude_limit: "오늘 Claude 답변을 다 썼어요.",
  claude_disabled: "지금은 Claude 답변을 꺼 두었어요.",
  claude_busy: "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요.",
  claude_timeout: "Claude 도 응답하지 못했어요.",
  claude_unavailable: "Claude 도 응답하지 못했어요.",
};

type Reply = Response | Error | (() => Response | Promise<Response>);
interface Routes { owner: Reply[]; history: unknown[]; chat: Reply[]; escalate: Reply[] }
let routes: Routes;
let calls: BackendCall[] = [];

/** backend 의 꼴 그대로(`event:<이름>\ndata:<JSON>`) */
function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const ownerAnswer = (owner: unknown) => backendResponse(200, { success: true, data: { owner } });
const LOCAL_HISTORY = [{ role: "user", content: "프로세스란?" }, { role: "assistant", content: "로컬의 답" }];
const DOWN_THEN_CLAUDE: [string, unknown][] = [["escalated", {}], ["token", { text: "자동으로 넘긴 답" }], ["done", {}]];

function answer(reply: Reply | undefined, fallback: () => Response): Promise<Response> | Response {
  if (reply === undefined) return fallback();
  if (reply instanceof Error) throw reply;
  return typeof reply === "function" ? reply() : reply;
}

beforeEach(() => {
  calls = [];
  routes = { owner: [], history: LOCAL_HISTORY, chat: [], escalate: [] };
  fakeFrontRoutes(async (call) => {
    calls.push(call);
    const unexpected = () => backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    switch (call.url.pathname) {
      case "/api/owner": return answer(routes.owner.shift(), () => ownerAnswer(false));
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: routes.history } });
      case "/api/chat": return answer(routes.chat.shift(), unexpected);
      case "/api/chat/escalate": return answer(routes.escalate.shift(), unexpected);
      default: return unexpected();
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
  const view = render(<ChatPanel docPath={DOC_PATH} />);
  await screen.findByText(firstText);
  await settle();
  return view;
}
async function ask(question: string) {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), question);
  await user.click(screen.getByRole("button", { name: "보내기" }));
}
async function pressClaude() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: BUTTON_NAME }));
}
/** 말풍선(글이 든 요소)에 꼬리표 "Claude" 가 있는가 */
function hasClaudeTag(text: string | RegExp): boolean {
  const bubble = screen.getByText(text);
  return [...bubble.children].some((child) => child.textContent === "Claude");
}
const button = () => screen.queryByRole("button", { name: BUTTON_NAME, hidden: true });

describe("자동 넘김 — 주인", () => {
  it("넘기는 중의 말풍선은 안내 문구 · 꼬리표 Claude, 답이 오면 답이 그 문구를 대신한다", async () => {
    routes.owner = [ownerAnswer(true)];
    let finish!: () => void;
    routes.chat = [() => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        controller.enqueue(encoder.encode("event:escalated\ndata:{}\n\n"));
        finish = () => {
          controller.enqueue(encoder.encode("event:token\ndata:{\"text\":\"자동으로 넘긴 답\"}\n\nevent:done\ndata:{}\n\n"));
          controller.close();
        };
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } })];
    await renderPanel();
    await ask("다시 물음");
    // 바쁜 동안 말풍선 끝에 커서(▌)가 붙는다 — 글의 앞부분으로 찾는다
    const noticeAtStart = new RegExp(`^${ESCALATED_NOTICE}`);
    expect(await screen.findByText(noticeAtStart)).toBeVisible();
    expect(hasClaudeTag(noticeAtStart)).toBe(true);
    finish();
    expect(await screen.findByText("자동으로 넘긴 답")).toBeVisible();
    expect(screen.queryByText(new RegExp(ESCALATED_NOTICE))).toBeNull();
  });

  it("자동 넘김의 답에는 꼬리표 Claude 가 붙고, 그 뒤에는 단추가 없다", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.chat = [sse(DOWN_THEN_CLAUDE)];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText("자동으로 넘긴 답");
    await settle();
    expect(hasClaudeTag("자동으로 넘긴 답")).toBe(true);
    expect(button()).toBeNull();
  });

  it("잘린 답은 끝에 한 줄", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.chat = [sse([["escalated", {}], ["token", { text: "긴 답" }], ["truncated", {}], ["done", {}]])];
    await renderPanel();
    await ask("다시 물음");
    const bubble = await screen.findByText(/긴 답/);
    expect(bubble.textContent).toContain(`긴 답\n\n${TRUNCATED_LINE}`);
  });

  it.each([
    ["claude_limit", false], ["claude_disabled", false], ["claude_busy", true], ["claude_timeout", true], ["claude_unavailable", true],
  ])("거절 %s → 그 문구 · 꼬리표 없음 · 단추가 %s", async (code, buttonAfter) => {
    routes.owner = [ownerAnswer(true)];
    routes.chat = [sse([["escalated", {}], ["error", { code }]])];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText(NOTICES[code]);
    await settle();
    expect(hasClaudeTag(NOTICES[code])).toBe(false);
    expect(screen.queryByText(ESCALATED_NOTICE)).toBeNull();
    if (buttonAfter) expect(button()).toBeVisible();
    else expect(button()).toBeNull();
  });

  it("로컬이 살아 있을 때의 답은 지금 그대로 — 꼬리표 없음 · 단추 있음", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.chat = [sse([["start", {}], ["token", { text: "새 로컬 답" }], ["done", {}]])];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText("새 로컬 답");
    await settle();
    expect(hasClaudeTag("새 로컬 답")).toBe(false);
    expect(button()).toBeVisible();
  });
});

describe("자동 넘김 — 방문자", () => {
  // 방문자 넘김(명세 2026-12-03 불변식 10)으로 바뀜: escalated 뒤의 답은 방문자에게도 꼬리표 Claude(전에는 DOM 에 claude 글자 없음)
  it("escalated 뒤 답 → 꼬리표 Claude · 단추 없음", async () => {
    routes.owner = [ownerAnswer(false)];
    routes.chat = [sse(DOWN_THEN_CLAUDE)];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText("자동으로 넘긴 답");
    await settle();
    expect(hasClaudeTag("자동으로 넘긴 답")).toBe(true);
    expect(button()).toBeNull();
  });

  it.each([
    ["escalated 뒤 claude_limit", [["escalated", {}], ["error", { code: "claude_limit" }]] as [string, unknown][], GENERIC_FAILURE],
    ["claude_busy", [["error", { code: "claude_busy" }]] as [string, unknown][], GENERIC_FAILURE],
  ])("%s → DOM 에 claude 라는 글자가 없다", async (_label, events, shown) => {
    routes.owner = [ownerAnswer(false)];
    routes.chat = [sse(events)];
    await renderPanel();
    await ask("다시 물음");
    await screen.findByText(shown);
    await settle();
    expect(document.body.innerHTML).not.toMatch(/claude/i);
    expect(button()).toBeNull();
  });
});

describe("단추의 응답", () => {
  it("200 truncated:true → 답 끝에 한 줄 · 꼬리표", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(200, { success: true, data: { answer: "단추의 답", truncated: true } })];
    await renderPanel();
    await pressClaude();
    const bubble = await screen.findByText(/단추의 답/);
    expect(bubble.textContent).toContain(`단추의 답\n\n${TRUNCATED_LINE}`);
    expect(hasClaudeTag(/단추의 답/)).toBe(true);
  });

  it("200 truncated:false → 답 그대로", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(200, { success: true, data: { answer: "단추의 답", truncated: false } })];
    await renderPanel();
    await pressClaude();
    expect(await screen.findByText("단추의 답")).toBeVisible();
    expect(document.body.textContent).not.toContain(TRUNCATED_LINE);
  });

  it.each([
    [429, "claude_busy", NOTICES.claude_busy, true],
    [429, "claude_limit", NOTICES.claude_limit, false],
    [429, "claude_disabled", NOTICES.claude_disabled, false],
    [504, "claude_timeout", NOTICES.claude_timeout, true],
    [503, "escalate_failed", "Claude 도 응답하지 못했어요.", true],
  ])("%i %s → 자동 넘김과 같은 문구(%s) · 꼬리표 없음 · 단추 다시 있음 = %s", async (status, code, notice, buttonAfter) => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(status, { success: false, error: { code } })];
    await renderPanel();
    await pressClaude();
    await screen.findByText(notice);
    await settle();
    expect(hasClaudeTag(notice)).toBe(false);
    expect(screen.queryByText(/Claude에게 물어보는 중/)).toBeNull();
    if (buttonAfter) expect(button()).toBeVisible();
    else expect(button()).toBeNull();
  });

  it("escalate_unavailable 이면 '지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다.'", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(503, { success: false, error: { code: "escalate_unavailable" } })];
    await renderPanel();
    await pressClaude();
    expect(await screen.findByText("지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다.")).toBeVisible();
  });

  it.each([
    ["HTML", () => new Response("<html>bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["깨진 JSON", () => new Response("{\"success\":tr", { status: 200, headers: { "content-type": "application/json" } })],
    ["닿지 못함", () => { throw new TypeError("Failed to fetch"); }],
  ])("응답이 %s → 'Claude 응답에 실패했습니다.'로 끝난다 — 묻는 중에 남지 않고 입력이 다시 열린다", async (_label, reply) => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [reply];
    await renderPanel();
    await pressClaude();
    expect(await screen.findByText("Claude 응답에 실패했습니다.")).toBeVisible();
    expect(screen.queryByText(/Claude에게 물어보는 중/)).toBeNull();
    expect(screen.getByRole("textbox")).toBeEnabled();
  });
});

describe("이력의 출처", () => {
  it("source:\"claude\" 인 항목은 새로 그려도 꼬리표가 붙고, 그 뒤에는 단추가 없다", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.history = [...LOCAL_HISTORY, { role: "user", content: "또 물음" }, { role: "assistant", content: "예전 Claude 의 답", source: "claude" }];
    await renderPanel("예전 Claude 의 답");
    expect(hasClaudeTag("예전 Claude 의 답")).toBe(true);
    expect(hasClaudeTag("로컬의 답")).toBe(false);
    expect(button()).toBeNull();
  });

  it.each([["대문자 Claude", "Claude"], ["local", "local"], ["숫자", 1], ["참", true], ["객체", { name: "claude" }]])(
    "source 가 %s 이면 꼬리표 없음(닫힌 쪽)",
    async (_label, source) => {
      routes.owner = [ownerAnswer(true)];
      routes.history = [{ role: "user", content: "물음" }, { role: "assistant", content: "이상한 출처의 답", source }];
      await renderPanel("이상한 출처의 답");
      expect(hasClaudeTag("이상한 출처의 답")).toBe(false);
    },
  );
});

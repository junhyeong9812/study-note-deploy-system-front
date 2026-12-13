// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * ⑪ 2c — 채팅 패널의 Claude 단추 · 안내는 주인에게만.
 * 고정하는 계약:
 * - 패널이 그려질 때(마운트마다) 브라우저가 front 의 `GET /api/owner` 를 한 번 부른다. 답이 `{success:true, data:{owner:true}}` 일 때만 주인.
 *   답을 기다리는 동안 · 실패 · 꼴이 틀린 답은 주인이 아니다. 주인 여부를 localStorage · sessionStorage · URL 에 남기지 않는다.
 * - 단추 "더 정확한 답변 (Claude)": 주인이고 지금의 조건(마지막이 Claude 가 아닌 답 · 바쁘지 않음)일 때만 DOM 에 있다. 주인이 아니면 DOM 에 없다(숨김이 아니라 없음).
 * - 꺼졌을 때(스트림의 error `llm_unreachable`): 주인이면 "로컬 모델 서버가 꺼져 있어요. 아래 Claude 버튼으로 물어볼 수 있어요.",
 *   주인이 아니면 "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요." — 방문자의 DOM 에 "Claude" 라는 글자가 없다.
 * - Claude 로 물은 답이 403 `owner_only` 면 말풍선에 "이 브라우저는 주인으로 표시되어 있지 않아요."(Claude 꼬리표 없이) · 그 뒤 주인이 아닌 것으로 — 단추가 사라지고
 *   꺼졌을 때의 문구도 방문자의 것. `escalate_unavailable` → "지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다." · 그 밖의 실패 문구는 지금 그대로.
 * - 서버 렌더(HTML)에는 주인 여부도 Claude 단추도 없다(`/api/owner` 는 브라우저만 부른다).
 */

const DOC_PATH = "cs/os/process/2-summary.md";
const BUTTON_NAME = "더 정확한 답변 (Claude)";
const OWNER_DOWN = "로컬 모델 서버가 꺼져 있어요. 아래 Claude 버튼으로 물어볼 수 있어요.";
const VISITOR_DOWN = "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요.";
const OWNER_ONLY_NOTICE = "이 브라우저는 주인으로 표시되어 있지 않아요.";

type Reply = Response | Error | (() => Response | Promise<Response>);
interface Routes { owner: Reply[]; history: unknown[]; chat: Reply[]; escalate: Reply[] }
let routes: Routes;
let calls: BackendCall[] = [];

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const ownerAnswer = (owner: unknown) => backendResponse(200, { success: true, data: { owner } });
const LOCAL_HISTORY = [{ role: "user", content: "프로세스란?" }, { role: "assistant", content: "로컬의 답", source: "local" }];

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
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const ownerCalls = () => calls.filter((call) => call.url.pathname === "/api/owner");
async function settle() { await new Promise((resolve) => setTimeout(resolve, 30)); }
async function renderPanel(): Promise<ReturnType<typeof render>> {
  const view = render(<ChatPanel docPath={DOC_PATH} />);
  await screen.findByText("로컬의 답");
  await settle();
  return view;
}
async function ask(question: string) {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), question);
  await user.click(screen.getByRole("button", { name: "보내기" }));
  return user;
}

describe("주인 여부를 묻는 때", () => {
  it("패널이 그려질 때 /api/owner 를 한 번 부른다(GET)", async () => {
    routes.owner = [ownerAnswer(true)];
    await renderPanel();
    expect(ownerCalls().map((call) => call.method)).toEqual(["GET"]);
  });

  it("다시 그려지면(마운트) 다시 묻는다 — 주인 여부를 브라우저에 쥐어 두지 않는다", async () => {
    routes.owner = [ownerAnswer(true), ownerAnswer(false)];
    const first = await renderPanel();
    expect(await screen.findByRole("button", { name: BUTTON_NAME })).toBeInTheDocument();
    first.unmount();
    await renderPanel();
    expect(ownerCalls()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: BUTTON_NAME })).toBeNull();
  });
});

describe("Claude 단추 — 주인에게만", () => {
  it("주인이면 마지막이 로컬의 답일 때 단추가 보인다", async () => {
    routes.owner = [ownerAnswer(true)];
    await renderPanel();
    expect(await screen.findByRole("button", { name: BUTTON_NAME })).toBeVisible();
  });

  it("주인이어도 마지막이 Claude 의 답이면 단추가 없다(지금 조건 그대로)", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.history = [...LOCAL_HISTORY, { role: "assistant", content: "Claude 의 답", source: "claude" }];
    render(<ChatPanel docPath={DOC_PATH} />);
    await screen.findByText("Claude 의 답");
    await settle();
    expect(screen.queryByRole("button", { name: BUTTON_NAME })).toBeNull();
  });

  it.each([
    ["주인이 아님", () => ownerAnswer(false)],
    ["owner 가 글자 \"true\"", () => ownerAnswer("true")],
    ["실패 봉투", () => backendResponse(200, { success: false, error: { code: "x" } })],
    ["500", () => backendResponse(500, { success: false, error: { code: "internal_error" } })],
    ["봉투가 아님", () => new Response("<html></html>", { status: 502 })],
    ["닿지 못함", () => { throw new TypeError("Failed to fetch"); }],
  ])("%s → 단추가 DOM 에 없고, 방문자의 DOM 에 Claude 라는 글자가 없다", async (_label, reply) => {
    routes.owner = [reply];
    await renderPanel();
    expect(screen.queryByRole("button", { name: BUTTON_NAME, hidden: true })).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/claude/i);
  });

  it("주인 여부를 기다리는 동안은 단추가 없다", async () => {
    routes.owner = [() => new Promise<Response>(() => undefined)];
    await renderPanel();
    expect(screen.queryByRole("button", { name: BUTTON_NAME, hidden: true })).toBeNull();
  });
});

describe("꺼졌을 때의 문구", () => {
  it("주인 — 로컬 모델이 꺼지면 '아래 Claude 버튼으로' 문구와 단추", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.chat = [sse([["error", { code: "llm_unreachable" }]])];
    await renderPanel();
    await ask("다시 물음");
    expect(await screen.findByText(OWNER_DOWN)).toBeVisible();
    expect(await screen.findByRole("button", { name: BUTTON_NAME })).toBeVisible();
  });

  it("방문자 — Claude 를 말하지 않는 문구 · 단추 없음", async () => {
    routes.owner = [ownerAnswer(false)];
    routes.chat = [sse([["error", { code: "llm_unreachable" }]])];
    await renderPanel();
    await ask("다시 물음");
    expect(await screen.findByText(VISITOR_DOWN)).toBeVisible();
    expect(screen.queryByRole("button", { name: BUTTON_NAME, hidden: true })).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/claude/i);
  });

  it("방문자 — 줄이 밀린 문구는 지금 그대로", async () => {
    routes.owner = [ownerAnswer(false)];
    routes.chat = [sse([["error", { code: "queue_full" }]])];
    await renderPanel();
    await ask("다시 물음");
    expect(await screen.findByText("지금 질문이 몰려 있어요. 잠시 후 다시 시도해주세요.")).toBeVisible();
  });
});

describe("Claude 로 물은 답의 실패", () => {
  it("403 owner_only → '이 브라우저는 주인으로 표시되어 있지 않아요.'(Claude 꼬리표 없이) · 그 뒤 단추가 사라지고 꺼짐 문구도 방문자의 것", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(403, { success: false, error: { code: "owner_only" } })];
    routes.chat = [sse([["start", {}], ["token", { text: "새 로컬의 답" }], ["done", {}]]), sse([["error", { code: "llm_unreachable" }]])];
    await renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: BUTTON_NAME }));
    const notice = await screen.findByText(OWNER_ONLY_NOTICE);
    expect(notice.closest("div")?.textContent).toBe(OWNER_ONLY_NOTICE);
    await ask("다른 물음");
    await screen.findByText("새 로컬의 답");
    await settle();
    expect(screen.queryByRole("button", { name: BUTTON_NAME, hidden: true })).toBeNull();
    await ask("또 다른 물음");
    expect(await screen.findByText(VISITOR_DOWN)).toBeVisible();
  });

  it("escalate_unavailable 이면 '지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다.'", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(503, { success: false, error: { code: "escalate_unavailable" } })];
    await renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: BUTTON_NAME }));
    expect(await screen.findByText("지금은 Claude에게 물을 수 없어 로컬 답변만 가능합니다.")).toBeVisible();
  });

  it("그 밖의 실패 문구는 지금 그대로", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(502, { success: false, error: { code: "upstream" } })];
    await renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: BUTTON_NAME }));
    expect(await screen.findByText("Claude 응답에 실패했습니다.")).toBeVisible();
  });

  it("Claude 로 물을 때 주인을 정하는 것을 보내지 않는다 — 몸은 doc_path · question 뿐", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.escalate = [backendResponse(200, { success: true, data: { answer: "Claude 의 새 답" } })];
    await renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: BUTTON_NAME }));
    await screen.findByText("Claude 의 새 답");
    const escalateCall = calls.find((call) => call.url.pathname === "/api/chat/escalate")!;
    expect(JSON.parse(escalateCall.body)).toEqual({ doc_path: DOC_PATH, question: "프로세스란?" });
    expect([...escalateCall.url.searchParams.keys()]).toEqual([]);
  });
});

describe("주인 여부가 새지 않는다", () => {
  it("주인 여부를 localStorage · sessionStorage · URL 에 남기지 않는다", async () => {
    routes.owner = [ownerAnswer(true)];
    const before = window.location.href;
    await renderPanel();
    await screen.findByRole("button", { name: BUTTON_NAME });
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.location.href).toBe(before);
  });

  it("서버 렌더의 HTML 에는 Claude 단추 · 안내가 없고, 그리는 동안 /api/owner 를 부르지 않는다", async () => {
    const serverModule = "react-dom/server";
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const html = renderToString(<ChatPanel docPath={DOC_PATH} />);
    expect(html).not.toMatch(/claude/i);
    expect(html).not.toMatch(/owner/i);
    expect(ownerCalls()).toEqual([]);
  });

  it("주인의 화면에서도 단추는 그려진 뒤에야 생긴다 — 첫 그리기에는 없다", async () => {
    routes.owner = [ownerAnswer(true)];
    routes.history = LOCAL_HISTORY;
    render(<ChatPanel docPath={DOC_PATH} />);
    expect(screen.queryByRole("button", { name: BUTTON_NAME, hidden: true })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: BUTTON_NAME })).toBeVisible());
  });
});

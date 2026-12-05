// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import PaneReader from "./PaneReader";

/*
 * 분할 창의 질문 · 채팅 — 리뷰 반영(명세 2026-12-06 pane-quiz-chat-layout T2).
 * - 연 탭은 살아 있다: 고르지 않은 탭은 숨길 뿐 — 쓰던 퀴즈 답 · 받던 채팅 답이 사라지지 않고, 퀴즈를 다시 부르지 않는다.
 *   채팅은 처음 고를 때 그린다(쓰지 않으면 기록 요청을 내지 않는다).
 * - 왼쪽 창의 링크로 B 를 C 로 바꾸면 단추 · 퀴즈 · 채팅이 C 로(companion 은 A).
 * - 같은 글이 두 창에 열리면 함께 보는 글은 싣지 않는다.
 * - 탭 목록은 ← / → 로 선택과 초점을 옮긴다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_MARKDOWN = [
  "# 2단계 커밋",
  "",
  "- [사가 주제](../15-saga/)",
  "- [아웃박스 주제](../16-outbox/)",
  "- [나 자신](2-summary.md)",
].join("\n");
const SAGA_REQUEST = "cs/distributed/15-saga.md";
const SAGA_DOC = "cs/distributed/15-saga/2-summary.md";
const SAGA_TOPIC = "cs/distributed/15-saga";
const OUTBOX_REQUEST = "cs/distributed/16-outbox.md";
const OUTBOX_DOC = "cs/distributed/16-outbox/2-summary.md";
const OUTBOX_TOPIC = "cs/distributed/16-outbox";

const docEnvelope = (path: string, markdown: string) => ({
  success: true, data: { path, topic: path.split("/").slice(0, -1).join("/"), subject: "", doc_kind: "summary", form: "chapter", markdown },
});

/** 손으로 흘리는 SSE — 닫지 않으면 스트림이 계속 오는 중이다 */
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
  };
}

let calls: BackendCall[];
let chatStream: ReturnType<typeof manualStream> | null;

beforeEach(() => {
  chatStream = null;
  ({ calls } = fakeFrontRoutes((call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc": {
        const path = call.url.searchParams.get("path") ?? "";
        if (path === SAGA_REQUEST) return backendResponse(200, docEnvelope(SAGA_DOC, "# 사가 정리\n\n본문"));
        if (path === OUTBOX_REQUEST) return backendResponse(200, docEnvelope(OUTBOX_DOC, "# 아웃박스 정리\n\n본문"));
        return backendRejection(404, "unexpected_path");
      }
      case "/api/quiz/questions": {
        const topic = call.url.searchParams.get("topic") ?? "";
        return backendResponse(200, { success: true, data: {
          topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
          progress: "none", questions: [{ number: 1, group: null, text: `퀴즈 질문: ${topic}`, hash: "e".repeat(64), status: null }],
        } });
      }
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": {
        const text = "event:token\ndata:{\"text\":\"답\"}\n\nevent:done\ndata:{}\n\n";
        return chatStream ? chatStream.response() : new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      default: return backendRejection(404, "unexpected_path");
    }
  }));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderReader() {
  const layout: LayoutApi = {
    treeOpen: true, chatOpen: true, chatAvailable: true, drawerOpen: false,
    toggleTree: () => {}, toggleChat: () => {}, reportPane: vi.fn(),
  };
  render(
    <LayoutContext.Provider value={layout}>
      <PaneReader initialPath={STARTING_DOC} initialMarkdown={STARTING_MARKDOWN} />
    </LayoutContext.Provider>,
  );
}

async function openSaga() {
  renderReader();
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name: "사가 주제" }));
  await screen.findByRole("heading", { name: "사가 정리" });
  const list = await screen.findByRole("tablist", { name: "질문과 채팅" });
  return { user, list };
}

const quizTopicsRequested = () => calls
  .filter((call) => call.url.pathname === "/api/quiz/questions")
  .map((call) => call.url.searchParams.get("topic"));
const chatHistoryDocPaths = () => calls
  .filter((call) => call.url.pathname === "/api/chat/history")
  .map((call) => call.url.searchParams.get("doc_path"));
const postedChats = () => calls.filter((call) => call.url.pathname === "/api/chat" && call.method === "POST");
const quizChoices = () => screen.getByRole("group", { name: "퀴즈를 풀 글" });

describe("연 탭은 살아 있다 — 고르지 않은 탭은 숨길 뿐", () => {
  it("질문 탭의 답 칸에 쓴 글은 채팅 탭에 갔다 와도 그대로이고 퀴즈를 다시 부르지 않는다", async () => {
    const { user, list } = await openSaga();
    const answerBox = await screen.findByLabelText("답");
    await user.type(answerBox, "쓰던 답");
    const quizRequestsBefore = quizTopicsRequested().length;
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByLabelText("답")).not.toBeVisible();
    await user.click(within(list).getByRole("tab", { name: "질문" }));
    expect(screen.getByLabelText("답")).toHaveValue("쓰던 답");
    expect(quizTopicsRequested()).toHaveLength(quizRequestsBefore);
    expect(quizTopicsRequested()).toEqual([SAGA_TOPIC]);
  });

  it("채팅의 답이 오는 중에 질문 탭으로 가도 요청이 끊기지 않고, 돌아오면 답이 이어져 있다", async () => {
    chatStream = manualStream();
    const { user, list } = await openSaga();
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await user.type(within(panel).getByRole("textbox"), "오는 중의 질문");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(postedChats()).toHaveLength(1));
    await chatStream.send("token", { text: "앞부분" });
    await user.click(within(list).getByRole("tab", { name: "질문" }));
    await chatStream.send("token", { text: " 뒷부분" });
    expect(postedChats()[0].signal.aborted).toBe(false);
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    expect(await within(screen.getByRole("tabpanel")).findByText(/앞부분 뒷부분/)).toBeInTheDocument();
  });
});

describe("창의 짝이 바뀌면 단추 · 퀴즈 · 채팅이 새 짝을 따른다", () => {
  it("왼쪽 창의 링크로 B 를 C 로 바꾸면 눌린 단추 · 퀴즈 · 채팅 기록이 C 이고 함께 보는 글은 A 다", async () => {
    const { user } = await openSaga();
    await waitFor(() => expect(quizTopicsRequested()).toEqual([SAGA_TOPIC]));
    const leftSection = screen.getByRole("heading", { name: "2단계 커밋" }).closest("section")!;
    await user.click(within(leftSection).getByRole("link", { name: "아웃박스 주제" }));
    await screen.findByRole("heading", { name: "아웃박스 정리" });
    expect(screen.queryByRole("heading", { name: "사가 정리" })).toBeNull();
    await screen.findByRole("tablist", { name: "질문과 채팅" });
    expect(within(quizChoices()).getAllByRole("button").map((button) => button.textContent)).toEqual(["14-two-phase", "16-outbox"]);
    expect(within(quizChoices()).getByRole("button", { name: "16-outbox" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(quizTopicsRequested()).toEqual([SAGA_TOPIC, OUTBOX_TOPIC]));

    await user.click(screen.getByRole("tab", { name: "채팅" }));
    await waitFor(() => expect(chatHistoryDocPaths().at(-1)).toBe(OUTBOX_DOC));
    const panel = screen.getByRole("tabpanel");
    await user.type(within(panel).getByRole("textbox"), "C 와 A");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(postedChats()).toHaveLength(1));
    expect(JSON.parse(postedChats()[0].body)).toEqual({ doc_path: OUTBOX_DOC, companion_doc_path: STARTING_DOC, question: "C 와 A" });

    // 이미 불러온 B 로 다시 바꾸면(불러오는 동안이 없다) 단추 · 퀴즈가 B 로 돌아온다
    await user.click(within(leftSection).getByRole("link", { name: "사가 주제" }));
    await screen.findByRole("heading", { name: "사가 정리" });
    expect(within(quizChoices()).getByRole("button", { name: "15-saga" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
  });

  it("같은 글이 두 창에 열리면 채팅 본문에 companion_doc_path 칸이 없다", async () => {
    renderReader();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "나 자신" }));
    await waitFor(() => expect(screen.getAllByRole("heading", { name: "2단계 커밋" })).toHaveLength(2));
    const list = await screen.findByRole("tablist", { name: "질문과 채팅" });
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await user.type(within(panel).getByRole("textbox"), "같은 글");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(postedChats()).toHaveLength(1));
    const body = JSON.parse(postedChats()[0].body);
    expect(body).toEqual({ doc_path: STARTING_DOC, question: "같은 글" });
    expect(Object.keys(body)).not.toContain("companion_doc_path");
  });
});

describe("탭 목록의 키보드", () => {
  it("→ · ← 로 선택과 초점이 옆 탭으로 옮겨진다(끝에서는 처음으로 돈다)", async () => {
    const { user, list } = await openSaga();
    const quizTab = within(list).getByRole("tab", { name: "질문" });
    const chatTab = within(list).getByRole("tab", { name: "채팅" });
    quizTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(chatTab).toHaveAttribute("aria-selected", "true");
    expect(chatTab).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(quizTab).toHaveAttribute("aria-selected", "true");
    expect(quizTab).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(chatTab).toHaveAttribute("aria-selected", "true");
    expect(chatTab).toHaveFocus();
  });
});

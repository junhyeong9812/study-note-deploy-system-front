// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import PaneReader from "./PaneReader";

/*
 * 분할 창 안의 질문 · 채팅(명세 2026-12-06 pane-quiz-chat-layout — T2).
 * - 링크로 B 글을 열면 맨 위(오른쪽) 창 안, 글 아래에 탭 목록 "질문과 채팅"(탭 "질문" · "채팅")이 생긴다. 왼쪽 창 · 창 하나일 때 · 불러오는 동안 · 오류일 때는 없다.
 * - 질문 탭: 묶음 "퀴즈를 풀 글" 안에 퀴즈가 되는 글(A 다음 B)마다 주제 폴더 이름의 단추(aria-pressed). 처음 눌린 쪽은 B(B 가 안 되면 A).
 *   고른 주제로 퀴즈가 돈다 — `/api/quiz/questions?topic=<주제>` 요청으로 본다.
 * - 둘 다 퀴즈가 안 되면 "채팅" 탭만 · 채팅이 열려 있다.
 * - 채팅 탭: `POST /api/chat` 의 본문 = { doc_path: B, companion_doc_path: A, question } · 기록 = `/api/chat/history?doc_path=B` · 넘김에도 companion_doc_path.
 * - 창이 셋 이상이면 보이는 두 창(왼쪽 = A · 오른쪽 = B) 기준.
 * 경로는 모두 실제 글(중계가 주제 링크에 답한 대표 글)이다. 레이아웃 · 클래스는 보지 않는다 — 역할 · 이름 · 글자 · 보낸 요청만.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_TOPIC = "cs/distributed/14-two-phase";
const STARTING_MARKDOWN = [
  "# 2단계 커밋",
  "",
  "- 다음 주제: [사가 주제](../15-saga/)",
  "- 다른 폴더: [언어 기록](../../../languages/go/)",
  "- 사라진 글: [없는 글](../99-missing/2-summary.md)",
].join("\n");
const SAGA_REQUEST = "cs/distributed/15-saga.md";
const SAGA_DOC = "cs/distributed/15-saga/2-summary.md";
const SAGA_TOPIC = "cs/distributed/15-saga";
const SAGA_MARKDOWN = "# 사가 정리\n\n- [형제 주제 아웃박스](../16-outbox/)";
const OUTBOX_REQUEST = "cs/distributed/16-outbox.md";
const OUTBOX_DOC = "cs/distributed/16-outbox/2-summary.md";
const OUTBOX_TOPIC = "cs/distributed/16-outbox";
const PLAIN_START_DOC = "notes/intro.md";
const LANGUAGE_REQUEST = "languages/go.md";
const LANGUAGE_DOC = "languages/go.md";
const MISSING_REQUEST = "cs/distributed/99-missing/2-summary.md";

const docEnvelope = (path: string, markdown: string) => ({
  success: true, data: { path, topic: path.split("/").slice(0, -1).join("/"), subject: "", doc_kind: "summary", form: "chapter", markdown },
});

function quizQuestionsResponse(topic: string): Response {
  return backendResponse(200, { success: true, data: {
    topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: `퀴즈 질문: ${topic}`, hash: "e".repeat(64), status: null }],
  } });
}

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

interface Routes { owner: boolean; history: unknown[]; holdDoc: Promise<void> | null }
let routes: Routes;
let calls: BackendCall[];

beforeEach(() => {
  routes = { owner: false, history: [], holdDoc: null };
  ({ calls } = fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc": {
        const path = call.url.searchParams.get("path") ?? "";
        if (routes.holdDoc) await routes.holdDoc;
        if (path === SAGA_REQUEST) return backendResponse(200, docEnvelope(SAGA_DOC, SAGA_MARKDOWN));
        if (path === OUTBOX_REQUEST) return backendResponse(200, docEnvelope(OUTBOX_DOC, "# 아웃박스 정리\n\n본문"));
        if (path === LANGUAGE_REQUEST) return backendResponse(200, docEnvelope(LANGUAGE_DOC, "# 언어 기록\n\n본문"));
        if (path === MISSING_REQUEST) return backendRejection(404, "not_found");
        return backendRejection(404, "unexpected_path");
      }
      case "/api/quiz/questions": return quizQuestionsResponse(call.url.searchParams.get("topic") ?? "");
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: routes.owner } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: routes.history } });
      case "/api/chat": return sse([["token", { text: "두 글을 보고 한 답" }], ["done", {}]]);
      case "/api/chat/escalate": return backendResponse(200, { success: true, data: { answer: "Claude 의 답", truncated: false } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderReader(initialPath = STARTING_DOC, initialMarkdown = STARTING_MARKDOWN) {
  const layout: LayoutApi = {
    treeOpen: true, chatOpen: true, chatAvailable: true, drawerOpen: false,
    toggleTree: () => {}, toggleChat: () => {}, reportPane: vi.fn(),
  };
  render(
    <LayoutContext.Provider value={layout}>
      <PaneReader initialPath={initialPath} initialMarkdown={initialMarkdown} />
    </LayoutContext.Provider>,
  );
}

async function openLink(name: string, headingAfter: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name }));
  await screen.findByRole("heading", { name: headingAfter });
  return user;
}

const quizTopicsRequested = () => calls
  .filter((call) => call.url.pathname === "/api/quiz/questions")
  .map((call) => call.url.searchParams.get("topic"));
const chatHistoryDocPaths = () => calls
  .filter((call) => call.url.pathname === "/api/chat/history")
  .map((call) => call.url.searchParams.get("doc_path"));
const postedBodies = (pathname: string) => calls
  .filter((call) => call.url.pathname === pathname && call.method === "POST")
  .map((call) => JSON.parse(call.body));

const tabList = () => screen.findByRole("tablist", { name: "질문과 채팅" });
const tabNames = (list: HTMLElement) => within(list).getAllByRole("tab").map((tab) => tab.textContent);
const quizChoices = () => screen.getByRole("group", { name: "퀴즈를 풀 글" });
const choiceNames = () => within(quizChoices()).getAllByRole("button").map((button) => button.textContent);
async function settle() { await new Promise((resolve) => setTimeout(resolve, 30)); }

describe("분할 창의 탭 — 맨 위 창에만, 글이 있을 때만", () => {
  it("링크를 열지 않으면 창 안에 탭 · 퀴즈 · 채팅이 없다", async () => {
    renderReader();
    await settle();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    expect(screen.queryByRole("group", { name: "퀴즈를 풀 글", hidden: true })).toBeNull();
    expect(screen.queryByRole("button", { name: "보내기", hidden: true })).toBeNull();
    expect(quizTopicsRequested()).toEqual([]);
    expect(chatHistoryDocPaths()).toEqual([]);
  });

  it("링크로 B 글을 열면 오른쪽 창 안 글 아래에 질문 · 채팅 탭이 생기고 왼쪽 창에는 없다", async () => {
    renderReader();
    await openLink("사가 주제", "사가 정리");
    const list = await tabList();
    expect(tabNames(list)).toEqual(["질문", "채팅"]);
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    const rightHeading = screen.getByRole("heading", { name: "사가 정리" });
    const leftHeading = screen.getByRole("heading", { name: "2단계 커밋" });
    expect(rightHeading.closest("section")).toContainElement(list);
    expect(leftHeading.closest("section")).not.toContainElement(list);
    expect(rightHeading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("B 글을 불러오는 동안에는 탭을 그리지 않는다", async () => {
    let release: () => void = () => {};
    routes.holdDoc = new Promise<void>((resolve) => { release = resolve; });
    renderReader();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "사가 주제" }));
    expect(await screen.findByText("불러오는 중…")).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    release();
    await screen.findByRole("heading", { name: "사가 정리" });
    expect(await tabList()).toBeInTheDocument();
  });

  it("B 글을 열 수 없으면(오류) 탭을 그리지 않는다", async () => {
    renderReader();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "없는 글" }));
    expect(await screen.findByText(/문서를 열 수 없습니다/)).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
  });
});

describe("질문 탭 — 퀴즈가 되는 글을 고른다", () => {
  it("둘 다 퀴즈가 되면 처음 열린 탭은 질문이고 단추는 A 다음 B, 처음 눌린 쪽은 B 다", async () => {
    renderReader();
    await openLink("사가 주제", "사가 정리");
    const list = await tabList();
    expect(within(list).getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
    expect(within(list).getByRole("tab", { name: "채팅" })).toHaveAttribute("aria-selected", "false");
    expect(choiceNames()).toEqual(["14-two-phase", "15-saga"]);
    expect(within(quizChoices()).getByRole("button", { name: "15-saga" })).toHaveAttribute("aria-pressed", "true");
    expect(within(quizChoices()).getByRole("button", { name: "14-two-phase" })).toHaveAttribute("aria-pressed", "false");
  });

  it("처음에는 B 의 주제로 퀴즈가 돌고 그 퀴즈는 질문 탭의 내용 안에 있다", async () => {
    renderReader();
    await openLink("사가 주제", "사가 정리");
    const panel = await screen.findByRole("tabpanel");
    expect(await within(panel).findByText(`퀴즈 질문: ${SAGA_TOPIC}`)).toBeInTheDocument();
    expect(within(panel).getByRole("group", { name: "퀴즈를 풀 글" })).toBeInTheDocument();
    expect(quizTopicsRequested()).toEqual([SAGA_TOPIC]);
  });

  it("A 를 누르면 A 의 주제로 퀴즈가 다시 돈다", async () => {
    renderReader();
    const user = await openLink("사가 주제", "사가 정리");
    await tabList();
    await waitFor(() => expect(quizTopicsRequested()).toEqual([SAGA_TOPIC]));
    await user.click(within(quizChoices()).getByRole("button", { name: "14-two-phase" }));
    await waitFor(() => expect(quizTopicsRequested()).toEqual([SAGA_TOPIC, STARTING_TOPIC]));
    expect(within(quizChoices()).getByRole("button", { name: "14-two-phase" })).toHaveAttribute("aria-pressed", "true");
    expect(within(quizChoices()).getByRole("button", { name: "15-saga" })).toHaveAttribute("aria-pressed", "false");
    expect(await screen.findByText(`퀴즈 질문: ${STARTING_TOPIC}`)).toBeInTheDocument();
  });

  it("B 만 퀴즈가 되면 단추는 B 하나이고 눌려 있다", async () => {
    renderReader(PLAIN_START_DOC, "# 처음 글\n\n[사가 주제](../cs/distributed/15-saga/)");
    await openLink("사가 주제", "사가 정리");
    await tabList();
    expect(choiceNames()).toEqual(["15-saga"]);
    expect(within(quizChoices()).getByRole("button", { name: "15-saga" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(quizTopicsRequested()).toEqual([SAGA_TOPIC]));
  });

  it("B 가 퀴즈가 안 되면 A 가 눌린 채로 시작한다 — 단추는 A 하나", async () => {
    renderReader();
    await openLink("언어 기록", "언어 기록");
    const list = await tabList();
    expect(within(list).getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
    expect(choiceNames()).toEqual(["14-two-phase"]);
    expect(within(quizChoices()).getByRole("button", { name: "14-two-phase" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(quizTopicsRequested()).toEqual([STARTING_TOPIC]));
  });

  it("A · B 둘 다 퀴즈가 안 되면 질문 탭이 없고 채팅 탭만 열려 있다", async () => {
    renderReader(PLAIN_START_DOC, "# 처음 글\n\n[언어 기록](../languages/go/)");
    await openLink("언어 기록", "언어 기록");
    const list = await tabList();
    expect(tabNames(list)).toEqual(["채팅"]);
    expect(within(list).getByRole("tab", { name: "채팅" })).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(await within(panel).findByRole("button", { name: "보내기" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "퀴즈를 풀 글", hidden: true })).toBeNull();
    await settle();
    expect(quizTopicsRequested()).toEqual([]);
  });
});

describe("채팅 탭 — 두 글을 실어 묻는다", () => {
  async function openChatTab() {
    renderReader();
    const user = await openLink("사가 주제", "사가 정리");
    const list = await tabList();
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    expect(within(list).getByRole("tab", { name: "채팅" })).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    await within(panel).findByRole("button", { name: "보내기" });
    return { user, panel };
  }

  it("채팅 탭의 기록은 B 글로 부른다", async () => {
    await openChatTab();
    await waitFor(() => expect(chatHistoryDocPaths()).toContain(SAGA_DOC));
    expect(chatHistoryDocPaths().every((docPath) => docPath === SAGA_DOC)).toBe(true);
  });

  it("채팅 탭에서 보낸 질문의 본문은 doc_path = B · companion_doc_path = A · question 이다", async () => {
    const { user, panel } = await openChatTab();
    await user.type(within(panel).getByRole("textbox"), "두 글의 차이는?");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    expect(await within(panel).findByText("두 글을 보고 한 답")).toBeInTheDocument();
    expect(postedBodies("/api/chat")).toEqual([
      { doc_path: SAGA_DOC, companion_doc_path: STARTING_DOC, question: "두 글의 차이는?" },
    ]);
  });

  it("Claude 넘김 단추의 본문에도 companion_doc_path = A 가 실린다", async () => {
    routes.owner = true;
    routes.history = [{ role: "user", content: "두 글의 차이는?" }, { role: "assistant", content: "로컬의 답" }];
    const { user, panel } = await openChatTab();
    await user.click(await within(panel).findByRole("button", { name: "더 정확한 답변 (Claude)" }));
    expect(await within(panel).findByText("Claude 의 답")).toBeInTheDocument();
    expect(postedBodies("/api/chat/escalate")).toEqual([
      { doc_path: SAGA_DOC, companion_doc_path: STARTING_DOC, question: "두 글의 차이는?" },
    ]);
  });
});

describe("창이 셋 이상 — 보이는 두 창 기준", () => {
  it("오른쪽 창에서 또 열면 왼쪽 = 이전의 B · 오른쪽 = 새 글로 단추 · 채팅이 바뀐다", async () => {
    renderReader();
    const user = await openLink("사가 주제", "사가 정리");
    await user.click(screen.getByRole("link", { name: "형제 주제 아웃박스" }));
    await screen.findByRole("heading", { name: "아웃박스 정리" });
    const list = await tabList();
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "아웃박스 정리" }).closest("section")).toContainElement(list);
    expect(choiceNames()).toEqual(["15-saga", "16-outbox"]);
    expect(within(quizChoices()).getByRole("button", { name: "16-outbox" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(quizTopicsRequested()).toContain(OUTBOX_TOPIC));
    expect(quizTopicsRequested()).not.toContain(STARTING_TOPIC);

    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await user.type(await within(panel).findByRole("textbox"), "이어서 묻는다");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    await within(panel).findByText("두 글을 보고 한 답");
    expect(postedBodies("/api/chat")).toEqual([
      { doc_path: OUTBOX_DOC, companion_doc_path: SAGA_DOC, question: "이어서 묻는다" },
    ]);
  });
});

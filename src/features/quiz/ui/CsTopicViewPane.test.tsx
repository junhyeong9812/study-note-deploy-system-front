// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import QuizPanel from "./QuizPanel";
import CsTopicView from "./CsTopicView";

/*
 * cs 주제 페이지의 B 창(명세 2026-12-06 pane-quiz-chat-layout — T3).
 * - 링크를 열지 않으면 지금과 같다(창 · 탭 · 닫기 단추가 없고 글을 부르지 않는다).
 * - 정리 글 안의 내부 링크를 그냥 누르면 쪽 이동 대신 오른쪽 칸 자리에 B 창: `/api/doc?path=<경로>.md` 의 답(`data.path` = 실제 글)으로
 *   머리 줄(실제 글의 경로 · 닫기 단추 "닫기 (ESC)") → 글 → 탭 목록 "질문과 채팅". Ctrl · Meta · Shift 를 누른 채면 기본 동작. 외부 · `#` 은 지금처럼.
 * - B 창이 열린 동안 오른쪽 칸의 원래 내용(퀴즈 · 실습 · 질문 칸)은 접근성 트리에 없다. 닫으면 돌아오고, 원래 퀴즈에 쓰던 답이 그대로다(다시 부르지 않는다).
 * - 질문 탭: 단추는 A(이 페이지의 주제) → B, 처음 눌린 쪽은 B(안 되면 A). 채팅 탭: { doc_path: B, companion_doc_path: A 의 정리 글, question }.
 * - 닫기: ✕ · Esc. B 창 안의 링크는 그 창의 글을 바꾼다(창은 하나).
 * - 불러오는 중 · 실패의 문구는 PaneReader 와 같고 그때는 탭이 없다. 창이 열린 동안 "정리 가리고 풀기"는 disabled.
 * 레이아웃 · 클래스 · 새 컴포넌트의 이름은 보지 않는다 — CsTopicView 를 지금의 props 로 그려 역할 · 이름 · 글자 · 보낸 요청만 본다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const SUMMARY_PATH = "cs/os/process/2-summary.md";
const PAGE_TOPIC = "cs/os/process";
const SUMMARY_MARKDOWN = [
  "# 프로세스 정리",
  "",
  "- 다음 주제: [스레드 주제](../thread/)",
  "- 다른 폴더: [언어 기록](../../../languages/go.md)",
  "- 사라진 글: [없는 글](../99-missing/2-summary.md)",
  "- 바깥: [바깥 글](https://example.com/page)",
  "- 이 글 안: [아래 절](#process-state)",
].join("\n");
const THREAD_REQUEST = "cs/os/thread.md";
const THREAD_DOC = "cs/os/thread/2-summary.md";
const THREAD_TOPIC = "cs/os/thread";
const THREAD_MARKDOWN = "# 스레드 정리\n\n- [스케줄링 주제](../scheduling/)";
const SCHEDULING_REQUEST = "cs/os/scheduling.md";
const SCHEDULING_DOC = "cs/os/scheduling/2-summary.md";
const SCHEDULING_TOPIC = "cs/os/scheduling";
const LANGUAGE_REQUEST = "languages/go.md";
const LANGUAGE_DOC = "languages/go.md";
const MISSING_REQUEST = "cs/os/99-missing/2-summary.md";

const CLOSE_BUTTON_NAME = "닫기 (ESC)";
const FOLD_BUTTON_NAME = "정리 가리고 풀기";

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

interface Routes { holdDoc: Promise<void> | null }
let routes: Routes;
let calls: BackendCall[];
/** 링크를 누른 click 의 기본 동작이 막혔는가 — 쪽 이동을 막았는지 본다(본 뒤에는 jsdom 의 이동을 막아 둔다) */
let linkClicks: { href: string | null; defaultPrevented: boolean }[];
/** 그 click 에 실린 보조 키 — 보조 키를 누른 채 누른 시험이 정말 그 키를 실었는지 본다 */
let clickModifiers: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }[];

function recordLinkClick(event: MouseEvent) {
  const anchor = (event.target as Element | null)?.closest?.("a");
  if (!anchor) return;
  linkClicks.push({ href: anchor.getAttribute("href"), defaultPrevented: event.defaultPrevented });
  clickModifiers.push({ ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey });
  event.preventDefault();
}

beforeEach(() => {
  routes = { holdDoc: null };
  linkClicks = [];
  clickModifiers = [];
  window.addEventListener("click", recordLinkClick);
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc": {
        const path = call.url.searchParams.get("path") ?? "";
        if (routes.holdDoc) await routes.holdDoc;
        if (path === THREAD_REQUEST) return backendResponse(200, docEnvelope(THREAD_DOC, THREAD_MARKDOWN));
        if (path === SCHEDULING_REQUEST) return backendResponse(200, docEnvelope(SCHEDULING_DOC, "# 스케줄링 정리\n\n본문"));
        if (path === LANGUAGE_REQUEST) return backendResponse(200, docEnvelope(LANGUAGE_DOC, "# 언어 기록\n\n본문"));
        if (path === MISSING_REQUEST) return backendRejection(404, "not_found");
        return backendRejection(404, "unexpected_path");
      }
      case "/api/quiz/questions": return quizQuestionsResponse(call.url.searchParams.get("topic") ?? "");
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": return sse([["token", { text: "두 글을 보고 한 답" }], ["done", {}]]);
      default: return backendRejection(404, "unexpected_path");
    }
  }));
});

afterEach(() => {
  cleanup();
  window.removeEventListener("click", recordLinkClick);
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** 페이지가 그리는 꼴 그대로 — 퀴즈 자리에 이 주제의 QuizPanel, 실습 자리에 이름 붙은 영역, 질문 칸은 정리 글 */
function renderTopic() {
  render(
    <CsTopicView
      title="프로세스"
      summary={{ path: SUMMARY_PATH, markdown: SUMMARY_MARKDOWN }}
      quiz={<QuizPanel topic={PAGE_TOPIC} />}
      practice={<section aria-label="실습"><p>실습 목록 자리</p></section>}
      chatDocPath={SUMMARY_PATH}
    />,
  );
}

/** 원래 칸의 퀴즈가 다 불러와질 때까지 — 그 뒤의 요청만 B 창의 것이다 */
async function renderTopicReady() {
  renderTopic();
  await within(screen.getByRole("region", { name: "퀴즈" })).findByLabelText("답");
}

async function openThread() {
  await renderTopicReady();
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name: "스레드 주제" }));
  await screen.findByRole("heading", { name: "스레드 정리" });
  return user;
}

const docRequests = () => calls.filter((call) => call.url.pathname === "/api/doc").map((call) => call.url.searchParams.get("path"));
const quizTopicsRequested = () => calls
  .filter((call) => call.url.pathname === "/api/quiz/questions")
  .map((call) => call.url.searchParams.get("topic"));
const postedChats = () => calls
  .filter((call) => call.url.pathname === "/api/chat" && call.method === "POST")
  .map((call) => JSON.parse(call.body));
const tabList = () => screen.findByRole("tablist", { name: "질문과 채팅" });
const quizChoices = () => screen.getByRole("group", { name: "퀴즈를 풀 글" });
const choiceNames = () => within(quizChoices()).getAllByRole("button").map((button) => button.textContent);
const foldButton = () => screen.getByRole("button", { name: FOLD_BUTTON_NAME });
async function settle() { await new Promise((resolve) => setTimeout(resolve, 30)); }

function expectFollowing(earlier: Node, later: Node) {
  expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

function expectSideBack() {
  expect(screen.getByRole("region", { name: "퀴즈" })).toBeVisible();
  expect(screen.getByRole("region", { name: "실습" })).toBeVisible();
  expect(screen.getByRole("region", { name: "문서에게 질문" })).toBeVisible();
}

function expectPaneGone() {
  expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
  expect(screen.queryByRole("button", { name: CLOSE_BUTTON_NAME, hidden: true })).toBeNull();
  expect(screen.queryByRole("heading", { name: "스레드 정리", hidden: true })).toBeNull();
}

describe("cs 주제의 B 창 — 링크를 열지 않으면 지금과 같다", () => {
  it("창 · 탭 · 닫기 단추가 없고 글을 부르지 않으며, 오른쪽 칸의 퀴즈 · 실습 · 질문 칸이 보인다", async () => {
    await renderTopicReady();
    await settle();
    expectPaneGone();
    expectSideBack();
    expect(foldButton()).toBeEnabled();
    expect(docRequests()).toEqual([]);
    expect(quizTopicsRequested()).toEqual([PAGE_TOPIC]);
  });
});

describe("cs 주제의 B 창 — 정리 글의 내부 링크가 창을 연다", () => {
  it("내부 링크를 그냥 누르면 쪽 이동을 막고 /api/doc?path=<경로>.md 로 글을 부른다", async () => {
    await openThread();
    expect(docRequests()).toEqual([THREAD_REQUEST]);
    expect(linkClicks).toEqual([{ href: "/wiki/cs/os/thread", defaultPrevented: true }]);
  });

  it("창은 머리 줄(실제 글의 경로 · 닫기 단추) → 글 → 질문과 채팅 탭의 차례이고, 정리 글은 그대로 보인다", async () => {
    await openThread();
    const list = await tabList();
    const pathLabel = screen.getByText("cs/os/thread/2-summary");
    const closeButton = screen.getByRole("button", { name: CLOSE_BUTTON_NAME });
    const heading = screen.getByRole("heading", { name: "스레드 정리" });
    expect(pathLabel).toBeVisible();
    expect(closeButton).toBeVisible();
    expectFollowing(pathLabel, heading);
    expectFollowing(closeButton, heading);
    expectFollowing(heading, list);
    expect(within(list).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["질문", "채팅"]);
    expect(screen.getAllByRole("tablist")).toHaveLength(1);

    const summary = screen.getByRole("region", { name: "정리" });
    expect(within(summary).getByRole("heading", { name: "프로세스 정리" })).toBeVisible();
    expect(summary).not.toContainElement(list);
    expect(summary).not.toContainElement(heading);
  });

  it("Ctrl · Meta · Shift 를 누른 채 누르면 기본 동작이다 — 창을 열지 않고 글을 부르지 않는다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    for (const key of ["Control", "Meta", "Shift"]) {
      await user.keyboard(`{${key}>}`);
      await user.click(screen.getByRole("link", { name: "스레드 주제" }));
      await user.keyboard(`{/${key}}`);
    }
    await settle();
    expect(clickModifiers).toEqual([
      { ctrlKey: true, metaKey: false, shiftKey: false },
      { ctrlKey: false, metaKey: true, shiftKey: false },
      { ctrlKey: false, metaKey: false, shiftKey: true },
    ]);
    expect(linkClicks.map((click) => click.defaultPrevented)).toEqual([false, false, false]);
    expect(docRequests()).toEqual([]);
    expectPaneGone();
  });

  it("외부 링크 · # 앵커는 지금처럼 — 창을 열지 않고 글을 부르지 않는다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    expect(screen.getByRole("link", { name: "바깥 글" })).toHaveAttribute("href", "https://example.com/page");
    expect(screen.getByRole("link", { name: "아래 절" })).toHaveAttribute("href", "#process-state");
    await user.click(screen.getByRole("link", { name: "바깥 글" }));
    await user.click(screen.getByRole("link", { name: "아래 절" }));
    await settle();
    expect(docRequests()).toEqual([]);
    expectPaneGone();
  });
});

describe("cs 주제의 B 창 — 오른쪽 칸의 원래 내용은 숨겨 살려 둔다", () => {
  it("창이 열린 동안 퀴즈 · 실습 · 질문 칸은 접근성 트리에 없다", async () => {
    await openThread();
    await tabList();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(screen.queryByRole("region", { name: "실습" })).toBeNull();
    expect(screen.queryByRole("region", { name: "문서에게 질문" })).toBeNull();
  });

  it("원래 퀴즈에 쓰던 답은 창을 닫은 뒤에도 그대로이고, 이 주제의 퀴즈를 다시 부르지 않는다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    await user.type(within(screen.getByRole("region", { name: "퀴즈" })).getByLabelText("답"), "쓰던 답");
    await user.click(screen.getByRole("link", { name: "스레드 주제" }));
    await screen.findByRole("heading", { name: "스레드 정리" });
    await tabList();
    await waitFor(() => expect(quizTopicsRequested()).toEqual([PAGE_TOPIC, THREAD_TOPIC]));

    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expectPaneGone();
    expectSideBack();
    expect(within(screen.getByRole("region", { name: "퀴즈" })).getByLabelText("답")).toHaveValue("쓰던 답");
    await settle();
    expect(quizTopicsRequested().filter((topic) => topic === PAGE_TOPIC)).toHaveLength(1);
  });
});

describe("cs 주제의 B 창 — 질문 탭", () => {
  it("단추는 이 페이지의 주제 → B 의 주제 차례이고 처음 눌린 쪽은 B, 그 주제로 퀴즈가 돈다", async () => {
    await openThread();
    const list = await tabList();
    expect(within(list).getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
    expect(choiceNames()).toEqual(["process", "thread"]);
    expect(within(quizChoices()).getByRole("button", { name: "thread" })).toHaveAttribute("aria-pressed", "true");
    expect(within(quizChoices()).getByRole("button", { name: "process" })).toHaveAttribute("aria-pressed", "false");
    const panel = screen.getByRole("tabpanel");
    expect(await within(panel).findByText(`퀴즈 질문: ${THREAD_TOPIC}`)).toBeInTheDocument();
  });

  it("이 페이지의 주제를 누르면 그 주제의 퀴즈가 탭 안에서 돈다", async () => {
    const user = await openThread();
    await tabList();
    await user.click(within(quizChoices()).getByRole("button", { name: "process" }));
    expect(within(quizChoices()).getByRole("button", { name: "process" })).toHaveAttribute("aria-pressed", "true");
    const panel = screen.getByRole("tabpanel");
    expect(await within(panel).findByText(`퀴즈 질문: ${PAGE_TOPIC}`)).toBeInTheDocument();
  });

  it("B 가 퀴즈가 안 되는 글이어도 질문 탭은 있고, 단추는 이 페이지의 주제 하나로 눌려 있다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "언어 기록" }));
    await screen.findByRole("heading", { name: "언어 기록" });
    const list = await tabList();
    expect(within(list).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["질문", "채팅"]);
    expect(within(list).getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
    expect(choiceNames()).toEqual(["process"]);
    expect(within(quizChoices()).getByRole("button", { name: "process" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(LANGUAGE_DOC.replace(/\.md$/, ""))).toBeVisible();
  });
});

describe("cs 주제의 B 창 — 채팅 탭", () => {
  it("보낸 질문의 본문은 doc_path = B 의 실제 글 · companion_doc_path = 이 페이지의 정리 글 · question 이다", async () => {
    const user = await openThread();
    const list = await tabList();
    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await user.type(await within(panel).findByRole("textbox"), "두 글의 차이는?");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    expect(await within(panel).findByText("두 글을 보고 한 답")).toBeInTheDocument();
    expect(postedChats()).toEqual([
      { doc_path: THREAD_DOC, companion_doc_path: SUMMARY_PATH, question: "두 글의 차이는?" },
    ]);
  });
});

describe("cs 주제의 B 창 — 닫기 · 창 안의 링크", () => {
  it("✕ 단추로 닫으면 창이 사라지고 원래 칸이 돌아온다", async () => {
    const user = await openThread();
    await tabList();
    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expectPaneGone();
    expectSideBack();
  });

  it("Esc 로 닫으면 창이 사라지고 원래 칸이 돌아온다", async () => {
    const user = await openThread();
    await tabList();
    await user.keyboard("{Escape}");
    await waitFor(() => expectPaneGone());
    expectSideBack();
  });

  it("창 안의 글에서 내부 링크를 누르면 그 창의 글이 바뀐다 — 창은 하나이고 단추 · 채팅은 새 글을 따른다", async () => {
    const user = await openThread();
    await tabList();
    await user.click(screen.getByRole("link", { name: "스케줄링 주제" }));
    await screen.findByRole("heading", { name: "스케줄링 정리" });
    expect(docRequests()).toEqual([THREAD_REQUEST, SCHEDULING_REQUEST]);
    expect(screen.queryByRole("heading", { name: "스레드 정리", hidden: true })).toBeNull();
    expect(screen.queryByText("cs/os/thread/2-summary")).toBeNull();
    expect(screen.getByText("cs/os/scheduling/2-summary")).toBeVisible();
    expect(screen.getAllByRole("button", { name: CLOSE_BUTTON_NAME, hidden: true })).toHaveLength(1);
    const list = await tabList();
    expect(screen.getAllByRole("tablist", { hidden: true })).toHaveLength(1);
    expect(choiceNames()).toEqual(["process", "scheduling"]);
    expect(within(quizChoices()).getByRole("button", { name: "scheduling" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(quizTopicsRequested()).toContain(SCHEDULING_TOPIC));

    await user.click(within(list).getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await user.type(await within(panel).findByRole("textbox"), "이어서 묻는다");
    await user.click(within(panel).getByRole("button", { name: "보내기" }));
    await within(panel).findByText("두 글을 보고 한 답");
    expect(postedChats()).toEqual([
      { doc_path: SCHEDULING_DOC, companion_doc_path: SUMMARY_PATH, question: "이어서 묻는다" },
    ]);

    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expect(screen.queryByRole("heading", { name: "스케줄링 정리", hidden: true })).toBeNull();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    expectSideBack();
  });
});

describe("cs 주제의 B 창 — 불러오는 중 · 실패", () => {
  it("불러오는 동안 창에 불러오는 중…이 보이고 탭이 없다", async () => {
    let release: () => void = () => {};
    routes.holdDoc = new Promise<void>((resolve) => { release = resolve; });
    await renderTopicReady();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "스레드 주제" }));
    expect(await screen.findByText("불러오는 중…")).toBeVisible();
    await settle();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    release();
    await screen.findByRole("heading", { name: "스레드 정리" });
    expect(await tabList()).toBeInTheDocument();
  });

  it("열 수 없으면 코드와 다시 시도 · 페이지에서 열기가 보이고 탭이 없다 — 다시 시도는 글을 다시 부른다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "없는 글" }));
    expect(await screen.findByText(/문서를 열 수 없습니다 \(not_found\)\./)).toBeVisible();
    expect(screen.getByRole("link", { name: "페이지에서 열기" })).toHaveAttribute("href", "/wiki/cs/os/99-missing/2-summary");
    await settle();
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();

    await user.click(screen.getByRole("link", { name: "다시 시도" }));
    await waitFor(() => expect(docRequests()).toEqual([MISSING_REQUEST, MISSING_REQUEST]));
  });
});

describe("cs 주제의 B 창 — 정리 가리고 풀기", () => {
  it("창이 열린 동안 정리 가리고 풀기 단추는 disabled 이고, 닫으면 다시 누를 수 있다", async () => {
    const user = await openThread();
    expect(foldButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expect(foldButton()).toBeEnabled();
  });
});

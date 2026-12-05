// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import QuizPanel from "./QuizPanel";
import CsTopicView from "./CsTopicView";

/*
 * cs 주제 페이지의 B 창 — 리뷰 반영(명세 2026-12-06 pane-quiz-chat-layout T3).
 * - 창이 화면 밖에 열리면 창의 머리로 스크롤한다(화면 안이면 그대로). 열리면 포커스는 닫기 단추, 닫으면 연 링크로 돌아간다.
 * - 한글 조합 중의 Esc · 드로어가 열린 동안의 Esc 는 창을 닫지 않는다.
 * - 가져온 글이 정리 글 자신이면 창을 닫는다(같은 글 · 채팅 칸이 둘이 되지 않게).
 * - 정리 글의 외부 링크는 분할 리더와 같이 새 탭으로 연다.
 * - 이미 받은 다른 글로 바꾸면 탭은 처음 상태 · 닫고 다시 열면 글을 다시 부르지 않는다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const SUMMARY_PATH = "cs/os/process/2-summary.md";
const PAGE_TOPIC = "cs/os/process";
const SUMMARY_MARKDOWN = [
  "# 프로세스 정리",
  "",
  "- 다음 주제: [스레드 주제](../thread/)",
  "- 그다음: [스케줄링 주제](../scheduling/)",
  "- 이 주제 자신: [이 주제](../process/)",
  "- 바깥: [바깥 글](https://example.com/page)",
].join("\n");
const THREAD_REQUEST = "cs/os/thread.md";
const THREAD_DOC = "cs/os/thread/2-summary.md";
const SCHEDULING_REQUEST = "cs/os/scheduling.md";
const SCHEDULING_DOC = "cs/os/scheduling/2-summary.md";
const SELF_REQUEST = "cs/os/process.md";
const CLOSE_BUTTON_NAME = "닫기 (ESC)";

const docEnvelope = (path: string, markdown: string) => ({
  success: true, data: { path, topic: path.split("/").slice(0, -1).join("/"), subject: "", doc_kind: "summary", form: "chapter", markdown },
});

let calls: BackendCall[];

beforeEach(() => {
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes((call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc": {
        const path = call.url.searchParams.get("path") ?? "";
        if (path === THREAD_REQUEST) return backendResponse(200, docEnvelope(THREAD_DOC, "# 스레드 정리\n\n- [스케줄링 주제로](../scheduling/)"));
        if (path === SCHEDULING_REQUEST) return backendResponse(200, docEnvelope(SCHEDULING_DOC, "# 스케줄링 정리\n\n본문"));
        if (path === SELF_REQUEST) return backendResponse(200, docEnvelope(SUMMARY_PATH, "# 프로세스 정리\n\n본문"));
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
      default: return backendRejection(404, "unexpected_path");
    }
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  window.localStorage.clear();
});

function renderTopic(layout: LayoutApi | null = null) {
  const view = (
    <CsTopicView
      title="프로세스"
      summary={{ path: SUMMARY_PATH, markdown: SUMMARY_MARKDOWN }}
      quiz={<QuizPanel topic={PAGE_TOPIC} />}
      practice={<section aria-label="실습"><p>실습 목록 자리</p></section>}
      chatDocPath={SUMMARY_PATH}
    />
  );
  render(layout ? <LayoutContext.Provider value={layout}>{view}</LayoutContext.Provider> : view);
}

async function renderTopicReady(layout: LayoutApi | null = null) {
  renderTopic(layout);
  await within(screen.getByRole("region", { name: "퀴즈" })).findByLabelText("답");
}

async function openThread() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name: "스레드 주제" }));
  await screen.findByRole("heading", { name: "스레드 정리" });
  await screen.findByRole("tablist", { name: "질문과 채팅" });
  return user;
}

const docRequests = () => calls.filter((call) => call.url.pathname === "/api/doc").map((call) => call.url.searchParams.get("path"));
const quizChoices = () => screen.getByRole("group", { name: "퀴즈를 풀 글" });

function expectPaneGone() {
  expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
  expect(screen.queryByRole("button", { name: CLOSE_BUTTON_NAME, hidden: true })).toBeNull();
}

function expectSideBack() {
  expect(screen.getByRole("region", { name: "퀴즈" })).toBeVisible();
  expect(screen.getByRole("region", { name: "문서에게 질문" })).toBeVisible();
}

/** 모든 요소의 화면 위치를 top 으로 — 창이 화면 안인지 밖인지를 정한다(jsdom 은 배치를 하지 않는다) */
function placeEverythingAt(top: number) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100, x: 0, y: top, toJSON: () => ({}),
  } as DOMRect);
}

function fakeScrollIntoView() {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  return scrollIntoView;
}

describe("cs 주제의 B 창 — 화면 밖에 열리면 창으로 스크롤한다", () => {
  it("창이 화면 밖(아래)이면 창의 머리로 스크롤한다", async () => {
    await renderTopicReady();
    const scrollIntoView = fakeScrollIntoView();
    placeEverythingAt(window.innerHeight * 2);
    await openThread();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    const scrolled = scrollIntoView.mock.contexts[0] as Element;
    expect(scrolled).toContainElement(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
  });

  it("창이 화면 위쪽 밖이어도 스크롤한다", async () => {
    await renderTopicReady();
    const scrollIntoView = fakeScrollIntoView();
    placeEverythingAt(-400);
    await openThread();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("창이 화면 안이면 스크롤하지 않는다", async () => {
    await renderTopicReady();
    const scrollIntoView = fakeScrollIntoView();
    placeEverythingAt(Math.floor(window.innerHeight * 0.3));
    await openThread();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("cs 주제의 B 창 — 포커스", () => {
  it("열리면 포커스가 닫기 단추에 있고, ✕ 로 닫으면 연 링크로 돌아간다", async () => {
    await renderTopicReady();
    const user = await openThread();
    expect(screen.getByRole("button", { name: CLOSE_BUTTON_NAME })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expectPaneGone();
    expect(screen.getByRole("link", { name: "스레드 주제" })).toHaveFocus();
  });

  it("창 안의 링크로 글을 바꾼 뒤 Esc 로 닫아도 포커스는 처음 연 정리 글의 링크로 돌아간다", async () => {
    await renderTopicReady();
    const user = await openThread();
    await user.click(screen.getByRole("link", { name: "스케줄링 주제로" }));
    await screen.findByRole("heading", { name: "스케줄링 정리" });
    expect(screen.getByRole("button", { name: CLOSE_BUTTON_NAME })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expectPaneGone());
    expect(screen.getByRole("link", { name: "스레드 주제" })).toHaveFocus();
  });
});

describe("cs 주제의 B 창 — 창을 닫지 않는 Esc", () => {
  it("한글 조합 중의 Esc 는 창을 닫지 않는다", async () => {
    await renderTopicReady();
    await openThread();
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByRole("button", { name: CLOSE_BUTTON_NAME })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "스레드 정리" })).toBeInTheDocument();
  });

  it("드로어가 열려 있으면 Esc 는 창을 닫지 않는다(드로어가 먼저)", async () => {
    const layout: LayoutApi = {
      treeOpen: true, chatOpen: false, chatAvailable: false, drawerOpen: true,
      toggleTree: () => {}, toggleChat: () => {}, reportPane: () => {},
    };
    await renderTopicReady(layout);
    const user = await openThread();
    await user.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByRole("button", { name: CLOSE_BUTTON_NAME })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "스레드 정리" })).toBeInTheDocument();
  });
});

describe("cs 주제의 B 창 — 가져온 글이 정리 글 자신", () => {
  it("창을 닫고 원래 칸이 돌아온다 — 채팅 칸은 하나다", async () => {
    await renderTopicReady();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "이 주제" }));
    await waitFor(() => expect(docRequests()).toEqual([SELF_REQUEST]));
    await waitFor(() => expectPaneGone());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expectPaneGone();
    expectSideBack();
    expect(screen.getAllByRole("heading", { name: "프로세스 정리" })).toHaveLength(1);
  });
});

describe("cs 주제의 정리 글 — 외부 링크", () => {
  it("정리 글의 외부 링크는 새 탭으로 연다(분할 리더와 같다)", () => {
    renderTopic();
    const external = screen.getByRole("link", { name: "바깥 글" });
    expect(external).toHaveAttribute("target", "_blank");
    expect(external).toHaveAttribute("rel", "noreferrer");
  });
});

describe("cs 주제의 B 창 — 글 바꾸기 · 다시 열기", () => {
  it("이미 받은 다른 글로 바꾸면 탭이 처음 상태(질문 탭 · B 선택)로 돌아간다", async () => {
    await renderTopicReady();
    const user = await openThread();
    // 스케줄링을 한 번 받아 둔다 — 창 안의 링크로 열었다가 정리 글의 스레드 링크로 돌아간다
    await user.click(screen.getByRole("link", { name: "스케줄링 주제로" }));
    await screen.findByRole("heading", { name: "스케줄링 정리" });
    await user.click(screen.getByRole("link", { name: "스레드 주제" }));
    await screen.findByRole("heading", { name: "스레드 정리" });
    expect(docRequests()).toEqual([THREAD_REQUEST, SCHEDULING_REQUEST]);

    // 스레드 창에서 채팅 탭 · 이 페이지의 주제를 고른 뒤, 이미 받은 스케줄링으로 바꾼다(불러오는 중이 끼지 않는다)
    await user.click(within(quizChoices()).getByRole("button", { name: "process" }));
    await user.click(screen.getByRole("tab", { name: "채팅" }));
    await user.click(screen.getByRole("link", { name: "스케줄링 주제" }));
    await screen.findByRole("heading", { name: "스케줄링 정리" });
    expect(docRequests()).toEqual([THREAD_REQUEST, SCHEDULING_REQUEST]);

    expect(screen.getByRole("tab", { name: "질문" })).toHaveAttribute("aria-selected", "true");
    expect(within(quizChoices()).getByRole("button", { name: "scheduling" })).toHaveAttribute("aria-pressed", "true");
    expect(within(quizChoices()).getByRole("button", { name: "process" })).toHaveAttribute("aria-pressed", "false");
  });

  it("닫고 다시 열면 글을 다시 부르지 않는다", async () => {
    await renderTopicReady();
    const user = await openThread();
    await user.click(screen.getByRole("button", { name: CLOSE_BUTTON_NAME }));
    expectPaneGone();
    await openThread();
    expect(docRequests()).toEqual([THREAD_REQUEST]);
  });
});

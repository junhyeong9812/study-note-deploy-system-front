// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import LayoutShell from "@/features/layout/ui/LayoutShell";
import PaneReader from "./PaneReader";

/*
 * 분할 중에는 채팅이 하나다(명세 2026-12-06 pane-quiz-chat-layout 2절 — "B 창이 열리면 채팅 열이 없고 창 안의 채팅이 doc_path = B · companion_doc_path = A 로 묻는다").
 * - B 창이 열려 있는 동안 화면 맨 오른쪽의 채팅 열(`aside#layout-chat`) 안에 채팅을 그리지 않는다. 분할 중 Ctrl+/ 도 그 열을 열지 않는다.
 * - 창을 닫으면(✕ · Esc) 지금의 규칙대로 그 열의 채팅이 A 글로 돌아온다.
 * 큰 화면(데스크톱 — matchMedia 가 맞지 않음)에서 LayoutShell + PaneReader 를 함께 그려 DOM 과 보낸 요청으로 본다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_MARKDOWN = "# 2단계 커밋\n\n- 다음 주제: [사가 주제](../15-saga/)";
const SAGA_REQUEST = "cs/distributed/15-saga.md";
const SAGA_DOC = "cs/distributed/15-saga/2-summary.md";

let calls: BackendCall[];

beforeEach(() => {
  ({ calls } = fakeFrontRoutes((call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc":
        if (call.url.searchParams.get("path") === SAGA_REQUEST) {
          return backendResponse(200, { success: true, data: {
            path: SAGA_DOC, topic: "cs/distributed/15-saga", subject: "", doc_kind: "summary", form: "chapter", markdown: "# 사가 정리\n\n본문",
          } });
        }
        return backendRejection(404, "unexpected_path");
      case "/api/quiz/questions":
        return backendResponse(200, { success: true, data: {
          topic: call.url.searchParams.get("topic"), content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null,
          unavailable_numbers: [], progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
        } });
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

function renderPage() {
  render(
    <LayoutShell header={<header>머리</header>} sidebar={<nav>트리</nav>} chatDocPath={STARTING_DOC} wide>
      <PaneReader initialPath={STARTING_DOC} initialMarkdown={STARTING_MARKDOWN} />
    </LayoutShell>,
  );
}

/** 오른쪽 채팅 열 안의 채팅(보내기 단추) — 열이 없거나 비어 있으면 null */
function chatInColumn(): HTMLElement | null {
  const column = document.getElementById("layout-chat");
  return column === null ? null : within(column).queryByRole("button", { name: "보내기", hidden: true });
}

const chatHistoryDocPaths = () => calls
  .filter((call) => call.url.pathname === "/api/chat/history")
  .map((call) => call.url.searchParams.get("doc_path"));

async function openSaga() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name: "사가 주제" }));
  await screen.findByRole("heading", { name: "사가 정리" });
  await screen.findByRole("tablist", { name: "질문과 채팅" });
  return user;
}

async function settle() { await new Promise((resolve) => setTimeout(resolve, 30)); }

describe("분할 중의 오른쪽 채팅 열", () => {
  it("창이 하나일 때는 지금처럼 오른쪽 열에 A 글의 채팅이 있다", async () => {
    renderPage();
    await waitFor(() => expect(chatInColumn()).not.toBeNull());
    expect(chatHistoryDocPaths()).toContain(STARTING_DOC);
  });

  it("B 창이 열리면 오른쪽 열에 채팅이 없고, 채팅은 창 안의 하나뿐이다", async () => {
    renderPage();
    const user = await openSaga();
    await settle();
    expect(chatInColumn()).toBeNull();
    await user.click(screen.getByRole("tab", { name: "채팅" }));
    const panel = screen.getByRole("tabpanel");
    await within(panel).findByRole("button", { name: "보내기" });
    expect(screen.getAllByRole("button", { name: "보내기", hidden: true })).toHaveLength(1);
    expect(chatInColumn()).toBeNull();
  });

  it("분할 중 Ctrl+/ 는 오른쪽 채팅 열을 열지 않는다", async () => {
    renderPage();
    const user = await openSaga();
    const historyBefore = chatHistoryDocPaths().length;
    await user.keyboard("{Control>}/{/Control}");
    await settle();
    expect(chatInColumn()).toBeNull();
    expect(chatHistoryDocPaths().slice(historyBefore)).not.toContain(SAGA_DOC);
  });

  it("✕ 로 창을 닫으면 오른쪽 열의 채팅이 A 글로 돌아온다", async () => {
    renderPage();
    const user = await openSaga();
    const historyBefore = chatHistoryDocPaths().length;
    await user.click(screen.getByRole("button", { name: "닫기 (ESC)" }));
    await waitFor(() => expect(chatInColumn()).not.toBeNull());
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    expect(chatHistoryDocPaths().slice(historyBefore)).toEqual([STARTING_DOC]);
  });

  it("Esc 로 창을 닫아도 오른쪽 열의 채팅이 A 글로 돌아온다", async () => {
    renderPage();
    const user = await openSaga();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(chatInColumn()).not.toBeNull());
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
    expect(chatHistoryDocPaths().at(-1)).toBe(STARTING_DOC);
  });
});

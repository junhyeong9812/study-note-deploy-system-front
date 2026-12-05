// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import LayoutShell from "@/features/layout/ui/LayoutShell";
import { ChatToggle } from "@/features/layout/ui/LayoutToggles";
import PaneReader from "./PaneReader";

/*
 * 분할 중의 머리띠 · 드로어(명세 2026-12-06 pane-quiz-chat-layout T2 — 리뷰 반영).
 * - 분할 중에는 머리띠의 채팅 토글 단추가 없다(채팅은 창 안에 하나).
 * - 좁은 화면에서 채팅 드로어를 연 채 분할이 되면 드로어가 닫힌다 — 덮개(backdrop)만 남지 않고, Esc 한 번에 창이 닫힌다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_MARKDOWN = "# 2단계 커밋\n\n- 다음 주제: [사가 주제](../15-saga/)";
const SAGA_REQUEST = "cs/distributed/15-saga.md";
const SAGA_DOC = "cs/distributed/15-saga/2-summary.md";

beforeEach(() => {
  fakeFrontRoutes((call: BackendCall) => {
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
  });
  window.localStorage.clear();
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

function renderPage(compact: boolean) {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: compact, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const view = render(
    <LayoutShell header={<header><ChatToggle /></header>} sidebar={<nav>트리</nav>} chatDocPath={STARTING_DOC} wide>
      <PaneReader initialPath={STARTING_DOC} initialMarkdown={STARTING_MARKDOWN} />
    </LayoutShell>,
  );
  const shell = view.container.firstElementChild as HTMLElement;
  return { shell, user: userEvent.setup() };
}

async function openSaga(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("link", { name: "사가 주제" }));
  await screen.findByRole("heading", { name: "사가 정리" });
  await screen.findByRole("tablist", { name: "질문과 채팅" });
}

describe("분할 중의 머리띠 채팅 토글", () => {
  it("창이 하나일 때는 토글 단추가 있고, 분할 중에는 없으며, 창을 닫으면 돌아온다", async () => {
    const { user } = renderPage(false);
    expect(screen.getByRole("button", { name: "문서 질문 챗" })).toBeInTheDocument();
    await openSaga(user);
    expect(screen.queryByRole("button", { name: "문서 질문 챗" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "닫기 (ESC)" }));
    expect(await screen.findByRole("button", { name: "문서 질문 챗" })).toBeInTheDocument();
  });
});

describe("좁은 화면 — 채팅 드로어를 연 채 분할", () => {
  it("분할이 되면 채팅 드로어가 닫히고 덮개가 없으며, Esc 한 번에 창이 닫힌다", async () => {
    const { shell, user } = renderPage(true);
    await user.click(screen.getByRole("button", { name: "문서 질문 챗" }));
    await waitFor(() => expect(shell).toHaveAttribute("data-drawer", "chat"));
    expect(shell.querySelector("[aria-hidden='true'][class*='backdrop']")).not.toBeNull();

    await openSaga(user);
    expect(shell).not.toHaveAttribute("data-drawer", "chat");
    expect(shell.querySelector("[class*='backdrop']")).toBeNull();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "사가 정리" })).toBeNull());
    expect(screen.queryByRole("tablist", { hidden: true })).toBeNull();
  });
});

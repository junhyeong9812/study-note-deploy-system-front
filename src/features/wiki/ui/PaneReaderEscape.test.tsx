// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import PaneReader from "./PaneReader";

/*
 * 분할 창의 Esc — 한글 조합 중의 Esc 는 창을 닫지 않는다(조합을 끝내는 키다). 조합이 아닌 Esc 는 지금처럼 맨 위 창을 닫는다.
 * (명세 2026-12-06 pane-quiz-chat-layout — T3 리뷰 반영, cs 주제 페이지의 B 창과 같은 규칙)
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_MARKDOWN = "# 2단계 커밋\n\n- 다음 주제: [사가 주제](../15-saga/)";
const SAGA_REQUEST = "cs/distributed/15-saga.md";
const SAGA_DOC = "cs/distributed/15-saga/2-summary.md";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function fakeRoutes() {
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
}

describe("PaneReader — Esc", () => {
  it("한글 조합 중의 Esc 는 창을 닫지 않고, 조합이 아닌 Esc 는 닫는다", async () => {
    fakeRoutes();
    render(<PaneReader initialPath={STARTING_DOC} initialMarkdown={STARTING_MARKDOWN} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "사가 주제" }));
    await screen.findByRole("heading", { name: "사가 정리" });

    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByRole("heading", { name: "사가 정리" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "사가 정리" })).toBeNull());
  });
});

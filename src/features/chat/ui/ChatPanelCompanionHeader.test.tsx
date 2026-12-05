// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * 채팅 머리의 함께 보는 글(명세 2026-12-06 pane-quiz-chat-layout T2 — 리뷰 반영).
 * 함께 보는 글이 있으면 머리의 경로 줄 아래에 "함께 보는 글: <경로(.md 뗀 것)>" 한 줄. 없으면 그 줄이 없다.
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const DOC_PATH = "cs/distributed/15-saga/2-summary.md";
const COMPANION_DOC_PATH = "cs/distributed/14-two-phase/2-summary.md";

beforeEach(() => {
  fakeFrontRoutes((call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      default: return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
  });
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("채팅 머리의 함께 보는 글", () => {
  it("함께 보는 글이 있으면 경로 줄 아래에 그 글의 경로(.md 뗀 것)를 한 줄로 보인다", () => {
    render(<ChatPanel docPath={DOC_PATH} companionDocPath={COMPANION_DOC_PATH} fillContainer />);
    const docLine = screen.getByText(DOC_PATH);
    const companionLine = screen.getByText("함께 보는 글: cs/distributed/14-two-phase/2-summary");
    expect(docLine.compareDocumentPosition(companionLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("함께 보는 글이 없으면 그 줄이 없다", () => {
    render(<ChatPanel docPath={DOC_PATH} fillContainer />);
    expect(screen.getByText(DOC_PATH)).toBeInTheDocument();
    expect(screen.queryByText(/함께 보는 글/)).toBeNull();
  });
});

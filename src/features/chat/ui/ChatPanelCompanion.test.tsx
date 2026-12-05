// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/*
 * 함께 보는 글을 주지 않은 채팅(오른쪽 열 · cs 주제 화면)의 요청은 지금과 같다(명세 2026-12-06 pane-quiz-chat-layout 2절 —
 * "companion_doc_path 가 없으면 채팅의 요청 · 프롬프트 · 기록이 지금과 같다"). 본문에 companion_doc_path 칸이 없다(null · 빈 값으로도 싣지 않는다).
 */

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const DOC_PATH = "cs/os/process/2-summary.md";
let calls: BackendCall[];

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

beforeEach(() => {
  ({ calls } = fakeFrontRoutes((call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: true } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": return sse([["token", { text: "로컬의 답" }], ["done", {}]]);
      case "/api/chat/escalate": return backendResponse(200, { success: true, data: { answer: "Claude 의 답", truncated: false } });
      default: return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
  }));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const postedBody = (pathname: string) => {
  const call = calls.find((each) => each.url.pathname === pathname && each.method === "POST");
  return call === undefined ? undefined : JSON.parse(call.body);
};

describe.each([
  ["오른쪽 열", false],
  ["칸을 채우는 채팅(cs 주제 화면)", true],
])("함께 보는 글이 없는 채팅 — %s", (_label, fillContainer) => {
  it("질문의 본문은 doc_path · question 뿐이다 — companion_doc_path 칸이 없다", async () => {
    render(<ChatPanel docPath={DOC_PATH} fillContainer={fillContainer} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "프로세스란?");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await screen.findByText("로컬의 답");
    const body = postedBody("/api/chat");
    expect(body).toEqual({ doc_path: DOC_PATH, question: "프로세스란?" });
    expect(Object.keys(body)).not.toContain("companion_doc_path");
  });

  it("Claude 넘김의 본문도 doc_path · question 뿐이다", async () => {
    render(<ChatPanel docPath={DOC_PATH} fillContainer={fillContainer} />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox"), "프로세스란?");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await screen.findByText("로컬의 답");
    await user.click(await screen.findByRole("button", { name: "더 정확한 답변 (Claude)" }));
    await screen.findByText("Claude 의 답");
    const body = postedBody("/api/chat/escalate");
    expect(body).toEqual({ doc_path: DOC_PATH, question: "프로세스란?" });
    expect(Object.keys(body)).not.toContain("companion_doc_path");
  });
});

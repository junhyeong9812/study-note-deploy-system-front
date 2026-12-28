// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/* 대화의 끝 — 감춰진 칸(닫힌 시트)에 이력이나 답이 와도, 처음 보일 때 끝에서 시작한다. 그 밖에는 읽던 자리를 옮기지 않는다 */

const END = 900;
let shown: boolean;
let resized: () => void;
/** 칸을 여닫는다 — 브라우저는 크기가 0 에서(으로) 바뀌었다고 알린다 */
const show = (next: boolean) => act(() => { shown = next; resized(); });
const list = () => screen.getByText("지난 질문").parentElement!;

beforeEach(() => {
  shown = false;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => (shown ? 300 : 0));
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(END);
  Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {   // 감춰진 칸은 스크롤되지 않는다
    if (shown) this.scrollTop = (options as ScrollToOptions).top!;
  } as Element["scrollTo"];
  fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/chat/history") return backendResponse(200, { success: true, data: { messages: [{ role: "user", content: "지난 질문" }] } });
    if (call.url.pathname === "/api/chat") return new Response('event:token\ndata:{"text":"답"}\n\nevent:done\ndata:{}\n\n', { headers: { "content-type": "text/event-stream" } });
    return backendResponse(200, { success: true, data: { owner: false } });
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("감춰진 질문 칸의 스크롤", () => {
  it("닫힌 사이 온 이력은 처음 열 때 끝에서, 올려 읽다 닫고 다시 열면 그 자리에서", async () => {
    render(<ChatPanel docPath="cs/os/2-summary.md" />);
    await screen.findByText("지난 질문");
    expect(list().scrollTop).toBe(0);
    show(true);
    expect(list().scrollTop).toBe(END);
    list().scrollTop = 120;
    show(false);
    show(true);
    expect(list().scrollTop).toBe(120);
  });

  it("닫힌 사이 새 답이 왔으면 다시 열 때 끝으로", async () => {
    render(<ChatPanel docPath="cs/os/2-summary.md" />);
    await screen.findByText("지난 질문");
    show(true);
    list().scrollTop = 120;
    show(false);
    await userEvent.type(screen.getByRole("textbox"), "왜?{Enter}");
    await screen.findByText("답");
    show(true);
    expect(list().scrollTop).toBe(END);
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/* 접는 질문 칸(cs 주제 화면의 큰 화면) — 접혀도 입력 줄은 남고, 대화가 있을 때만 펼치기 단추가 있다. 감추는 것은 스타일(data-folded) */

let messages: { role: string; content: string }[];
beforeEach(() => {
  messages = [];
  vi.stubGlobal("scrollTo", vi.fn());
  Element.prototype.scrollTo ??= () => {};
  fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/chat/history") return backendResponse(200, { success: true, data: { messages } });
    if (call.url.pathname === "/api/chat") return new Response('event:token\ndata:{"text":"답"}\n\nevent:done\ndata:{}\n\n', { headers: { "content-type": "text/event-stream" } });
    return backendResponse(200, { success: true, data: { owner: false } });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Folding() {
  const [open, setOpen] = useState(false);
  return <ChatPanel docPath="cs/os/2-summary.md" fold={{ open, onChange: setOpen }} />;
}
const folded = () => document.querySelector("[data-folded]")?.getAttribute("data-folded") ?? null;

describe("접는 질문 칸", () => {
  it("대화가 없으면 단추가 없고, 보내면 펴진다", async () => {
    render(<Folding />);
    expect(folded()).toBe("empty");
    expect(screen.queryByRole("button", { name: /대화/ })).toBeNull();
    await userEvent.type(screen.getByPlaceholderText("질문 입력"), "왜?{Enter}");
    expect(folded()).toBeNull();
    expect(await screen.findByRole("button", { name: "대화 접기" })).toHaveAttribute("aria-expanded", "true");
  });

  it("지난 대화가 있으면 접힌 채 펼치기 단추가 있고, 펴고 접을 수 있다", async () => {
    messages = [{ role: "user", content: "지난 질문" }];
    render(<Folding />);
    const unfold = await screen.findByRole("button", { name: "대화 펼치기" });
    expect(folded()).toBe("messages");
    await userEvent.click(unfold);
    expect(folded()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "대화 접기" }));
    expect(folded()).toBe("messages");
  });

  it("접는 칸이 아닌 곳은 늘 펴져 있고 단추가 없다", async () => {
    messages = [{ role: "user", content: "지난 질문" }];
    render(<ChatPanel docPath="cs/os/2-summary.md" />);
    await screen.findByText("지난 질문");
    expect(folded()).toBeNull();
    expect(screen.queryByRole("button", { name: /대화/ })).toBeNull();
  });

  it("글의 경로는 12px 이상이다", () => {
    const rule = readFileSync("src/features/chat/ui/ChatPanel.module.css", "utf8").split("\n").find((line) => line.startsWith(".path {"));
    expect(rule).toContain("font-size: var(--text-2xs);");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain("--text-2xs: 0.75rem;");
  });
});

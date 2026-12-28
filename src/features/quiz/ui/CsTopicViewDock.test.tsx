// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LayoutShell from "@/features/layout/ui/LayoutShell";
import type { SummarySection } from "@/features/quiz/lib/summarySections";
import PracticeList from "@/features/practice/ui/PracticeList";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import CsTopicView from "./CsTopicView";
import QuizPanel from "./QuizPanel";

/* 좁은 화면(<1200)의 주제 화면 — 아래 막대 · 시트, 그리고 큰 화면의 목차 자리.
 * 폭마다 무엇을 감추는가는 스타일이 정한다(readingLayoutStyles.test.ts · 브라우저) — 여기서는 상태(data-view · dialog)와 초점, 쓰던 답을 본다. */

const TOPIC = "cs/os/process";
const SUMMARY_PATH = `${TOPIC}/2-summary.md`;
const SECTIONS: SummarySection[] = [
  { id: "intro", title: "", level: 1, markdown: "# 프로세스" }, { id: "first", title: "첫 절", level: 2, markdown: "## 첫 절\n\n[다른 글](../thread/2-summary.md)" },
  { id: "inner", title: "안의 절", level: 3, markdown: "### 안의 절\n\n글" }, { id: "second", title: "둘째 절", level: 2, markdown: "## 둘째 절\n\n글" },
];
const envelope = (data: unknown) => backendResponse(200, { success: true, data });
let practiceCount: number;
let mediaListeners: Set<() => void>;
let narrow: boolean;

function resize(toNarrow: boolean) {
  act(() => { narrow = toNarrow; mediaListeners.forEach((listener) => listener()); });
}

beforeEach(() => {
  practiceCount = 1;
  narrow = true;
  mediaListeners = new Set();
  window.localStorage.clear();
  Element.prototype.scrollTo ??= () => {};
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return narrow; },
    addEventListener: (_type: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => mediaListeners.delete(listener),
  }));
  fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/quiz/questions": return envelope({
        topic: TOPIC, content_sha: "a".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: "none",
        questions: [1, 2].map((number) => ({ number, group: null, text: `질문 글 ${number}`, hash: "b".repeat(64), status: null })),
      });
      case "/api/practice/problems": return envelope({ topic: TOPIC, content_sha: "", problems: Array.from({ length: practiceCount }, (_, index) => (
        { path: `${TOPIC}/practice/${index}`, title: `문제 ${index}`, language: "go", kind: "implement", time_limit_seconds: 1 })) });
      case "/api/chat/history": return envelope({ messages: [] });
      case "/api/owner": return envelope({ owner: false });
      default: return backendRejection(503, "backend_unreachable");
    }
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

/** 절마다의 화면 위쪽 자리 — 글이 가려지면(hidden) 자리도 없다 */
let tops: Record<string, number>;
function placeSections(initial: Record<string, number>, height = 0) {
  tops = initial;
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) { return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList; });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) { return { top: tops[this.id] ?? 0, height } as DOMRect; });
}

async function renderTopic({ chatDocPath = SUMMARY_PATH }: { chatDocPath?: string | null } = {}) {
  render(
    <LayoutShell header={null} sidebar={<p>트리</p>} wide>
      <CsTopicView title="process" summary={{ path: SUMMARY_PATH, markdown: "" }} sections={SECTIONS} chatDocPath={chatDocPath}
                   quiz={<QuizPanel topic={TOPIC} />} practice={<PracticeList topic={TOPIC} />} />
    </LayoutShell>,
  );
  await screen.findByText("질문 글 1");
}
const dock = () => screen.getByRole("navigation", { name: "이 주제 안에서 옮기기" });
const dockButton = (name: RegExp) => within(dock()).getByRole("button", { name });
const currentInDock = () => within(dock()).getAllByRole("button").filter((button) => button.hasAttribute("aria-current")).map((button) => button.textContent);
const view = () => document.querySelector("[data-view]")?.getAttribute("data-view");

describe("좁은 화면의 아래 막대", () => {
  it("글 · 퀴즈 · 실습 · 질문 칸 — 목차의 자리와 답한 수를 함께 적는다", async () => {
    await renderTopic();
    await within(dock()).findByRole("button", { name: /실습/ });
    expect(within(dock()).getAllByRole("button").map((button) => button.textContent)).toEqual(
      ["글 목차 1/2", "퀴즈 2개 중 0개 답함", "실습 1문제", "문서에게 질문 채팅"]);
    expect(currentInDock()).toEqual(["글 목차 1/2"]);
  });

  it("실습 문제가 없으면 '실습'이 없다", async () => {
    practiceCount = 0;
    await renderTopic();
    expect(within(dock()).queryByRole("button", { name: /실습/ })).toBeNull();
  });

  it("퀴즈로 갔다 글로 돌아오면 읽던 자리로, 다시 퀴즈로 가면 쓰던 답이 그대로다", async () => {
    placeSections({});
    await renderTopic();
    vi.stubGlobal("scrollY", 700);
    await userEvent.click(dockButton(/^퀴즈/));
    expect(view()).toBe("quiz");
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    await userEvent.type(screen.getByRole("textbox", { name: "답" }), "쓰던 답");
    await userEvent.click(dockButton(/^글/));
    expect(view()).toBe("article");
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 700);
    await userEvent.click(dockButton(/^퀴즈/));
    expect(screen.getByRole("textbox", { name: "답" })).toHaveValue("쓰던 답");
  });

  it("글을 보며 '글'을 다시 누르면 목차가 시트로 열린다 — 초점은 안으로, 절을 고르면 닫힌다", async () => {
    await renderTopic();
    await userEvent.click(dockButton(/^글/));
    const sheet = screen.getByRole("dialog", { name: "목차" });
    expect(within(sheet).getByRole("button", { name: "닫기" })).toHaveFocus();
    expect(within(sheet).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["#s-first", "#s-inner", "#s-second"]);
    await userEvent.click(within(sheet).getByRole("link", { name: "둘째 절" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("시트 안에서 Tab 이 돌고, Esc 로 닫으면 연 단추로 돌아온다", async () => {
    await renderTopic();
    await userEvent.click(dockButton(/^글/));
    const sheet = screen.getByRole("dialog", { name: "목차" });
    expect(document.body.style.overflow).toBe("hidden");
    await userEvent.tab({ shift: true });
    expect(within(sheet).getByRole("link", { name: "둘째 절" })).toHaveFocus();
    await userEvent.tab();
    expect(within(sheet).getByRole("button", { name: "닫기" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dockButton(/^글/)).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("'이 절에 질문'은 질문 칸을 시트로 열고 입력 칸에 초점을 준다 — 닫으면 누른 단추로", async () => {
    await renderTopic();
    const ask = screen.getByRole("button", { name: "이 절에 질문: 둘째 절" });
    await userEvent.click(ask);
    const sheet = screen.getByRole("dialog", { name: "문서에게 질문" });
    expect(sheet).toHaveTextContent("대상: 둘째 절");
    expect(within(sheet).getByRole("textbox")).toHaveFocus();
    expect(currentInDock()).toEqual(["문서에게 질문 채팅"]);
    await userEvent.click(within(sheet).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ask).toHaveFocus();
  });

  it("쓰던 질문은 시트를 닫았다 열어도 남고, 한글을 조합하는 중의 Esc 는 닫지 않는다", async () => {
    await renderTopic();
    await userEvent.click(dockButton(/^문서에게/));
    const input = within(screen.getByRole("dialog")).getByRole("textbox");
    await userEvent.type(input, "쓰던 질문");
    act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true })); });
    expect(screen.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(dockButton(/^문서에게/));
    expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue("쓰던 질문");
  });

  it("주소의 조각이 절로 바뀌면 글로 돌아온다", async () => {
    await renderTopic();
    await userEvent.click(dockButton(/^퀴즈/));
    act(() => { window.history.replaceState(null, "", "#s-second"); window.dispatchEvent(new Event("hashchange")); });
    expect(view()).toBe("article");
  });

  it("스크롤하기 전에도 지금 절은 화면의 절이다 — 막대 · 시트 · 폭이 바뀐 뒤", async () => {
    placeSections({ "s-intro": -900, "s-first": -500, "s-inner": -300, "s-second": -20 });
    await renderTopic();
    expect(dockButton(/^글/)).toHaveTextContent("목차 2/2");
    await userEvent.click(dockButton(/^글/));
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "둘째 절" })).toHaveAttribute("aria-current", "location");
    await userEvent.keyboard("{Escape}");
    tops = { "s-intro": -900, "s-first": -20, "s-inner": 300, "s-second": 700 };
    act(() => { window.dispatchEvent(new Event("resize")); });
    await vi.waitFor(() => expect(dockButton(/^글/)).toHaveTextContent("목차 1/2"));
  });

  it("퀴즈를 보다 넓어지면 읽던 절의 그 자리로 — 글이 길이가 달라져도. 다시 좁아지면 글을 본다", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 800);
    vi.stubGlobal("scrollY", 3000);
    placeSections({ "s-intro": -2000, "s-first": -100, "s-inner": 900, "s-second": 1800 }, 1000);   // 첫 절의 30%(위에서 200px 의 줄)
    await renderTopic();
    await userEvent.click(dockButton(/^퀴즈/));
    vi.stubGlobal("innerWidth", 1300);
    vi.stubGlobal("scrollY", 0);
    placeSections({ "s-first": 700 }, 600);
    resize(false);
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 700 + 0.3 * 600 - 200);
    resize(true);
    expect(view()).toBe("article");
  });

  it("정리를 가려 두면 막대는 '퀴즈'를 가리키고, '글'을 누르면 정리를 펴서 보인다", async () => {
    await renderTopic();
    await userEvent.click(screen.getByRole("button", { name: "정리 가리고 풀기" }));
    expect(currentInDock()).toEqual(["퀴즈 2개 중 0개 답함"]);
    await userEvent.click(dockButton(/^글/));
    expect(screen.getByRole("region", { name: "정리" })).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(currentInDock()).toEqual(["글 목차 1/2"]);
  });

  it("읽던 자리를 쥔 뒤 정리를 가렸다가 '글'로 펴면 옛 자리로 건너뛰지 않는다", async () => {
    placeSections({});
    await renderTopic();
    vi.stubGlobal("scrollY", 700);
    await userEvent.click(dockButton(/^퀴즈/));
    await userEvent.click(dockButton(/^글/));
    await userEvent.click(screen.getByRole("button", { name: "정리 가리고 풀기" }));
    await userEvent.click(dockButton(/^글/));
    expect(screen.getByRole("region", { name: "정리" })).toBeVisible();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it("질문할 문서가 없어도 시트에 초점이 갈 곳(닫기)이 있다", async () => {
    await renderTopic({ chatDocPath: null });
    await userEvent.click(dockButton(/^문서에게/));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" })).toHaveFocus();
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("넓어지면 막대와 시트가 사라진다", async () => {
    await renderTopic();
    await userEvent.click(dockButton(/^문서에게/));
    resize(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "이 주제 안에서 옮기기" })).toBeNull();
    expect(document.body.style.overflow).toBe("");
    resize(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("큰 화면의 목차", () => {
  const treeContents = () => screen.queryByRole("navigation", { name: "읽는 자리와 목차" });

  it("트리 칸의 아래에 절이 있고, 정리를 가리면 사라진다", async () => {
    narrow = false;
    await renderTopic();
    expect(screen.getByRole("complementary", { name: "문서 트리" })).toContainElement(treeContents());
    expect(within(treeContents()!).getByRole("link", { name: "첫 절" })).toHaveAttribute("aria-current", "location");
    await userEvent.click(screen.getByRole("button", { name: "정리 가리고 풀기" }));
    expect(treeContents()).toBeNull();
  });

  it("스크롤하면 머리띠를 지난 마지막 절이 지금 절이다", async () => {
    narrow = false;
    await renderTopic();
    placeSections({ "s-intro": -900, "s-first": -500, "s-inner": -20, "s-second": 600 });
    act(() => { window.dispatchEvent(new Event("scroll")); });
    await vi.waitFor(() => expect(within(treeContents()!).getByRole("link", { name: "안의 절" })).toHaveAttribute("aria-current", "location"));
    expect(within(treeContents()!).getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1);
  });

  it("B 창이 열린 채 '질문 칸으로 가기'를 누르면 창을 닫고 질문 칸으로 간다", async () => {
    narrow = false;
    await renderTopic();
    await userEvent.click(screen.getByRole("button", { name: "이 절에 질문: 둘째 절" }));
    await userEvent.click(await screen.findByRole("link", { name: "다른 글" }));
    expect(screen.queryByRole("region", { name: "문서에게 질문" })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "질문 칸으로 가기" }));
    expect(within(screen.getByRole("region", { name: "문서에게 질문" })).getByRole("textbox")).toHaveFocus();
  });

  it("질문을 보내면 질문 칸이 펴지고 쓰던 답은 남는다", async () => {
    narrow = false;
    await renderTopic();
    const chatState = () => document.querySelector("[data-chat][data-view]")?.getAttribute("data-chat");
    await userEvent.type(screen.getByRole("textbox", { name: "답" }), "쓰던 답");
    expect(chatState()).toBe("closed");
    await userEvent.type(screen.getByPlaceholderText("질문 입력"), "왜?{Enter}");
    expect(chatState()).toBe("open");
    await userEvent.click(screen.getByRole("button", { name: "대화 접기" }));
    expect(chatState()).toBe("closed");
    expect(screen.getByRole("textbox", { name: "답" })).toHaveValue("쓰던 답");
  });
});

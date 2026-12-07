// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SUMMARY_KEY } from "@/features/quiz/lib/summaryFold";
import CsTopicView, { type CsTopicViewProps } from "./CsTopicView";

const SUMMARY_PATH = "cs/os/process/2-summary.md";
const SUMMARY = { path: SUMMARY_PATH, markdown: "## 프로세스란\n\n정리 글: 실행 중인 프로그램이 프로세스다." };
const FOLD_BUTTON_NAME = "정리 가리고 풀기";

const chatHistoryRequests: string[] = [];

beforeEach(() => {
  chatHistoryRequests.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (String(input).startsWith("/api/chat/history")) chatHistoryRequests.push(String(input));   // ⑪ 2c: 패널은 /api/owner 도 부른다 — 채팅 이력 요청만 센다
    return { ok: true, json: async () => ({ success: true, data: { messages: [] } }) };
  }));
  window.localStorage.clear();
});

// jsdom 에는 요소의 scrollTo 가 없다 — 채팅 패널이 새 말에 맞춰 내려 보내는 데 쓴다(배치와 무관)
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function renderCsTopic(overrides: Partial<CsTopicViewProps> = {}) {
  return render(
    <CsTopicView
      title="프로세스"
      summary={SUMMARY}
      quiz={<button type="button">퀴즈 자리의 단추</button>}
      chatDocPath={SUMMARY_PATH}
      {...overrides}
    />,
  );
}

function regions() {
  return {
    summary: screen.getByRole("region", { name: "정리" }),
    quiz: screen.getByRole("region", { name: "퀴즈" }),
    chat: screen.getByRole("region", { name: "문서에게 질문" }),
  };
}

function expectInDocumentOrder(elements: HTMLElement[]) {
  for (let index = 1; index < elements.length; index++) {
    const position = elements[index - 1].compareDocumentPosition(elements[index]);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
}

function foldButton() {
  return screen.getByRole("button", { name: FOLD_BUTTON_NAME });
}

describe("CsTopicView — 영역과 순서", () => {
  it("주제 이름이 제목이고, 정리 · 퀴즈 · 문서에게 질문이 각각 이름 붙은 영역이다", () => {
    renderCsTopic();
    expect(screen.getByRole("heading", { level: 1, name: "프로세스" })).toBeInTheDocument();
    const { summary, quiz, chat } = regions();
    expect(within(summary).getByRole("heading", { name: "프로세스란" })).toBeVisible();
    expect(within(summary).getByText("정리 글: 실행 중인 프로그램이 프로세스다.")).toBeVisible();
    expect(quiz).toBeVisible();
    expect(chat).toBeVisible();
  });

  it("DOM 순서가 정리 글 → 퀴즈 → 질문 칸이다", () => {
    renderCsTopic();
    const { summary, quiz, chat } = regions();
    expectInDocumentOrder([summary, quiz, chat]);
  });

  it("퀴즈의 영역에 props 로 받은 것을 그린다(04c 가 넣을 자리)", () => {
    renderCsTopic({ quiz: <p>퀴즈 컴포넌트가 들어갈 자리</p> });
    expect(within(regions().quiz).getByText("퀴즈 컴포넌트가 들어갈 자리")).toBeVisible();
  });

  it("키보드 순서도 접기 단추 → 퀴즈 → 질문 칸의 입력이다", async () => {
    const user = userEvent.setup();
    renderCsTopic();
    await user.tab();
    expect(foldButton()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "퀴즈 자리의 단추" })).toHaveFocus();
    await user.tab();
    expect(within(regions().chat).getByRole("textbox")).toHaveFocus();
  });

  it("정리 문서가 없으면 정리의 영역에 아직 작성 전이라고 보인다(빈 칸으로 두지 않는다)", () => {
    renderCsTopic({ summary: null });
    expect(within(regions().summary).getByText(/아직 작성 전/)).toBeVisible();
  });
});

describe("CsTopicView — 정답 글이 실릴 길이 없다", () => {
  it("props 는 제목 · 정리 문서 · 퀴즈 자리 · 채팅 대상 문서뿐이다 — 질문 · 정답 문서의 본문을 받는 칸이 없다", () => {
    expectTypeOf<keyof CsTopicViewProps>().toEqualTypeOf<"title" | "summary" | "quiz" | "chatDocPath" | "practice" | "pathLine" | "sections">();   // ⑭ P4: 실습 영역의 자리(문제 목록 — 테스트 · 모범 답안이 아니다) · ⑩ S4: 학습 경로 줄의 자리(경로의 이름 · 차례 · 링크만 — 글의 본문이 아니다)
    expectTypeOf<CsTopicViewProps["summary"]>().toEqualTypeOf<{ path: string; markdown: string } | null>();
    expectTypeOf<CsTopicViewProps["chatDocPath"]>().toEqualTypeOf<string | null>();
  });

  it("그린 DOM 에는 받은 정리 글과 퀴즈 자리만 있고 정답 탭이 없다", () => {
    const { container } = renderCsTopic();
    expect(screen.queryByRole("button", { name: "3 · 정답" })).toBeNull();
    expect(screen.queryByRole("button", { name: "1 · 질문" })).toBeNull();
    expect(container.textContent).toContain("정리 글: 실행 중인 프로그램이 프로세스다.");
  });
});

describe("CsTopicView — 정리 글 접기", () => {
  it("접기 단추는 펼침으로 시작하고 정리 글의 자리를 가리킨다", () => {
    renderCsTopic();
    const button = foldButton();
    expect(button).toHaveAttribute("aria-expanded", "true");
    const controlledId = button.getAttribute("aria-controls");
    expect(controlledId).toBeTruthy();
    const controlled = document.getElementById(controlledId!);
    expect(controlled).not.toBeNull();
    expect(controlled).toHaveTextContent("정리 글: 실행 중인 프로그램이 프로세스다.");
    expect(controlled).toBeVisible();
  });

  it("누르면 정리 글이 접혀 보이지 않고 접근성 트리에서도 빠지며, 퀴즈 · 질문 칸은 그대로다", async () => {
    const user = userEvent.setup();
    renderCsTopic();
    await user.click(foldButton());

    const button = foldButton();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById(button.getAttribute("aria-controls")!)).not.toBeVisible();
    expect(screen.queryByRole("heading", { name: "프로세스란" })).toBeNull();
    expect(screen.getByText("정리 글: 실행 중인 프로그램이 프로세스다.")).not.toBeVisible();

    const quiz = screen.getByRole("region", { name: "퀴즈" });
    const chat = screen.getByRole("region", { name: "문서에게 질문" });
    expect(within(quiz).getByRole("button", { name: "퀴즈 자리의 단추" })).toBeVisible();
    expect(within(chat).getByRole("textbox")).toBeVisible();
  });

  it("다시 누르면 펼쳐진다", async () => {
    const user = userEvent.setup();
    renderCsTopic();
    await user.click(foldButton());
    await user.click(foldButton());
    expect(foldButton()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "프로세스란" })).toBeVisible();
  });

  it("키보드의 Enter 로 접고 Space 로 편다", async () => {
    const user = userEvent.setup();
    renderCsTopic();
    await user.tab();
    expect(foldButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(foldButton()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "프로세스란" })).toBeNull();
    await user.keyboard(" ");
    expect(foldButton()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "프로세스란" })).toBeVisible();
  });

  it("접은 상태를 layout.summary 에 남기고, 다른 주제로 옮겨 가도(다시 그려도) 접힌 채로 시작한다", async () => {
    const user = userEvent.setup();
    const first = renderCsTopic();
    await user.click(foldButton());
    expect(window.localStorage.getItem(SUMMARY_KEY)).toBe("0");
    first.unmount();

    renderCsTopic({
      title: "스레드",
      summary: { path: "cs/os/thread/2-summary.md", markdown: "## 스레드란\n\n정리 글: 실행의 단위." },
      chatDocPath: "cs/os/thread/2-summary.md",
    });
    expect(foldButton()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "스레드란" })).toBeNull();

    await user.click(foldButton());
    expect(window.localStorage.getItem(SUMMARY_KEY)).toBe("1");
  });

  it("저장된 값이 접힘이면 새로 고친 화면도 접힌 채로 시작한다", () => {
    window.localStorage.setItem(SUMMARY_KEY, "0");
    renderCsTopic();
    expect(foldButton()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "프로세스란" })).toBeNull();
  });

  it("localStorage 를 못 쓰는 브라우저에서도 펼친 채로 그려지고 접기가 된다", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("SecurityError"); });
    const user = userEvent.setup();
    renderCsTopic();
    expect(foldButton()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "프로세스란" })).toBeVisible();
    await user.click(foldButton());
    expect(foldButton()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "프로세스란" })).toBeNull();
  });
});

describe("CsTopicView — 질문 칸(채팅)", () => {
  it("질문 칸은 정리 문서를 대상으로 한 채팅 하나다", () => {
    renderCsTopic();
    const chat = regions().chat;
    expect(within(chat).getAllByRole("button", { name: "보내기" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "보내기" })).toHaveLength(1);
    expect(chatHistoryRequests).toEqual([`/api/chat/history?doc_path=${encodeURIComponent(SUMMARY_PATH)}`]);
  });
});

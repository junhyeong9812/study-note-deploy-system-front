// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { STUDY_TOPIC, studyTopicAt, submittedStudyTopic, truthOf } from "@/features/study/lib/studyFixtures.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import StudyTopicView from "./StudyTopicView";

/* 단계 학습의 배치 — 왼쪽의 목차 · 좁은 화면의 아래 막대와 시트 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }), usePathname: () => `/study/${STUDY_TOPIC}`,
}));

let narrow: boolean;
let mediaListeners: Set<() => void>;
const resize = (toNarrow: boolean) => act(() => { narrow = toNarrow; mediaListeners.forEach((listener) => listener()); });

beforeEach(() => {
  narrow = true;
  mediaListeners = new Set();
  Element.prototype.scrollTo ??= () => {};
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return narrow; },
    addEventListener: (_type: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => mediaListeners.delete(listener),
  }));
  fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/chat/history") return backendResponse(200, { success: true, data: { messages: [] } });
    if (call.url.pathname === "/api/owner") return backendResponse(200, { success: true, data: { owner: false } });
    return backendRejection(503, "backend_unreachable");
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = () => render(<StudyTopicView topic={STUDY_TOPIC} initialData={studyTopicAt("contrasted2")} />);
const dock = () => screen.getByRole("navigation", { name: "이 화면 안에서 옮기기" });
const pick = (name: RegExp) => userEvent.click(within(dock()).getByRole("button", { name }));
const layoutStyles = readFileSync("src/features/study/ui/StudyTopicLayout.module.css", "utf8");

describe("목차", () => {
  it("절마다 번호 칸과 이름 — 제목을 받지 못한 절은 절 N, 지금 절은 하나", () => {
    show();
    const rows = [...screen.getByRole("navigation", { name: "목차" }).querySelectorAll("li")];
    expect(rows.map((row) => row.textContent)).toEqual([truthOf(1).title, truthOf(2).title, "절 3", "절 4"]);
    expect(rows.map((row) => row.querySelector("[data-number]")?.getAttribute("data-state"))).toEqual(["noQuiz", "done", "now", "left"]);
    expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual([null, null, "step", null]);
  });

  it("넓은 화면은 접힘을 이기고 늘 펴 있고, 좁은 화면은 접힘을 따른다", () => {
    const [wide, compact] = layoutStyles.split("@media (max-width: 1199px)");
    expect(wide).toMatch(/\.contents ul\[hidden\] \{ display: block; \}/);
    expect(compact).toMatch(/\.contents ul\[hidden\] \{ display: none; \}/);
  });

  it("아래 막대는 좁은 화면에만 있고, 그동안 키보드 초점의 자리를 비운다", () => {
    const [wide, compact] = layoutStyles.split("@media (max-width: 1199px)");
    expect(wide).toMatch(/\.page > \.narrowDock \{ display: none; \}/);
    expect(compact).toMatch(/\.page > \.narrowDock \{ display: flex; \}/);
    expect(compact).toMatch(/html:has\(\.page\):not\(:has\(\.narrowDock :focus\)\) \{ scroll-padding-bottom: 76px; \}/);
  });
});

describe("좁은 화면의 시트", () => {
  it("막대에 지금 절과 끝낸 수가 있고, 목차를 열면 초점이 시트로 간다 — Esc 로 닫으면 막대로 돌아온다", async () => {
    show();
    expect(within(dock()).getAllByRole("button").map((button) => button.textContent)).toEqual(["학습 절 3", "목차 2 중 1 끝", "문서에게 질문 채팅"]);
    await pick(/목차/);
    const sheet = screen.getByRole("dialog", { name: "목차" });
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(within(dock()).getByRole("button", { name: /목차/ })).toHaveAttribute("aria-current", "true");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(dock()).getByRole("button", { name: /목차/ })).toHaveFocus();
  });

  it("목차에서 절을 고르면 시트가 닫힌다", async () => {
    show();
    await pick(/목차/);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: new RegExp(truthOf(2).title) }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("이 절에 질문은 질문 시트를 열고 그 절을 싣는다 — 넓은 화면에서는 시트가 아니다", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    const sheet = await screen.findByRole("dialog", { name: "문서에게 질문" });
    expect(sheet).toHaveTextContent(truthOf(2).title);
    await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement));
    cleanup();
    narrow = false;
    show();
    await userEvent.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("폭이 바뀌면 시트를 닫고, 쓰던 예측과 질문은 남는다", async () => {
    show();
    await userEvent.type(screen.getByRole("textbox", { name: "내 예측" }), "쓰던 예측");
    await pick(/문서에게 질문/);
    const question = within(screen.getByRole("dialog")).getByRole("textbox");
    await userEvent.type(question, "쓰던 질문");
    resize(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    resize(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(question).toHaveValue("쓰던 질문");
    expect(screen.getByRole("textbox", { name: "내 예측" })).toHaveValue("쓰던 예측");
  });
});

describe("기록을 지우기 전에 보낸 요청의 늦은 응답", () => {
  const cellStates = () => [...screen.getByRole("navigation", { name: "목차", hidden: true }).querySelectorAll("[data-number]")].map((cell) => cell.getAttribute("data-state"));
  const deleteRecords = () => act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });

  it.each<["낸 대조" | "다시 받던 상태", number]>([["낸 대조", 1], ["다시 받던 상태", 2]])("%s — 지운 기록으로 절을 끝냄으로 칠하지 않고 지금 상태를 다시 받는다", async (late, topicCalls) => {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    let deleted = false, received = 0;
    const beforeDeletion = () => opened.then(() => backendResponse(200, { success: true, data: submittedStudyTopic(studyTopicAt("contrasted2")) }));
    fakeFrontRoutes((call) => {
      if (call.url.pathname === "/api/study/contrasts") return late === "낸 대조" ? beforeDeletion() : backendRejection(409, "not_current");
      if (call.url.pathname !== "/api/study/topic") return backendRejection(503, "backend_unreachable");
      received += 1;
      return deleted ? backendResponse(200, { success: true, data: studyTopicAt("start") }) : beforeDeletion();
    });
    render(<StudyTopicView topic={STUDY_TOPIC} initialData={studyTopicAt("predicted2")} />);
    await userEvent.click(screen.getByRole("button", { name: "방향은 같았다" }));
    await userEvent.click(screen.getByRole("button", { name: "대조 내기" }));
    await waitFor(() => expect(received).toBe(topicCalls - 1));
    deleted = true;
    deleteRecords();
    await act(async () => { open(); });
    await waitFor(() => expect(received).toBe(topicCalls));
    expect(await screen.findByRole("heading", { name: /^예측/ })).toBeInTheDocument();
    expect(cellStates()).toEqual(["noQuiz", "now", "left", "left"]);
  });
});

describe("응답이 늦게 온 때의 초점", () => {
  async function submitContrast() {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    fakeFrontRoutes((call) => {
      if (call.url.pathname === "/api/study/contrasts") return opened.then(() => backendResponse(200, { success: true, data: submittedStudyTopic(studyTopicAt("contrasted2")) }));
      if (call.url.pathname === "/api/chat/history") return backendResponse(200, { success: true, data: { messages: [] } });
      return backendRejection(503, "backend_unreachable");
    });
    render(<StudyTopicView topic={STUDY_TOPIC} initialData={studyTopicAt("predicted2")} />);
    await userEvent.click(screen.getByRole("button", { name: "방향은 같았다" }));
    await userEvent.click(screen.getByRole("button", { name: "대조 내기" }));
    return async () => {
      await act(async () => { open(); });
      await waitFor(() => expect(screen.queryByRole("button", { name: "대조 내기" })).toBeNull());
    };
  }

  it("기다리고 있었으면 다음 할 일의 제목으로 간다", async () => {
    const arrive = await submitContrast();
    await arrive();
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-step"));
  });

  it.each([["목차", /목차/], ["질문", /질문/]])("%s 시트를 열었으면 시트에 남는다", async (_, name) => {
    const arrive = await submitContrast();
    await pick(name);
    const sheet = screen.getByRole("dialog");
    await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement));
    const focused = document.activeElement;
    await arrive();
    expect(focused).toHaveFocus();
  });

  it("넓은 화면에서 채팅에 쓰고 있으면 이어 친 글이 그 칸에 들어간다", async () => {
    narrow = false;
    const arrive = await submitContrast();
    const box = screen.getByPlaceholderText("질문 입력");
    await userEvent.type(box, "쓰던 ");
    await arrive();
    await userEvent.keyboard("질문");
    expect(box).toHaveValue("쓰던 질문");
  });
});

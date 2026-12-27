// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { envelope, learningPathReply, stubSiteFetch, type LearningPathData } from "@/shared/api/fakeLearningBackend.testing";
import HistoryBarChart from "./HistoryBarChart";
import Header from "@/shared/ui/Header";

/*
 * ⑩ S4 조각 2(T4) 의견의 반영 — 막대의 title 에 읽음의 수 · 모달 "경로" 탭의 칸에 읽을 글의 낱말("읽음" · "읽기 전").
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_PATH = {
  id: "history/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
  next_topic: { topic: "history/java/java-9", name: "java-9" },
  topics: [
    { topic: "history/java/java-8", name: "java-8", kind: "reading", state: "completed", questions_total: 0, questions_answered: 0, questions_correct: 0 },
    { topic: "history/java/java-9", name: "java-9", kind: "reading", state: "not_started", questions_total: 0, questions_answered: 0, questions_correct: 0 },
  ],
} as unknown as LearningPathData;

beforeEach(() => {
  stubSiteFetch({
    "/api/learning/history": () => envelope({
      progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
      current_path: { id: "history/java", name: "java", topics_total: 2, topics_completed: 1 },
      days: [{ date: "2026-12-06", answered: 0, correct: 0, read: 1, topics: [], completed: [{ topic: "history/java/java-8", name: "java-8" }] }],
    }),
    "/api/learning/paths": () => envelope({
      progress: "loaded", content_sha: "d".repeat(40), resume: null,
      groups: [{ id: "history", title: "변천사", parallel: true, section: "history", paths: [
        { id: "history/java", name: "java", topics_total: 2, topics_completed: 1, topics_started: 1, next_topic: { topic: "history/java/java-9", name: "java-9" } },
      ] }],
    }),
    "/api/learning/path": learningPathReply(HISTORY_PATH),
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.body.style.overflow = "";
});

describe("막대의 title — 그날의 읽음의 수", () => {
  it("시도와 읽음이 있는 날 '… 2문제 · 읽음 3편' · 읽음만 있는 날 '읽음 1편'", () => {
    render(<HistoryBarChart label="막대" maxHeightPixels={16}
                            bars={[{ date: "2026-12-05", answered: 2, read: 3 }, { date: "2026-12-06", answered: 0, read: 1 }]} />);
    const bars = Array.from(screen.getByRole("img", { name: "막대" }).children) as HTMLElement[];
    expect(bars[0]).toHaveAttribute("title", "2026-12-05 · 2문제 · 읽음 3편");
    expect(bars[1]).toHaveAttribute("title", "2026-12-06 · 읽음 1편");
  });
});

describe("모달 '경로' 탭 — 읽을 글의 칸", () => {
  it("kind reading 의 주제는 '<이름>: 읽음' · '<이름>: 읽기 전'(칸은 끝냄 · 시작 전과 같은 모양)", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await user.click(await screen.findByRole("button", { name: "공부 기록 열기" }));
    const dialog = screen.getByRole("dialog", { name: "공부 기록" });
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    const panel = within(dialog).getByRole("tabpanel");
    await user.click(await within(panel).findByRole("button", { name: "단계 보기" }));
    const topics = await within(panel).findAllByRole("listitem", { name: /^java-\d+: / });
    expect(topics.map((topic) => topic.getAttribute("aria-label"))).toEqual(["java-8: 읽음", "java-9: 읽기 전"]);
    expect(topics.map((topic) => within(topic).getByRole("img").getAttribute("aria-label"))).toEqual(["1번 읽음", "2번 읽기 전"]);
    expect(topics.map((topic) => within(topic).getByRole("img").dataset.state)).toEqual(["done", "left"]);
  });
});

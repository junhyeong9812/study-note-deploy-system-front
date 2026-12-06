// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  envelope, learningPathReply, learningPathsData, stubSiteFetch, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import Header from "@/shared/ui/Header";

/*
 * ⑩ S4 조각 2(T4) — 머리띠의 막대와 공부 기록 모달의 "읽음". backend(T3)의 history 답에서 날마다 `read`(그날 "읽음"으로 표시해 지금도 읽음인 글의 수)가 온다.
 * - 막대의 높이 = 그날의 answered + read(`read` 칸이 없으면 0 으로).
 * - 모달의 기록 탭: 읽음이 있으면 그 날의 줄에 "읽음 N편"(예 "1문제 · 1 맞음 · 읽음 3편" — 시도가 0 이고 읽음만 있으면 "읽음 2편").
 *   끝낸 주제의 줄("끝냄: …")은 그대로.
 * 계약: 명세 끝의 "조각 2 의 계약"(T3 6항 · T4) · "조각 2 — 설계 선검증의 반영" 3항 · TESTING-learning-path.md 의 "조각 2" 절.
 * `Header` 를 그려 DOM 과 브라우저의 요청만 본다(조각 1b 의 테스트와 같은 관례).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const PROGRESS_BUTTON_NAME = "공부 기록 열기";

interface ReadingHistoryDay {
  date: string; answered: number; correct: number; read?: number;
  topics: { topic: string; name: string; answered: number; correct: number }[];
  completed: { topic: string; name: string }[];
}

/** 날 넷 — 12-06: 시도 1 · 읽음 3(합 4) / 12-05: 시도 2 · 읽음 0(합 2) / 12-04: 시도 0 · 읽음 2(합 2 — 읽음만 있는 날) / 12-03: 시도 3 · read 칸 없음(합 3) */
const READING_DAYS: ReadingHistoryDay[] = [
  { date: "2026-12-06", answered: 1, correct: 1, read: 3,
    topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 1, correct: 1 }],
    completed: [{ topic: "history/java/java-8", name: "java-8" }] },
  { date: "2026-12-05", answered: 2, correct: 2, read: 0,
    topics: [{ topic: "cs/os/09-semaphore", name: "09-semaphore", answered: 2, correct: 2 }], completed: [] },
  { date: "2026-12-04", answered: 0, correct: 0, read: 2, topics: [],
    completed: [{ topic: "history/java/java-5", name: "java-5" }, { topic: "history/java/java-6", name: "java-6" }] },
  { date: "2026-12-03", answered: 3, correct: 1,
    topics: [{ topic: "cs/os/07-scheduling", name: "07-scheduling", answered: 3, correct: 1 }], completed: [] },
];

function readingHistoryData(days: ReadingHistoryDay[] = READING_DAYS) {
  return {
    progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
    current_path: { id: "history/java", name: "java", topics_total: 28, topics_completed: 4 },
    days,
  };
}

let historyReply: SiteReply;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-06T12:00:00+09:00"));
  historyReply = () => envelope(readingHistoryData());
  stubSiteFetch({
    "/api/learning/history": (url) => historyReply(url),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/learning/path": learningPathReply(),
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.body.style.overflow = "";
});

async function headerChart(): Promise<HTMLElement> {
  render(<Header />);
  const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
  return within(progressButton).getByRole("img", { name: "최근 30일의 공부량" });
}

function barHeight(chart: HTMLElement, date: string): number {
  const bar = (Array.from(chart.children) as HTMLElement[]).find((candidate) => candidate.dataset.date === date);
  if (!bar) throw new Error(`${date} 의 막대가 없다`);
  return parseFloat(bar.style.height || "0");
}

/** 모달의 기록 탭 — 날짜별 목록(탭의 첫 ol)의 줄 가운데 "MM-DD" 로 시작하는 것 */
async function recordRowOf(monthDay: string): Promise<HTMLElement> {
  const user = userEvent.setup();
  if (screen.queryByRole("dialog", { name: "공부 기록" }) === null) {
    if (screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME }) === null) render(<Header />);
    await user.click(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME }));
  }
  const panel = within(screen.getByRole("dialog", { name: "공부 기록" })).getByRole("tabpanel");
  const list = panel.querySelector("ol");
  expect(list, "기록 탭에 날짜별 목록(ol)이 없다").not.toBeNull();
  const row = [...list!.querySelectorAll<HTMLElement>(":scope > li")].find((candidate) => (candidate.textContent ?? "").includes(monthDay));
  expect(row, `${monthDay} 의 줄이 없다`).toBeDefined();
  return row!;
}

describe("머리띠의 막대 — 높이 = 그날의 answered + read", () => {
  it("배포의 차례(잠금): read 칸이 더해진 답에도 진행 단추를 그린다", async () => {
    await headerChart();
  });

  it("읽음만 있는 날(시도 0 · 읽음 2)의 막대도 높이가 있다", async () => {
    const chart = await headerChart();
    expect(barHeight(chart, "2026-12-04")).toBeGreaterThan(0);
  });

  it("시도 1 · 읽음 3 인 날(합 4)이 시도 2 · 읽음 0 인 날(합 2)보다 높다", async () => {
    const chart = await headerChart();
    expect(barHeight(chart, "2026-12-06")).toBeGreaterThan(barHeight(chart, "2026-12-05"));
  });

  it("합이 같은 날(시도 2 · 읽음 0 과 시도 0 · 읽음 2)은 높이가 같다", async () => {
    const chart = await headerChart();
    expect(barHeight(chart, "2026-12-04")).toBe(barHeight(chart, "2026-12-05"));
  });

  it("read 칸이 없는 날(옛 backend)은 read 를 0 으로 센다 — 시도 3 인 날(합 3)은 합 4 보다 낮고 합 2 보다 높다", async () => {
    const chart = await headerChart();
    const noReadField = barHeight(chart, "2026-12-03");
    expect(noReadField).toBeLessThan(barHeight(chart, "2026-12-06"));
    expect(noReadField).toBeGreaterThan(barHeight(chart, "2026-12-05"));
  });

  it("어느 날에도 read 칸이 없는 답(옛 backend)은 지금처럼 시도의 수로 그린다", async () => {
    historyReply = () => envelope(readingHistoryData(READING_DAYS.map(({ read: _read, ...day }) => day)));
    const chart = await headerChart();
    expect(barHeight(chart, "2026-12-04")).toBe(0);
    expect(barHeight(chart, "2026-12-03")).toBeGreaterThan(barHeight(chart, "2026-12-05"));
  });
});

describe("공부 기록 모달의 기록 탭 — 그 날의 줄에 '읽음 N편'", () => {
  it("시도와 읽음이 함께 있는 날: '1문제 · 1 맞음 · 읽음 3편'", async () => {
    const row = await recordRowOf("12-06");
    expect(row).toHaveTextContent("1문제 · 1 맞음 · 읽음 3편");
  });

  it("읽음만 있는 날(시도 0): '읽음 2편' — '0문제'를 쓰지 않는다", async () => {
    const row = await recordRowOf("12-04");
    expect(row).toHaveTextContent("읽음 2편");
    expect(row).not.toHaveTextContent("0문제");
  });

  it("읽음이 0 이거나 read 칸이 없는 날에는 '읽음'이 없다 — 지금처럼 'N문제 · M 맞음'", async () => {
    const zero = await recordRowOf("12-05");
    expect(zero).toHaveTextContent("2문제 · 2 맞음");
    expect(zero).not.toHaveTextContent("읽음");
    const missing = await recordRowOf("12-03");
    expect(missing).toHaveTextContent("3문제 · 1 맞음");
    expect(missing).not.toHaveTextContent("읽음");
  });

  it("읽음으로 끝낸 글은 지금처럼 '끝냄: <이름>, <이름>' 줄에", async () => {
    const row = await recordRowOf("12-04");
    expect(row).toHaveTextContent("끝냄: java-5, java-6");
  });
});

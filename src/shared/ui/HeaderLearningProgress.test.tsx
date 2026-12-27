// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import {
  callsTo, envelope, learningPathReply, learningPathsData, rejection, stubSiteFetch, type SiteCall, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import Header from "@/shared/ui/Header";

/*
 * ⑩ S4 조각 1b(T2c) — 머리띠의 진행 단추 · 사용자 표시 · 공부 기록의 모달.
 * 계약: 명세 `docs/cross-cutting/plans/2026-12-06/learning-path/requirement-spec.md` 끝의 "조각 1b 의 계약"(T2b 의 history 꼴 · T2c)
 * · 9절 "T1 의 계약"(paths · path) · `TESTING-learning-path.md` 의 "조각 1b" 절.
 * `Header` 를 그려(클라이언트 조각이 마운트되게) DOM 과 브라우저의 요청만 본다 — 조각의 이름 · 파일에는 기대지 않는다.
 * 오늘은 답의 `today`(한국 시각의 하루) — 브라우저의 시계는 일부러 다른 날(12-09)에 둔다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_PATHNAME = "/api/learning/history";
const PROGRESS_BUTTON_NAME = "공부 기록 열기";
const USER_BUTTON_NAME = "사용자 정보 열기";

interface HistoryTopic { topic: string; name: string; answered: number; correct: number }
interface HistoryDay { date: string; answered: number; correct: number; topics: HistoryTopic[]; completed: { topic: string; name: string }[] }
interface HistoryData {
  progress: "none" | "loaded" | "unavailable"; today: string; visitor_label: string | null;
  current_path: { id: string; name: string; topics_total: number; topics_completed: number } | null;
  days: HistoryDay[];
}

/** 시도가 있는 날 넷 — 최근 날짜 먼저(backend 의 차례). 10-01 은 최근 30일 밖 · 최근 12주 안 */
const HISTORY_DAYS: HistoryDay[] = [
  { date: "2026-12-06", answered: 6, correct: 4,
    topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 6, correct: 4 }],
    completed: [{ topic: "cs/os/09-semaphore", name: "09-semaphore" }, { topic: "cs/os/08-mutex", name: "08-mutex" }] },
  { date: "2026-12-05", answered: 2, correct: 2,
    topics: [
      { topic: "cs/os/09-semaphore", name: "09-semaphore", answered: 1, correct: 1 },
      { topic: "playground/sql/joins", name: "joins", answered: 1, correct: 1 },
    ],
    completed: [] },
  { date: "2026-11-10", answered: 3, correct: 1,
    topics: [{ topic: "cs/os/07-scheduling", name: "07-scheduling", answered: 3, correct: 1 }], completed: [] },
  { date: "2026-10-01", answered: 4, correct: 4,
    topics: [{ topic: "cs/os/01-process", name: "01-process", answered: 4, correct: 4 }], completed: [] },
];

/** `GET /api/learning/history` 의 data(명세 "조각 1b 의 계약" T2b 의 꼴) — os 9/38 · 세션 a1b2c3 */
function historyData(overrides: Partial<HistoryData> = {}): HistoryData {
  return {
    progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
    current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
    days: HISTORY_DAYS,
    ...overrides,
  };
}

let historyReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  // 브라우저의 시계는 답의 today(12-06)와 다른 날 — 막대의 오늘은 답의 today 를 따라야 한다
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T12:00:00+09:00"));
  historyReply = () => envelope(historyData());
  ({ calls } = stubSiteFetch({
    [HISTORY_PATHNAME]: (url) => historyReply(url),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/learning/path": learningPathReply(),
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  document.body.style.overflow = "auto";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.body.style.overflow = "";
});

/** 브라우저의 호출이 끝나고 그 결과가 그려질 틈(act 안에서 — 상태 갱신의 경고가 콘솔에 나지 않게) */
async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

/** 머리띠를 그리고 진행 단추가 나타나기를 기다린다 */
async function renderHeaderWithProgress() {
  const user = userEvent.setup();
  render(<Header />);
  const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
  return { user, progressButton };
}

/** 막대 그림(role=img)의 막대들 — 그림의 바로 아래 요소가 날마다 하나(왼쪽 = 오래된 날 · 오른쪽 = 오늘) */
function barsOf(chart: HTMLElement): HTMLElement[] {
  return Array.from(chart.children) as HTMLElement[];
}
/** 막대의 높이 — 인라인 style 의 height 값(단위는 묻지 않는다) */
function barHeight(bar: HTMLElement): number {
  return parseFloat(bar.style.height || "0");
}
function barOfDate(chart: HTMLElement, date: string): HTMLElement {
  const bar = barsOf(chart).find((candidate) => candidate.dataset.date === date);
  if (!bar) throw new Error(`${date} 의 막대가 없다`);
  return bar;
}

async function openModal() {
  const { user, progressButton } = await renderHeaderWithProgress();
  await user.click(progressButton);
  const dialog = screen.getByRole("dialog", { name: "공부 기록" });
  return { user, progressButton, dialog };
}

describe("머리띠의 진행 단추 — 조회", () => {
  it("서버 렌더(HTML)에는 진행 단추 · 사용자 표시가 없고 기록을 부르지 않는다", async () => {
    // @types/react-dom 이 없다 — 쓰는 함수 하나의 꼴만 적는다
    const serverModule = "react-dom/server";
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const html = renderToString(<Header />);
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(0);
    expect(html).not.toContain(PROGRESS_BUTTON_NAME);
    expect(html).not.toContain(USER_BUTTON_NAME);
    expect(html).toContain("로드맵 보기");
    expect(html).not.toContain("학습 경로");
  });

  it("마운트 뒤 브라우저에서 /api/learning/history?days=84 를 한 번 부른다", async () => {
    await renderHeaderWithProgress();
    await settle();
    const historyCalls = callsTo(calls, HISTORY_PATHNAME);
    expect(historyCalls).toHaveLength(1);
    expect(historyCalls[0].url.searchParams.get("days")).toBe("84");
    // 모달을 열기 전에는 경로를 부르지 않는다
    expect(callsTo(calls, "/api/learning/paths")).toHaveLength(0);
    expect(callsTo(calls, "/api/learning/path")).toHaveLength(0);
  });
});

describe("머리띠의 진행 단추 — progress 가 loaded 일 때", () => {
  it("진행 단추 안에 최근 30일의 막대 30개 — 왼쪽은 오늘(답의 today)에서 29일 앞 · 가장 오른쪽이 today", async () => {
    const { progressButton } = await renderHeaderWithProgress();
    const chart = within(progressButton).getByRole("img", { name: "최근 30일의 공부량" });
    const bars = barsOf(chart);
    expect(bars).toHaveLength(30);
    expect(bars[0].dataset.date).toBe("2026-11-07");
    expect(bars[29].dataset.date).toBe("2026-12-06");
  });

  it("막대의 높이는 그날 낸 시도의 수 — 시도가 없는 날은 0 · 많이 낸 날이 더 높다 · 30일 밖의 날은 막대가 없다", async () => {
    const { progressButton } = await renderHeaderWithProgress();
    const chart = within(progressButton).getByRole("img", { name: "최근 30일의 공부량" });
    expect(barHeight(barOfDate(chart, "2026-12-04"))).toBe(0);
    expect(barHeight(barOfDate(chart, "2026-11-07"))).toBe(0);
    const today = barHeight(barOfDate(chart, "2026-12-06"));
    const yesterday = barHeight(barOfDate(chart, "2026-12-05"));
    const november = barHeight(barOfDate(chart, "2026-11-10"));
    expect(yesterday).toBeGreaterThan(0);
    expect(november).toBeGreaterThan(yesterday);   // 3 > 2
    expect(today).toBeGreaterThan(november);       // 6 > 3
    expect(barsOf(chart).some((bar) => bar.dataset.date === "2026-10-01")).toBe(false);
  });

  it("진행 단추에 지금 경로의 '<이름> <끝낸 수>/<전체 수>'", async () => {
    const { progressButton } = await renderHeaderWithProgress();
    expect(progressButton.textContent).toMatch(/os\s?9\/38/);
  });

  it("지금 경로가 없으면(current_path null) 진행 단추는 막대와 '기록' — 최근 30일이 비어도 글자가 있고 접근 이름은 그대로다", async () => {
    for (const days of [HISTORY_DAYS, []]) {
      historyReply = () => envelope(historyData({ current_path: null, days }));
      const { progressButton } = await renderHeaderWithProgress();
      expect(within(progressButton).getByRole("img", { name: "최근 30일의 공부량" })).toBeInTheDocument();
      expect(within(progressButton).getByText("기록")).toBeInTheDocument();
      expect(progressButton.textContent).toBe("기록");
      expect(progressButton).toHaveAccessibleName(PROGRESS_BUTTON_NAME);
      expect(progressButton).not.toHaveAttribute("aria-describedby");
      cleanup();
    }
  });

  // 12-09(header-progress-review) — 사용자 표시는 진행 단추 옆이 아니라 헤더의 오른쪽 끝(자리의 단언은 HeaderReviewRoadmap.test.tsx) · 글자 "로드맵 보기"(12-27)
  it("사용자 표시 '세션 <visitor_label>' 단추가 있고 '로드맵 보기' 링크(/learn)도 그대로", async () => {
    await renderHeaderWithProgress();
    expect(screen.getByRole("button", { name: USER_BUTTON_NAME })).toHaveTextContent("세션 a1b2c3");
    expect(screen.getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
  });
});

// 12-09(header-progress-review) 고침 1 의 1 — 기록이 없음(none)이 확인된 방문자에게만 "공부 시작하기"(→ /learn) ·
// 실패(unavailable · 503 · 꼴 틀림 · 던짐)는 진행 단추도 "공부 시작하기"도 그리지 않는다(옛 계약: 모두 아무것도 그리지 않음)
describe("머리띠의 진행 단추 — 기록이 없으면 '공부 시작하기' · 읽지 못하면 아무것도", () => {
  it("progress none(기록 없는 브라우저) → '공부 시작하기'(→ /learn) · 진행 단추 · 사용자 표시가 없고 머리띠의 나머지는 그대로 · 콘솔 오류 없음", async () => {
    historyReply = () => envelope(historyData({ progress: "none", days: [], current_path: null }));
    const consoleError = vi.spyOn(console, "error");
    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(1);
    expect(screen.getByRole("link", { name: "공부 시작하기" })).toHaveAttribute("href", "/learn");
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.queryByText(/세션 /)).toBeNull();
    expect(screen.getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
    expect(screen.getByRole("link", { name: "최근 바뀐 글" })).toHaveAttribute("href", "/recent");
    expect(consoleError).not.toHaveBeenCalled();
  });

  const FAILED: [string, SiteReply][] = [
    ["progress unavailable(기록 저장소 장애)", () => envelope(historyData({ progress: "unavailable", days: [] }))],
    ["503 backend_unreachable", () => rejection(503, "backend_unreachable")],
    ["꼴이 틀린 답(days 가 배열이 아님)", () => envelope({ ...historyData(), days: "broken" })],
    ["꼴이 틀린 답(data 가 null)", () => envelope(null)],
    ["fetch 가 던짐(네트워크 끊김)", () => { throw new TypeError("Failed to fetch"); }],
  ];

  it.each(FAILED)("%s → 진행 단추 · '공부 시작하기' · 사용자 표시가 모두 없고 머리띠의 나머지는 그대로 · 콘솔 오류 없음", async (_label, reply) => {
    historyReply = reply;
    const consoleError = vi.spyOn(console, "error");
    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "공부 시작하기" })).toBeNull();
    expect(screen.queryByText("공부 시작하기")).toBeNull();
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.queryByText(/세션 /)).toBeNull();
    expect(screen.getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
    expect(screen.getByRole("link", { name: "최근 바뀐 글" })).toHaveAttribute("href", "/recent");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("푸터에서 퀴즈 기록을 지우면(사건) 기록을 다시 불러 — 기록이 없어졌으면 진행 단추 · 사용자 표시가 사라지고 '공부 시작하기'", async () => {
    await renderHeaderWithProgress();
    historyReply = () => envelope(historyData({ progress: "none", days: [], current_path: null }));
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.getByRole("link", { name: "공부 시작하기" })).toHaveAttribute("href", "/learn");
  });
});

describe("공부 기록의 모달 — 열기 · 탭", () => {
  it("진행 단추를 누르면 모달(aria-modal) — 탭 '기록' · '경로' · '나' 가운데 '기록'이 골라져 있고 고른 탭만 tabpanel", async () => {
    expect(screen.queryByRole("dialog")).toBeNull();
    const { dialog } = await openModal();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const tablist = within(dialog).getByRole("tablist", { name: "공부 기록의 보기" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["기록", "경로", "나"]);
    expect(within(tablist).getByRole("tab", { name: "기록" })).toHaveAttribute("aria-selected", "true");
    expect(within(tablist).getByRole("tab", { name: "경로" })).toHaveAttribute("aria-selected", "false");
    expect(within(tablist).getByRole("tab", { name: "나" })).toHaveAttribute("aria-selected", "false");
    expect(within(dialog).getAllByRole("tabpanel")).toHaveLength(1);
  });

  it("사용자 표시를 누르면 같은 모달이 '나' 탭으로 열린다 — '세션 <visitor_label>' · 설명 · 링크 없음", async () => {
    const { user } = await renderHeaderWithProgress();
    await user.click(screen.getByRole("button", { name: USER_BUTTON_NAME }));
    const dialog = screen.getByRole("dialog", { name: "공부 기록" });
    expect(within(dialog).getByRole("tab", { name: "나" })).toHaveAttribute("aria-selected", "true");
    const panels = within(dialog).getAllByRole("tabpanel");
    expect(panels).toHaveLength(1);
    expect(panels[0]).toHaveTextContent("세션 a1b2c3");
    expect(panels[0]).toHaveTextContent("이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다.");
    expect(within(panels[0]).queryAllByRole("link")).toHaveLength(0);
  });

  it("모달 아래에 '전체 보기' 링크(→ /learn)", async () => {
    const { dialog } = await openModal();
    expect(within(dialog).getByRole("link", { name: "전체 보기" })).toHaveAttribute("href", "/learn");
  });
});

describe("공부 기록의 모달 — 기록 탭", () => {
  it("최근 12주의 막대 84개 — 가장 오른쪽이 today · 30일 밖(10-01)의 날도 높이가 있다", async () => {
    const { dialog } = await openModal();
    const panel = within(dialog).getByRole("tabpanel");
    const chart = within(panel).getByRole("img", { name: "최근 12주의 공부량" });
    const bars = barsOf(chart);
    expect(bars).toHaveLength(84);
    expect(bars[0].dataset.date).toBe("2026-09-14");
    expect(bars[83].dataset.date).toBe("2026-12-06");
    expect(barHeight(barOfDate(chart, "2026-10-01"))).toBeGreaterThan(0);
    expect(barHeight(barOfDate(chart, "2026-10-02"))).toBe(0);
  });

  it("날짜별 목록(ol) — 최근 날짜 먼저 · 시도가 있는 날만 · 날짜는 'MM-DD (요일)'", async () => {
    const { dialog } = await openModal();
    const panel = within(dialog).getByRole("tabpanel");
    const list = within(panel).getAllByRole("list")[0];
    expect(list.tagName).toBe("OL");
    const items = Array.from(list.children).filter((child) => child.tagName === "LI") as HTMLElement[];
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("12-06 (일)");
    expect(items[1]).toHaveTextContent("12-05 (토)");
    expect(items[2]).toHaveTextContent("11-10 (화)");
    expect(items[3]).toHaveTextContent("10-01 (목)");
  });

  it("날짜의 줄 — '<낸 수>문제 · <맞은 수> 맞음' · 주제 링크(→ /wiki/<topic>)와 '<낸 수> 가운데 <맞은 수> 맞음' · 끝낸 주제", async () => {
    const { dialog } = await openModal();
    const list = within(within(dialog).getByRole("tabpanel")).getAllByRole("list")[0];
    const [today, yesterday] = Array.from(list.children).filter((child) => child.tagName === "LI") as HTMLElement[];

    expect(today).toHaveTextContent("6문제 · 4 맞음");
    expect(within(today).getByRole("link", { name: "10-deadlock" })).toHaveAttribute("href", "/wiki/cs/os/10-deadlock");
    expect(today).toHaveTextContent("6 가운데 4 맞음");
    expect(today).toHaveTextContent("끝냄: 09-semaphore, 08-mutex");

    expect(yesterday).toHaveTextContent("2문제 · 2 맞음");
    expect(within(yesterday).getByRole("link", { name: "09-semaphore" })).toHaveAttribute("href", "/wiki/cs/os/09-semaphore");
    // 경로 밖의 주제(playground)도 그날의 주제로 싣는다
    expect(within(yesterday).getByRole("link", { name: "joins" })).toHaveAttribute("href", "/wiki/playground/sql/joins");
    expect(yesterday).toHaveTextContent("1 가운데 1 맞음");
    expect(yesterday).not.toHaveTextContent("끝냄:");
  });

  it("기록이 하나도 없으면(days 빈 배열) '아직 기록이 없습니다.'", async () => {
    historyReply = () => envelope(historyData({ days: [] }));
    const { dialog } = await openModal();
    const panel = within(dialog).getByRole("tabpanel");
    expect(panel).toHaveTextContent("아직 기록이 없습니다.");
    expect(within(panel).queryByRole("listitem")).toBeNull();
  });
});

describe("공부 기록의 모달 — 경로 탭", () => {
  it("'경로' 탭을 처음 고를 때 /api/learning/paths 를 한 번 부른다(그 전에는 부르지 않는다 · 다시 골라도 다시 부르지 않는다)", async () => {
    const { user, dialog } = await openModal();
    expect(callsTo(calls, "/api/learning/paths")).toHaveLength(0);
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    await within(dialog).findAllByRole("button", { name: "단계 보기" });
    expect(callsTo(calls, "/api/learning/paths")).toHaveLength(1);
    await user.click(within(dialog).getByRole("tab", { name: "기록" }));
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    await settle();
    expect(callsTo(calls, "/api/learning/paths")).toHaveLength(1);
  });

  it("Part 묶음마다 제목과 경로 줄 — 이름 · '<전체> 가운데 <끝낸 수>' · progressbar · '단계 보기'(접힘)", async () => {
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    const panel = within(dialog).getByRole("tabpanel");
    const stepButtons = await within(panel).findAllByRole("button", { name: "단계 보기" });
    expect(stepButtons).toHaveLength(4);
    for (const button of stepButtons) expect(button).toHaveAttribute("aria-expanded", "false");
    for (const title of ["Part 0", "Part 1", "Part 2"]) expect(panel).toHaveTextContent(title);
    for (const name of ["math", "architecture", "os", "network"]) expect(within(panel).getByText(name, { exact: false })).toBeInTheDocument();
    expect(panel).toHaveTextContent("22 가운데 3");
    expect(panel).toHaveTextContent("5 가운데 2");
    const bars = within(panel).getAllByRole("progressbar");
    expect(bars).toHaveLength(4);
    // 차례는 backend 의 차례 — math · architecture · os · network
    expect(bars[1]).toHaveAttribute("aria-valuenow", "3");
    expect(bars[1]).toHaveAttribute("aria-valuemax", "22");
    expect(bars[3]).toHaveAttribute("aria-valuenow", "2");
    expect(bars[3]).toHaveAttribute("aria-valuemax", "5");
  });

  it("'단계 보기'를 누르면 /api/learning/path?id=<경로 id> 를 불러 주제마다 번호 칸 하나를 차례대로", async () => {
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    const panel = within(dialog).getByRole("tabpanel");
    const networkButton = (await within(panel).findAllByRole("button", { name: "단계 보기" }))[3];
    expect(callsTo(calls, "/api/learning/path")).toHaveLength(0);
    await user.click(networkButton);
    expect(networkButton).toHaveAttribute("aria-expanded", "true");
    const topics = await within(panel).findAllByRole("listitem", { name: /: (끝냄|진행 중|시작 전|퀴즈 없음)$/ });
    const pathCalls = callsTo(calls, "/api/learning/path");
    expect(pathCalls).toHaveLength(1);
    expect(pathCalls[0].url.searchParams.get("id")).toBe("cs/network");
    expect(topics.map((topic) => topic.getAttribute("aria-label"))).toEqual([
      "01-osi: 끝냄", "02-ip: 끝냄", "03-tcp: 진행 중", "04-udp: 시작 전", "05-dns: 퀴즈 없음",
    ]);
    expect(topics.map((topic) => within(topic).getByRole("img").getAttribute("aria-label"))).toEqual([
      "1번 끝냄", "2번 끝냄", "3번 진행 중", "4번 시작 전", "5번 퀴즈 없음",
    ]);
    expect(topics.map((topic) => within(topic).getByRole("img").dataset.state)).toEqual(["done", "done", "part", "left", "noQuiz"]);
    // 칸 아래의 범례 — 이 경로에 있는 상태의 낱말
    for (const word of ["끝냄", "진행 중", "시작 전", "퀴즈 없음"]) expect(within(panel).getByText(word)).toBeVisible();
  });

  it("경로 하나의 조회가 실패하면 그 자리에 '불러오지 못했습니다.'", async () => {
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    const panel = within(dialog).getByRole("tabpanel");
    const osButton = (await within(panel).findAllByRole("button", { name: "단계 보기" }))[2];   // cs/os — 가짜는 404
    await user.click(osButton);
    expect(await within(panel).findByText("불러오지 못했습니다.")).toBeInTheDocument();
    expect(callsTo(calls, "/api/learning/path")[0].url.searchParams.get("id")).toBe("cs/os");
    expect(within(panel).queryAllByRole("listitem", { name: /: (끝냄|진행 중|시작 전|퀴즈 없음)$/ })).toHaveLength(0);
  });
});

describe("공부 기록의 모달 — 닫기 · 포커스 · 스크롤 잠금", () => {
  it("열리면 포커스가 모달 안으로 간다", async () => {
    const { dialog } = await openModal();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("'닫기' 단추 → 모달이 DOM 에서 사라지고 포커스가 진행 단추로", async () => {
    const { user, dialog, progressButton } = await openModal();
    await user.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(progressButton).toHaveFocus();
  });

  it("Esc → 닫히고 포커스가 모달을 연 단추(사용자 표시)로", async () => {
    const { user } = await renderHeaderWithProgress();
    const userButton = screen.getByRole("button", { name: USER_BUTTON_NAME });
    await user.click(userButton);
    expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(userButton).toHaveFocus();
  });

  it("한글 조합 중(isComposing)의 Esc 는 닫지 않는다", async () => {
    const { dialog } = await openModal();
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();
  });

  it("모달 바깥(배경 — dialog 를 감싼 막)을 누르면 닫히고 포커스가 진행 단추로 · 모달 안을 누르면 닫히지 않는다", async () => {
    const { user, dialog, progressButton } = await openModal();
    await user.click(within(dialog).getByRole("tabpanel"));
    expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();
    const backdrop = dialog.parentElement!;
    expect(backdrop).not.toBe(document.body);
    await user.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(progressButton).toHaveFocus();
  });

  it("모달이 열린 동안 body 의 스크롤이 잠기고(overflow hidden) 닫으면 원래 값으로", async () => {
    const { user, dialog } = await openModal();
    expect(document.body.style.overflow).toBe("hidden");
    await user.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(document.body.style.overflow).toBe("auto");
  });
});

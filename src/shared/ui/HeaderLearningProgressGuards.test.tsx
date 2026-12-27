// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  callsTo, envelope, learningPathReply, learningPathsData, networkPathData, rejection, stubSiteFetch, NETWORK_TOPICS,
  type SiteCall, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import Header from "@/shared/ui/Header";

/*
 * ⑩ S4 조각 1b(T2c) 리뷰 반영 — 머리띠의 공부 기록이 지켜야 하는 것 가운데 계약 테스트(HeaderLearningProgress.test.tsx)가 보지 않던 것:
 * 모달의 Esc 가 뒤의 창 · 드로어에 닿지 않는다 · 답의 안쪽 칸의 꼴 · 모달 안의 포커스 가두기 · 조회를 60초 쥔다 ·
 * 늦게 온 앞의 답 · 경로 전체의 실패 · 진행 글자의 접근 설명.
 * 쥔 조회는 localStorage 에 있다 — 테스트마다 비운다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_PATHNAME = "/api/learning/history";
const PROGRESS_BUTTON_NAME = "공부 기록 열기";
const USER_BUTTON_NAME = "사용자 정보 열기";
const NOW = new Date("2026-12-06T12:00:00+09:00").getTime();

function historyData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
    current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
    days: [{
      date: "2026-12-06", answered: 6, correct: 4,
      topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 6, correct: 4 }],
      completed: [{ topic: "cs/os/09-semaphore", name: "09-semaphore" }],
    }],
    ...overrides,
  };
}
const NO_RECORDS = () => envelope(historyData({ progress: "none", days: [], current_path: null }));

let historyReply: SiteReply;
let pathsReply: SiteReply;
let pathReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  historyReply = () => envelope(historyData());
  pathsReply = () => envelope(learningPathsData());
  pathReply = learningPathReply();
  ({ calls } = stubSiteFetch({
    [HISTORY_PATHNAME]: (url) => historyReply(url),
    "/api/learning/paths": (url) => pathsReply(url),
    "/api/learning/path": (url) => pathReply(url),
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  document.body.style.overflow = "";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.body.style.overflow = "";
});

async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

async function openModal() {
  const user = userEvent.setup();
  render(<Header />);
  const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
  await user.click(progressButton);
  return { user, progressButton, dialog: screen.getByRole("dialog", { name: "공부 기록" }) };
}

describe("모달의 Esc — 뒤의 창 · 드로어(window 의 keydown)에 닿지 않는다", () => {
  it("모달이 열린 채 Esc → 모달만 닫히고 window 에 단 다른 keydown 리스너는 불리지 않는다", async () => {
    await openModal();
    const otherListener = vi.fn();
    window.addEventListener("keydown", otherListener);
    try {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(otherListener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", otherListener);
    }
  });

  it("한글 조합 중의 Esc 는 모달이 가로채지 않는다(닫지도 막지도 않는다)", async () => {
    await openModal();
    const otherListener = vi.fn();
    window.addEventListener("keydown", otherListener);
    try {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape", isComposing: true });
      expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();
      expect(otherListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", otherListener);
    }
  });
});

describe("답의 안쪽 칸의 꼴이 틀리면 진행 단추 · 사용자 표시를 그리지 않는다(쪽은 무너지지 않는다)", () => {
  const LONG_LABEL = "a".repeat(300);
  const withoutVisitorLabel = () => { const data = historyData(); delete data.visitor_label; return data; };
  const CASES: [string, () => unknown][] = [
    ["current_path.name 이 객체", () => historyData({ current_path: { id: "cs/os", name: { text: "os" }, topics_total: 38, topics_completed: 9 } })],
    ["current_path.topics_total 이 음수", () => historyData({ current_path: { id: "cs/os", name: "os", topics_total: -1, topics_completed: 9 } })],
    ["days[].topics[].name 이 객체", () => historyData({ days: [{ date: "2026-12-06", answered: 1, correct: 1,
      topics: [{ topic: "cs/os/10-deadlock", name: { text: "x" }, answered: 1, correct: 1 }], completed: [] }] })],
    ["days[].answered 가 정수가 아님", () => historyData({ days: [{ date: "2026-12-06", answered: 1.5, correct: 1, topics: [], completed: [] }] })],
    ["days[].completed[].name 이 수", () => historyData({ days: [{ date: "2026-12-06", answered: 1, correct: 1, topics: [],
      completed: [{ topic: "cs/os/09-semaphore", name: 9 }] }] })],
    ["visitor_label 키가 없음", withoutVisitorLabel],
    ["visitor_label 이 300자", () => historyData({ visitor_label: LONG_LABEL })],
    ["progress 가 모르는 값", () => historyData({ progress: "everything" })],
  ];

  it.each(CASES)("%s → 진행 단추 · 사용자 표시가 없다 · 콘솔 오류 없음", async (_label, data) => {
    historyReply = () => envelope(data());
    const consoleError = vi.spyOn(console, "error");
    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("모달의 경로 탭 — 답의 꼴 · 실패", () => {
  it("경로 전체의 조회가 실패하면(503) 탭에 '불러오지 못했습니다.'", async () => {
    pathsReply = () => rejection(503, "backend_unreachable");
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    expect(await within(dialog).findByText("불러오지 못했습니다.")).toBeInTheDocument();
    expect(within(dialog).queryAllByRole("button", { name: "단계 보기" })).toHaveLength(0);
  });

  it("경로 전체의 경로 이름이 객체면 탭에 '불러오지 못했습니다.'", async () => {
    const broken = learningPathsData();
    (broken.groups[1].paths[0] as unknown as Record<string, unknown>).name = { text: "architecture" };
    pathsReply = () => envelope(broken);
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    expect(await within(dialog).findByText("불러오지 못했습니다.")).toBeInTheDocument();
  });

  it("경로 전체의 끝낸 수가 수가 아니면 탭에 '불러오지 못했습니다.'", async () => {
    const broken = learningPathsData();
    (broken.groups[2].paths[0] as unknown as Record<string, unknown>).topics_completed = "2";
    pathsReply = () => envelope(broken);
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    expect(await within(dialog).findByText("불러오지 못했습니다.")).toBeInTheDocument();
  });

  it("경로 하나의 주제 이름이 객체면 그 자리에 '불러오지 못했습니다.'", async () => {
    const topics = NETWORK_TOPICS.map((topic, index) => (index === 1 ? { ...topic, name: { text: "02-ip" } } : topic));
    pathReply = learningPathReply(networkPathData({ topics: topics as typeof NETWORK_TOPICS }));
    const { user, dialog } = await openModal();
    await user.click(within(dialog).getByRole("tab", { name: "경로" }));
    const networkButton = (await within(dialog).findAllByRole("button", { name: "단계 보기" }))[3];
    await user.click(networkButton);
    expect(await within(dialog).findByText("불러오지 못했습니다.")).toBeInTheDocument();
    expect(within(dialog).queryAllByRole("listitem", { name: /: (끝냄|진행 중|시작 전|퀴즈 없음)$/ })).toHaveLength(0);
  });
});

describe("모달 안의 포커스 가두기", () => {
  it("첫 요소(닫기)에서 Shift+Tab → 마지막 요소(전체 보기) · 마지막에서 Tab → 첫 요소", async () => {
    const { user, dialog } = await openModal();
    const closeButton = within(dialog).getByRole("button", { name: "닫기" });
    const fullViewLink = within(dialog).getByRole("link", { name: "전체 보기" });
    expect(closeButton).toHaveFocus();
    await user.tab({ shift: true });
    expect(fullViewLink).toHaveFocus();
    await user.tab();
    expect(closeButton).toHaveFocus();
  });
});

describe("조회를 60초 쥔다 — 쪽마다 다시 마운트되어도 다시 부르지 않는다", () => {
  it("60초 안에 다시 마운트하면 요청이 늘지 않고 쥔 답을 그린다 · 60초가 지나면 다시 부른다", async () => {
    render(<Header />);
    await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    cleanup();

    vi.setSystemTime(NOW + 59_000);
    render(<Header />);
    expect(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeInTheDocument();
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(1);
    cleanup();

    vi.setSystemTime(NOW + 61_000);
    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
  });

  it("기록 지우기 사건은 쥔 것을 버리고 다시 부른다 — 그 뒤의 마운트는 새로 쥔 답(기록 없음)을 쓴다", async () => {
    render(<Header />);
    await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    historyReply = NO_RECORDS;
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    cleanup();

    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
  });

  it("지우기 사건 뒤의 다시 부름이 실패해도 지우기 전에 쥔 답(기록 있음)을 쓰지 않는다", async () => {
    render(<Header />);
    await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    historyReply = () => rejection(503, "backend_unreachable");
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    cleanup();

    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
  });

  it("실패한 조회(503)는 쥐지 않는다 — 다시 마운트하면 다시 부른다", async () => {
    historyReply = () => rejection(503, "backend_unreachable");
    render(<Header />);
    await settle();
    cleanup();
    historyReply = () => envelope(historyData());
    render(<Header />);
    expect(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeInTheDocument();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
  });
});

describe("늦게 온 앞의 답이 뒤의 답을 덮지 않는다", () => {
  it("지우기 사건 뒤 — 뒤의 조회(기록 없음)가 먼저 오고 앞의 조회(기록 있음)가 늦게 와도 단추는 없다 · 쥔 것도 뒤의 답", async () => {
    let releaseFirst: (response: Response) => void = () => {};
    historyReply = () => new Promise<Response>((resolve) => { releaseFirst = resolve; });
    render(<Header />);
    await settle();
    historyReply = NO_RECORDS;
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    releaseFirst(envelope(historyData()));
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    cleanup();

    render(<Header />);
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
  });
});

describe("진행 단추의 접근 설명", () => {
  it("접근 이름은 '공부 기록 열기' 그대로 · 설명으로 진행 글자 '<경로 이름> <끝낸 수>/<전체 수>'", async () => {
    render(<Header />);
    const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    expect(progressButton).toHaveAccessibleDescription(/os\s?9\/38/);
  });
});

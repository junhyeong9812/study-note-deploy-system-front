// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { accountReply } from "@/shared/api/fakeBackend.testing";
import { callsTo, envelope, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import { reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";
import { forgetReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import Header from "@/shared/ui/Header";

/*
 * 머리띠의 두 줄(2026-12-27) — 첫 줄은 찾기와 화면 단추, 둘째 줄은 이름이 "학습 메뉴"인 nav(진행 · 복습 · 로드맵 보기 · 사용자 표시 · 로그인).
 * 정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-27/header-three-layer/requirement-spec.md` 의 ① · ②.
 * 줄의 높이 · 넘침 · 가림 · 폭마다 감추는 것은 jsdom 이 계산하지 못한다 — 브라우저에서 본다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_PATHNAME = "/api/learning/history";
const REVIEW_PATHNAME = "/api/review/today";
const ACCOUNT_PATHNAME = "/api/account/me";
const PROGRESS = "공부 기록 열기";
const START = "공부 시작하기";
const ROADMAP = "로드맵 보기";
const USER = "사용자 정보 열기";
const LOGIN = "로그인";

const HISTORY = {
  progress: "loaded", today: "2026-12-27", visitor_label: "a1b2c3",
  current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 }, days: [],
};
const NEVER: SiteReply = () => new Promise<Response>(() => {});
const FAILED: SiteReply = () => rejection(503, "backend_unreachable");
const LOADED: SiteReply = () => envelope(HISTORY);
const NO_RECORDS: SiteReply = () => envelope({ ...HISTORY, progress: "none", visitor_label: null, current_path: null });
const ANONYMOUS: SiteReply = () => accountReply({ available: true, logged_in: false, login: null });
const MEMBER: SiteReply = () => accountReply({ available: true, logged_in: true, login: "octocat" });
const LOGIN_OFF: SiteReply = () => accountReply();
/** 끝나지 않은 복습 셋 */
const THREE_REVIEWS: SiteReply = () => envelope(reviewTodayData(
  [reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")]));

let historyReply: SiteReply;
let reviewReply: SiteReply;
let accountStateReply: SiteReply;
let calls: SiteCall[];

function forgetEverything() {
  window.localStorage.clear();
  window.sessionStorage.clear();
  forgetReviewTodayCount();
  announceAccount(undefined);
}

beforeEach(() => {
  historyReply = LOADED;
  reviewReply = THREE_REVIEWS;
  accountStateReply = ANONYMOUS;
  ({ calls } = stubSiteFetch({
    [HISTORY_PATHNAME]: (url) => historyReply(url),
    [REVIEW_PATHNAME]: (url) => reviewReply(url),
    [ACCOUNT_PATHNAME]: (url) => accountStateReply(url),
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  forgetEverything();
});

afterEach(() => {
  cleanup();
  forgetEverything();
  vi.unstubAllGlobals();
  document.body.style.overflow = "";
});

/** 조회의 답이 그려질 틈까지 */
async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

async function renderHeader(node: ReactNode = <Header />) {
  const result = render(node);
  await settle();
  return result;
}

const banner = () => screen.getByRole("banner");
const learningMenu = () => within(banner()).getByRole("navigation", { name: "학습 메뉴" });

/** 링크 · 단추 · 입력의 접근 이름(테마 단추는 고른 테마에 따라 이름이 달라 앞 낱말만) */
function nameOf(element: Element): string {
  const name = (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim();
  return name.startsWith("테마 ") ? "테마" : name;
}
const controlNames = (container: Element) => [...container.querySelectorAll("a, button, input")].map(nameOf);

/** 트리 단추와 챗 단추까지 서는 글 화면의 머리띠 */
const LAYOUT: LayoutApi = {
  treeOpen: true, chatOpen: false, chatAvailable: true, drawerOpen: false, toggleTree: vi.fn(), toggleChat: vi.fn(), reportPane: vi.fn(),
};
const headerInLayout = <LayoutContext.Provider value={LAYOUT}><Header /></LayoutContext.Provider>;

const FIRST_ROW = ["문서 트리", "study-note", "노트 검색", "검색", "최근 바뀐 글", "스터디 레퍼런스", "테마", "문서 질문 챗"];
const SECOND_ROW = [PROGRESS, "복습 3", ROADMAP, USER, LOGIN];

describe("머리띠의 두 줄 — 무엇이 어느 줄에 있나", () => {
  it("header 는 하나이고 그 안에 이름이 '학습 메뉴'인 nav 가 하나 있다", async () => {
    const { container } = await renderHeader(headerInLayout);
    expect(container.querySelectorAll("header")).toHaveLength(1);
    expect(within(banner()).getAllByRole("navigation", { name: "학습 메뉴" })).toHaveLength(1);
  });

  it("찾기 · 최근 바뀐 글 · 스터디 레퍼런스 · 테마 · 트리와 챗 단추는 학습 메뉴 밖이고 그 앞에 이 차례로 있다", async () => {
    await renderHeader(headerInLayout);
    const menu = learningMenu();
    const outside = [...banner().querySelectorAll("a, button, input")].filter((element) => !menu.contains(element));
    expect(outside.map(nameOf)).toEqual(FIRST_ROW);
    for (const element of outside) {
      expect(element.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING, nameOf(element)).toBeTruthy();
    }
  });

  it("학습 메뉴는 진행 → 복습 → 로드맵 보기 → 사용자 표시 → 로그인의 차례다", async () => {
    await renderHeader(headerInLayout);
    const menu = learningMenu();
    expect(controlNames(menu)).toEqual(SECOND_ROW);
    expect(within(menu).getByRole("button", { name: PROGRESS })).toHaveTextContent(/os\s?9\/38/);
    expect(within(menu).getByRole("img", { name: "최근 30일의 공부량" })).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: "복습 3" })).toHaveAttribute("href", "/review");
    expect(within(menu).getByRole("link", { name: ROADMAP })).toHaveAttribute("href", "/learn");
    expect(within(menu).getByRole("button", { name: USER })).toHaveTextContent("세션 a1b2c3");
    expect(within(menu).getByRole("link", { name: LOGIN })).toHaveAttribute("href", "/api/account/login?return_to=%2F");
  });

  it("Tab 은 첫 줄을 다 지난 뒤 둘째 줄을 보이는 차례대로 지난다", async () => {
    const user = userEvent.setup();
    await renderHeader(headerInLayout);
    const visited: string[] = [];
    for (let step = 0; step < FIRST_ROW.length + SECOND_ROW.length; step++) {
      await user.tab();
      visited.push(nameOf(document.activeElement!));
    }
    expect(visited).toEqual([...FIRST_ROW, ...SECOND_ROW]);
  });
});

describe("학습 메뉴 — 기록과 로그인의 상태마다", () => {
  const STATES: [string, SiteReply, SiteReply, string[]][] = [
    ["기록 있음 · 로그인 전", LOADED, ANONYMOUS, [PROGRESS, "복습 3", ROADMAP, USER, LOGIN]],
    ["기록 있음 · 로그인함", LOADED, MEMBER, [PROGRESS, "복습 3", ROADMAP, USER]],
    ["기록 있음 · 로그인 기능 꺼짐", LOADED, LOGIN_OFF, [PROGRESS, "복습 3", ROADMAP, USER]],
    ["기록 있음 · 로그인 상태를 모름", LOADED, FAILED, [PROGRESS, "복습 3", ROADMAP, USER]],
    ["기록 있음 · 로그인 상태의 응답 전", LOADED, NEVER, [PROGRESS, "복습 3", ROADMAP, USER]],
    ["기록 없음 · 로그인 전", NO_RECORDS, ANONYMOUS, [START, "복습 3", ROADMAP, LOGIN]],
    ["기록 없음 · 로그인함", NO_RECORDS, MEMBER, [START, "복습 3", ROADMAP, USER]],
    ["기록 없음 · 로그인 기능 꺼짐", NO_RECORDS, LOGIN_OFF, [START, "복습 3", ROADMAP]],
    ["기록 실패 · 로그인 전", FAILED, ANONYMOUS, ["복습 3", ROADMAP, LOGIN]],
    ["기록 실패 · 로그인함", FAILED, MEMBER, ["복습 3", ROADMAP, USER]],
    ["기록 실패 · 로그인 상태를 모름", FAILED, FAILED, ["복습 3", ROADMAP]],
    ["둘 다 응답 전", NEVER, NEVER, ["복습 3", ROADMAP]],
  ];

  it.each(STATES)("%s", async (_label, history, account, expected) => {
    historyReply = history;
    accountStateReply = account;
    await renderHeader();
    const menu = learningMenu();
    expect(controlNames(menu)).toEqual(expected);
    expect(within(menu).getByRole("link", { name: ROADMAP })).toHaveAttribute("href", "/learn");
    if (expected.includes(START)) expect(within(menu).getByRole("link", { name: START })).toHaveAttribute("href", "/learn");
    if (expected.includes(USER)) {
      expect(within(menu).getByRole("button", { name: USER })).toHaveTextContent(account === MEMBER ? "octocat" : "세션 a1b2c3");
    }
  });

  it.each([["응답 전", NEVER], ["실패", FAILED]])("복습의 수까지 %s — 그래도 '복습'(글자만)과 '로드맵 보기'는 있다", async (_label, reply) => {
    historyReply = reviewReply = accountStateReply = reply;
    await renderHeader();
    expect(controlNames(learningMenu())).toEqual(["복습", ROADMAP]);
  });

  it("서버가 그린 HTML 에도 두 줄이 있다 — 학습 메뉴에는 '복습'과 '로드맵 보기'만, 조회는 없다", async () => {
    // @types/react-dom 이 없다 — 쓰는 함수 하나의 꼴만 적는다
    const serverModule = "react-dom/server";
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const page = document.createElement("div");
    page.innerHTML = renderToString(<Header />);
    const menu = within(page).getByRole("navigation", { name: "학습 메뉴" });
    expect(controlNames(menu)).toEqual(["복습", ROADMAP]);
    expect(calls).toHaveLength(0);
  });

  it("답이 와도 학습 메뉴는 그 자리의 같은 nav 이고 내용만 붙는다", async () => {
    let answerHistory: (response: Response) => void = () => {};
    historyReply = () => new Promise<Response>((resolve) => { answerHistory = resolve; });
    accountStateReply = MEMBER;
    await renderHeader();
    const menu = learningMenu();
    expect(within(menu).queryByRole("button", { name: PROGRESS })).toBeNull();
    answerHistory(envelope(HISTORY));
    await settle();
    expect(learningMenu()).toBe(menu);
    expect(controlNames(menu)).toEqual([PROGRESS, "복습 3", ROADMAP, USER]);
  });
});

describe("둘째 줄의 그림 — 글자와 같은 말이라 읽지 않는다", () => {
  const meterOf = () => within(learningMenu()).getByRole("button", { name: PROGRESS }).querySelector('[aria-hidden="true"]')!;
  const withPath = (completed: number, total: number): SiteReply =>
    () => envelope({ ...HISTORY, current_path: { ...HISTORY.current_path, topics_total: total, topics_completed: completed } });

  it("칸 막대는 주제마다 칸 하나 — 끝낸 수만큼만 채운다('지금'의 자리는 이 답으로 알 수 없다)", async () => {
    await renderHeader();
    const states = [...meterOf().children].map((cell) => (cell as HTMLElement).dataset.state);
    expect(states).toEqual([...Array(9).fill("done"), ...Array(29).fill("left")]);
  });

  it("끝낸 경로는 모두 찬다", async () => {
    historyReply = withPath(5, 5);
    await renderHeader();
    expect([...meterOf().children].map((cell) => (cell as HTMLElement).dataset.state)).toEqual(Array(5).fill("done"));
  });

  it("주제가 많은 경로(60 초과)는 칸 대신 채운 비율의 막대 하나", async () => {
    historyReply = withPath(25, 100);
    await renderHeader();
    expect(meterOf().children).toHaveLength(1);
    expect((meterOf().firstElementChild as HTMLElement).style.width).toBe("25%");
  });

  it("복습의 주황 칸은 오늘 할 것이 있을 때만", async () => {
    await renderHeader();
    expect(within(learningMenu()).getByRole("link", { name: "복습 3" })).toHaveAttribute("data-due");
    cleanup();
    forgetEverything();
    reviewReply = () => envelope(reviewTodayData([]));
    await renderHeader();
    expect(within(learningMenu()).getByRole("link", { name: "복습" })).not.toHaveAttribute("data-due");
  });
});

describe("검색을 두지 않는 머리띠(search=false)", () => {
  it("두 줄 그대로이고 검색 칸과 검색 단추만 없다", async () => {
    await renderHeader(<LayoutContext.Provider value={LAYOUT}><Header search={false} /></LayoutContext.Provider>);
    const menu = learningMenu();
    expect(controlNames(menu)).toEqual(SECOND_ROW);
    const outside = [...banner().querySelectorAll("a, button, input")].filter((element) => !menu.contains(element));
    expect(outside.map(nameOf)).toEqual(FIRST_ROW.filter((name) => name !== "노트 검색" && name !== "검색"));
    expect(within(banner()).queryByRole("textbox")).toBeNull();
  });
});

describe("조회의 수와 모달", () => {
  const callCounts = () => [HISTORY_PATHNAME, REVIEW_PATHNAME, ACCOUNT_PATHNAME].map((pathname) => callsTo(calls, pathname).length);

  it("기록 · 복습 · 계정을 한 번씩만 부른다 — 다시 그려도, 모달을 열고 닫아도", async () => {
    const user = userEvent.setup();
    const { rerender } = await renderHeader();
    expect(callCounts()).toEqual([1, 1, 1]);
    expect(calls).toHaveLength(3);
    rerender(<Header search={false} />);
    await settle();
    await user.click(screen.getByRole("button", { name: PROGRESS }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
    await settle();
    expect(callCounts()).toEqual([1, 1, 1]);
  });

  const OPENERS: [string, SiteReply, SiteReply, string, string][] = [
    ["진행 단추", LOADED, ANONYMOUS, PROGRESS, "기록"],
    ["세션 표시", LOADED, ANONYMOUS, USER, "나"],
    ["GitHub 이름", LOADED, MEMBER, USER, "나"],
    ["기록이 없는 사람의 GitHub 이름", NO_RECORDS, MEMBER, USER, "나"],
  ];
  const closeByButton = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
  };
  const closeByEscape = async (user: ReturnType<typeof userEvent.setup>) => { await user.keyboard("{Escape}"); };

  it.each(OPENERS)("%s — 모달이 제 탭으로 열리고, 닫기 단추로도 Escape 로도 닫으면 초점이 돌아온다", async (_label, history, account, openerName, tabName) => {
    historyReply = history;
    accountStateReply = account;
    const user = userEvent.setup();
    await renderHeader();
    for (const close of [closeByButton, closeByEscape]) {
      await user.click(within(banner()).getByRole("button", { name: openerName }));
      const dialog = screen.getByRole("dialog", { name: "공부 기록" });
      expect(within(dialog).getByRole("tab", { selected: true })).toHaveTextContent(tabName);
      expect(dialog.contains(document.activeElement)).toBe(true);
      await close(user);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(within(banner()).getByRole("button", { name: openerName })).toHaveFocus();
    }
  });
});

/** src 의 css · ts · tsx(시험과 시험의 표본은 빼고) — 주석을 지운 글 */
const SOURCES = (readdirSync(join(process.cwd(), "src"), { recursive: true }) as string[])
  .filter((path) => /\.(css|tsx?)$/.test(path) && !/\.(test|testing)\.tsx?$/.test(path))
  .map((path) => ({
    path,
    text: readFileSync(join(process.cwd(), "src", path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1"),
  }));

/** `pattern` 에 맞는 곳마다 "파일: 맞은 글" */
const placesOf = (pattern: RegExp, sources = SOURCES) =>
  sources.flatMap(({ path, text }) => [...text.matchAll(pattern)].map((match) => `${path}: ${match[0].trim()}`));

describe("머리띠 높이의 출처는 --header-h 하나", () => {
  const definitions = SOURCES.flatMap(({ text }) => [...text.matchAll(/--header-h\s*:\s*([^;}]+)/g)].map((match) => match[1].trim()));

  it("한 곳에서만 정하고 값은 px 하나다 — 화면이 parseFloat 로 읽으므로 calc 가 아니다", () => {
    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatch(/^\d+(\.\d+)?px$/);
    expect(placesOf(/["'`]--header-h["'`]\]?\s*[:,]|var\(\s*--header-h\s*,/g), "코드가 덮어쓰거나 var 의 예비값으로 따로 적은 곳").toEqual([]);
  });

  it("값은 머리띠의 css 가 정한 두 줄의 높이의 합이다", () => {
    const header = SOURCES.find(({ path }) => path === "shared/ui/Header.module.css")!.text;
    const rows = header.match(/grid-template:\s*(\d+)px (\d+)px \//);
    expect(rows, "두 줄의 높이를 px 로 적은 곳").not.toBeNull();
    expect(parseFloat(definitions[0])).toBe(Number(rows![1]) + Number(rows![2]));
  });

  it("두 줄이 된 머리띠의 높이라 한 줄이던 때의 53px 보다 크다", () => {
    expect(parseFloat(definitions[0])).toBeGreaterThan(53);
  });

  // 머리띠 자신의 css 는 첫 줄의 높이로 53px 를 쓸 수 있어 뺀다
  const outsideHeader = SOURCES.filter(({ path }) => !/^shared\/ui\/Header[^/]*\.css$/.test(path))
    .map(({ path, text }) => ({ path, text: text.replace(/--[\w-]+\s*:[^;}]+/g, "") }));

  it("한 줄이던 때의 높이(53)를 직접 적은 곳이 없다", () => {
    expect(placesOf(/^.*(?<![\w.#-])53(px)?(?![\w.%-]).*$/gm, outsideHeader)).toEqual([]);
  });

  it("지금 높이의 수를 붙는 자리나 높이의 뺄셈에 직접 적은 곳도 없다", () => {
    const height = String(parseFloat(definitions[0])).replace(".", "\\.");
    const written = new RegExp(`((?<![\\w-])(top|inset|scroll-margin-top|scrollMarginTop)["']?\\s*:\\s*["']?|-\\s+)${height}(px)?(?![\\w.%-])`, "g");
    expect(placesOf(written, outsideHeader)).toEqual([]);
  });
});

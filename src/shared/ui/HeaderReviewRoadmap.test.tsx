// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { callsTo, envelope, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import type { ReviewItem, ReviewTodayData } from "@/features/review/lib/reviewToday";
import { reviewItemAt, reviewTodayData, submittedReviewToday } from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "@/features/review/ui/ReviewTodayView";
import { LEARNING_HISTORY_CHANGED_EVENT } from "@/features/learning/lib/learningHistory";
import Header from "@/shared/ui/Header";

/*
 * 헤더의 진행 · 복습 · 로드맵 · 사용자 자리(2026-12-09).
 * 정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-09/header-progress-review/requirement-spec.md` 의 ① · ② · "기본으로 정한 것".
 * - "복습" 링크(→ /review) — 오늘 끝나지 않은(state ≠ DONE) 항목이 있으면 "복습 N" · 0 · 실패 · 꼴 어긋남 · 응답 전은 글자만 · 99 를 넘으면 "99+".
 * - 수의 출처는 front `GET /api/review/today`(브라우저 — 서버 렌더에서는 부르지 않는다) · 한 쪽에서 한 번(쥐어 둔다) · 복습을 내면 쥔 값을 버리고 다시 부른다.
 * - 응답의 질문 글 · 내 답 · 정답은 헤더의 DOM 에 없다(표본의 표지 글자로 본다).
 * 12-27(header-three-layer)이 자리와 글자를 바꾼다: 헤더는 두 줄이고 진행 · 복습 · "로드맵 보기" · 사용자 표시는 둘째 줄(nav "학습 메뉴")에 있다.
 * - "학습 경로" 글자 → "로드맵 보기"(→ /learn) · `/learn` 의 제목도 "로드맵"(그 테스트는 learnPage.test.tsx 등).
 * - 기록이 없는 방문자에게 "공부 시작하기"(→ /learn) · 기록이 있으면 지금의 진행 단추 그대로.
 * - 사용자 표시("세션 …")는 진행 단추 옆이 아니라 헤더 둘째 줄의 오른쪽 끝.
 * - 폰 폭(<720)의 검색 칸 placeholder 는 빈 글자 · 접근 이름 "노트 검색"은 그대로(넓은 폭은 "노트 검색").
 * 고침 1(명세 끝 — 앞 절과 다른 곳은 고침 1 이 이긴다): "공부 시작하기"는 none 이 확인된 방문자에게만(실패 · 꼴 틀림 · 응답 전은 아무것도) ·
 * 복습을 낸 뒤의 수는 응답(POST 성공 · 409 뒤 다시 받기)의 목록에서 세어 헤더가 바로 바꾼다(헤더가 GET 을 더 부르지 않는다) ·
 * 모달이 열린 채 진행 조회가 실패로 바뀌면 모달은 닫힌 것으로(뒤에 성공해도 저절로 다시 열리지 않는다).
 * 쥔 복습 수를 버리는 함수: `@/features/review/lib/reviewTodayCount` 의 `forgetReviewTodayCount()`(진행 조회의 `forgetLearningHistory` 와 같은 꼴) —
 * 구현 전에도 이 파일의 다른 테스트가 서게 동적 import 로 부른다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_PATHNAME = "/api/learning/history";
const REVIEW_TODAY_PATHNAME = "/api/review/today";
const PROGRESS_BUTTON_NAME = "공부 기록 열기";
const USER_BUTTON_NAME = "사용자 정보 열기";
const REVIEW_COUNT_MODULE = "@/features/review/lib/reviewTodayCount";

function historyData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    progress: "loaded", today: "2026-12-09", visitor_label: "a1b2c3",
    current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
    days: [{
      date: "2026-12-09", answered: 2, correct: 1,
      topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 2, correct: 1 }], completed: [],
    }],
    ...overrides,
  };
}
const NO_RECORDS = () => envelope(historyData({ progress: "none", visitor_label: null, current_path: null, days: [] }));

/** 끝나지 않은 항목 `pending` 개 + 끝낸(DONE) 항목 `done` 개 — remaining · done_today 는 일부러 다른 수(수의 출처는 항목이다) */
function reviewWith(pending: number, done = 0): ReviewTodayData {
  const pendingItems: ReviewItem[] = Array.from({ length: pending }, (_unused, index) => ({
    ...reviewItemAt("self", "ANSWER"), question: `Q${index + 1}`, question_hash: index.toString(16).padStart(64, "0"),
  }));
  const doneItems: ReviewItem[] = Array.from({ length: done }, (_unused, index) => ({
    ...reviewItemAt("self", "DONE"), question: `Q${pending + index + 1}`, question_hash: (pending + index).toString(16).padStart(64, "f"),
  }));
  return reviewTodayData([...pendingItems, ...doneItems], { remaining: 7, done_today: 11 });
}

/** backend 의 표본(review-today-contract.json) — 끝나지 않은 항목 넷(GRADE · CONFIRM · ANSWER · give_up_only 의 CONFIRM) · DONE 셋 */
const CONTRACT = JSON.parse(readFileSync(join(process.cwd(), "src/features/review/lib/review-today-contract.json"), "utf8")) as
  { today: { success: boolean; data: { items: Record<string, unknown>[] } } };

let historyReply: SiteReply;
let reviewReply: SiteReply;
let calls: SiteCall[];

/** 쥔 복습 수를 버리는 함수 — 구현이 없으면 null */
async function importForget(): Promise<(() => void) | null> {
  try {
    const module = (await import(/* @vite-ignore */ REVIEW_COUNT_MODULE)) as { forgetReviewTodayCount?: () => void };
    return typeof module.forgetReviewTodayCount === "function" ? module.forgetReviewTodayCount : null;
  } catch {
    return null;
  }
}

/** 폭 `width` 의 화면 — matchMedia 의 (max-width) · (min-width) 를 그 폭으로 판정하고 innerWidth 도 맞춘다 */
function stubViewport(width: number) {
  const matches = (query: string) => {
    const maxima = [...query.matchAll(/max-width:\s*(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));
    const minima = [...query.matchAll(/min-width:\s*(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));
    return maxima.every((maximum) => width <= maximum) && minima.every((minimum) => width >= minimum);
  };
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: matches(query), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T12:00:00+09:00"));
  historyReply = () => envelope(historyData());
  reviewReply = () => envelope(reviewWith(3));
  ({ calls } = stubSiteFetch({
    [HISTORY_PATHNAME]: (url) => historyReply(url),
    [REVIEW_TODAY_PATHNAME]: (url) => reviewReply(url),
  }));
  stubViewport(1280);
  window.localStorage.clear();
  window.sessionStorage.clear();
  (await importForget())?.();
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  (await importForget())?.();
  document.body.style.overflow = "";
});

async function settle(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

const shownText = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
const banner = () => screen.getByRole("banner");

/** 헤더 안의 /review 링크 — 하나여야 한다 */
function reviewLink(): HTMLElement {
  const links = within(banner()).queryAllByRole("link").filter((link) => link.getAttribute("href") === "/review");
  expect(links, "헤더에 /review 로 가는 링크가 하나 있어야 한다").toHaveLength(1);
  return links[0];
}

/** 헤더를 그리고 복습 조회 · 진행 조회의 답이 그려질 틈까지 */
async function renderHeader(node: ReactNode = <Header />) {
  const result = render(node);
  await settle();
  return result;
}

describe("헤더의 '복습' 링크 — 수", () => {
  it("끝나지 않은 항목이 3이면 '복습 3'(→ /review) — remaining · done_today 가 아니라 항목의 state 로 센다", async () => {
    reviewReply = () => envelope(reviewWith(3, 2));
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    expect(reviewLink()).toHaveAttribute("href", "/review");
  });

  it("상태가 섞인 목록(ANSWER · CONFIRM · GRADE · DONE 둘) — DONE 이 아닌 셋을 센다", async () => {
    reviewReply = () => envelope(reviewTodayData([
      reviewItemAt("elements", "CONFIRM"), reviewItemAt("self", "GRADE"), reviewItemAt("plain", "ANSWER"),
      { ...reviewItemAt("self", "DONE"), question: "Q8" }, { ...reviewItemAt("elements", "DONE"), question: "Q9" },
    ], { remaining: 0, done_today: 2 }));
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
  });

  it("backend 의 표본(review-today-contract.json)이면 '복습 4'(give_up_only 의 대기 항목도 끝나지 않은 것)", async () => {
    reviewReply = () => envelope(CONTRACT.today.data);
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?4$/));
  });

  it("끝나지 않은 항목이 0(모두 DONE)이면 수 없이 '복습'", async () => {
    reviewReply = () => envelope(reviewWith(0, 3));
    await renderHeader();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toBe("복습");
  });

  it("기록 없는 방문자(progress none · items 빈 목록)면 '복습'", async () => {
    reviewReply = () => envelope(reviewTodayData([], { progress: "none" }));
    await renderHeader();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toBe("복습");
  });

  it("99 는 '복습 99' · 100 이면 '복습 99+'", async () => {
    reviewReply = () => envelope(reviewWith(99));
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?99$/));
    cleanup();
    (await importForget())?.();
    window.localStorage.clear();
    window.sessionStorage.clear();

    reviewReply = () => envelope(reviewWith(100));
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?99\+$/));
  });

  it("응답 전에도 '복습'(수 없음) — 머리띠의 나머지도 서 있다", async () => {
    reviewReply = () => new Promise<Response>(() => {});
    await renderHeader();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toBe("복습");
    expect(screen.getByRole("link", { name: "최근 바뀐 글" })).toHaveAttribute("href", "/recent");
  });

  const FAILURES: [string, SiteReply][] = [
    ["503 backend_unreachable", () => rejection(503, "backend_unreachable")],
    ["404 not_found", () => rejection(404, "not_found")],
    ["fetch 가 던짐(네트워크 끊김)", () => { throw new TypeError("Failed to fetch"); }],
    ["JSON 이 아닌 본문", () => new Response("<html>bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["success 가 false 인 200", () => new Response(JSON.stringify({ success: false, data: reviewWith(3) }), { status: 200 })],
    ["꼴 어긋남(data 가 null)", () => envelope(null)],
    ["꼴 어긋남(items 가 배열이 아님)", () => envelope({ ...reviewWith(3), items: "broken" })],
    ["꼴 어긋남(done_today 가 음수)", () => envelope({ ...reviewWith(3), done_today: -1 })],
    ["진행 기록을 읽지 못함(progress unavailable · 빈 목록)", () => envelope(reviewTodayData([], { progress: "unavailable" }))],
  ];

  it.each(FAILURES)("%s → '복습'(수 없음) · 던지지 않음 · 머리띠의 나머지는 그대로 · 콘솔 오류 없음", async (_label, reply) => {
    reviewReply = reply;
    const consoleError = vi.spyOn(console, "error");
    await renderHeader();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toBe("복습");
    expect(screen.getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
    expect(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("헤더의 복습 조회 — 브라우저에서 한 번 · 낸 뒤 다시", () => {
  it("서버 렌더(HTML)에는 '복습' 링크(/review)와 '로드맵 보기'(/learn)가 있고 복습을 부르지 않는다 · '학습 경로' 글자는 없다", async () => {
    const serverModule = "react-dom/server";
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const html = renderToString(<Header />);
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(0);
    expect(html).toContain('href="/review"');
    expect(html).toContain("복습");
    expect(html).toContain("로드맵 보기");
    expect(html).not.toContain("학습 경로");
  });

  it("헤더가 다시 그려져도(rerender) 복습 조회는 한 번", async () => {
    const { rerender } = await renderHeader();
    rerender(<Header />);
    rerender(<Header search={false} />);
    await settle();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toMatch(/^복습\s?3$/);
  });

  it("헤더가 다시 마운트되어도(쪽 이동) 쥔 값을 써 다시 부르지 않는다 — 진행 조회처럼", async () => {
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    cleanup();
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
  });

  it("forgetReviewTodayCount()(쥔 값을 버림)가 불린 뒤 다시 마운트하면 다시 불러 줄어든 수를 그린다", async () => {
    const forget = await importForget();
    expect(forget, `${REVIEW_COUNT_MODULE} 에 forgetReviewTodayCount 가 있어야 한다`).not.toBeNull();
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    cleanup();

    reviewReply = () => envelope(reviewWith(2, 1));
    act(() => { forget!(); });
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?2$/));
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(2);
  });

  it("/review 쪽에서 복습을 내면(POST 성공) 같은 쪽의 헤더 수가 응답의 수로 줄고 GET /api/review/today 는 더 부르지 않는다", async () => {
    const startList = reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")]);
    const afterGiveUp = reviewTodayData([
      reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER"), reviewItemAt("elements", "DONE", { grade: "WRONG" }),
    ]);
    // GET 은 늘 처음 목록(3) — 헤더가 다시 불렀다면 3 으로 돌아간다
    reviewReply = () => envelope(startList);
    ({ calls } = stubSiteFetch({
      [HISTORY_PATHNAME]: (url) => historyReply(url),
      [REVIEW_TODAY_PATHNAME]: (url) => reviewReply(url),
      "/api/review/give-ups": () => envelope(submittedReviewToday(afterGiveUp)),
    }));
    const user = userEvent.setup();
    await renderHeader(<><Header search={false} /><ReviewTodayView initialData={startList} /></>);
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await user.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await waitFor(() => expect(callsTo(calls, "/api/review/give-ups")).toHaveLength(1));
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?2$/), { timeout: 5_000 });
    await settle();
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
    expect(shownText(reviewLink())).toMatch(/^복습\s?2$/);

    // 쥔 값도 그 수 — 다시 마운트해도 부르지 않고 2
    cleanup();
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?2$/));
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);
  });

  it("409(목록이 어긋남) 뒤 복습 화면의 다시 받기가 성공하면 헤더 수가 그 응답의 수로 바뀐다 — 헤더 자신은 GET 을 더 부르지 않는다", async () => {
    let conflicted = false;
    const startList = reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")]);
    const reloaded = reviewTodayData([
      reviewItemAt("plain", "ANSWER"), reviewItemAt("elements", "DONE", { grade: "WRONG" }), reviewItemAt("self", "DONE", { grade: "CORRECT" }),
    ]);
    reviewReply = () => envelope(conflicted ? reloaded : startList);
    ({ calls } = stubSiteFetch({
      [HISTORY_PATHNAME]: (url) => historyReply(url),
      [REVIEW_TODAY_PATHNAME]: (url) => reviewReply(url),
      "/api/review/answers": () => { conflicted = true; return rejection(409, "not_in_today"); },
    }));
    const user = userEvent.setup();
    await renderHeader(<><Header search={false} /><ReviewTodayView initialData={startList} /></>);
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?3$/));
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(1);

    await user.click(screen.getByRole("textbox", { name: "내 답" }));
    await user.paste("예외가 나고 커널이 처리한다");
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    await waitFor(() => expect(callsTo(calls, "/api/review/answers")).toHaveLength(1));
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?1$/), { timeout: 5_000 });
    await settle();
    // 헤더의 처음 조회 하나 + 복습 화면의 다시 받기 하나 — 헤더가 더 부르지 않는다
    expect(callsTo(calls, REVIEW_TODAY_PATHNAME)).toHaveLength(2);
  });
});

describe("헤더의 DOM 에 복습의 질문 글 · 내 답 · 정답이 없다(수만)", () => {
  it("표본의 표지 글자(질문 · my_answer · answer_text · 요소 · 바꾼 질문의 답)가 헤더를 그린 문서의 글자 · HTML 에 없다", async () => {
    reviewReply = () => envelope(CONTRACT.today.data);
    await renderHeader();
    await waitFor(() => expect(shownText(reviewLink())).toMatch(/^복습\s?4$/));
    const marks = [...new Set(JSON.stringify(CONTRACT.today.data.items).match(/[A-Z0-9]+(?:-[A-Z0-9]+)*-MARK/g) ?? [])];
    expect(marks).toEqual(expect.arrayContaining(["PLAIN-Q1-MARK", "LEARNER-ANSWER-MARK", "PLAIN-ANSWER-1-MARK", "ELEMENT-Q2-1-MARK"]));
    const text = document.body.textContent ?? "";
    const html = document.documentElement.outerHTML;
    for (const mark of marks) {
      expect(text, mark).not.toContain(mark);
      expect(html, mark).not.toContain(mark);
    }
  });
});

describe("'로드맵 보기' 링크 — '학습 경로' 글자는 없다", () => {
  it("헤더에 '로드맵 보기' 링크(→ /learn)가 있고 헤더의 글자 · 접근 이름 · 짧은 글자 어디에도 '학습 경로'가 없다", async () => {
    await renderHeader();
    expect(within(banner()).getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
    expect(within(banner()).queryByRole("link", { name: "학습 경로" })).toBeNull();
    expect(banner().outerHTML).not.toContain("학습 경로");
  });

  it("헤더의 차례 — 첫 줄(최근 바뀐 글 · 스터디 레퍼런스 · 테마) 다음에 둘째 줄(진행 단추 · 복습 · 로드맵 보기 · 사용자 표시)", async () => {
    await renderHeader();
    const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    const order = [
      screen.getByRole("link", { name: "최근 바뀐 글" }), screen.getByRole("link", { name: "스터디 레퍼런스" }), screen.getByRole("button", { name: /^테마 / }),
      progressButton, reviewLink(), screen.getByRole("link", { name: "로드맵 보기" }), screen.getByRole("button", { name: USER_BUTTON_NAME }),
    ];
    for (let index = 1; index < order.length; index++) {
      expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING, `차례 ${index}`).toBeTruthy();
    }
  });
});

describe("진행 단추 — 기록 없음(none)이 확인된 방문자에게만 '공부 시작하기'(고침 1 의 1)", () => {
  it("progress none → '공부 시작하기'(→ /learn) · 진행 단추(막대 · 진행 수) · 사용자 표시는 없다", async () => {
    historyReply = NO_RECORDS;
    await renderHeader();
    const startLink = await within(banner()).findByRole("link", { name: "공부 시작하기" });
    expect(startLink).toHaveAttribute("href", "/learn");
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("img", { name: "최근 30일의 공부량" })).toBeNull();
    expect(banner().textContent ?? "").not.toMatch(/\d+\/\d+/);
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.queryByText(/세션 /)).toBeNull();
  });

  const NOT_KNOWN: [string, SiteReply][] = [
    ["progress unavailable(서버가 계산하지 못함 — 기록 없음이 확인된 것이 아니다)", () => envelope(historyData({ progress: "unavailable", days: [] }))],
    ["503 backend_unreachable", () => rejection(503, "backend_unreachable")],
    ["꼴이 틀린 답(days 가 배열이 아님)", () => envelope({ ...historyData(), days: "broken" })],
    ["응답 전(끝나지 않는 조회)", () => new Promise<Response>(() => {})],
  ];

  it.each(NOT_KNOWN)("%s → 진행 단추도 '공부 시작하기'도 없고 '로드맵 보기'(→ /learn)는 남는다", async (_label, reply) => {
    historyReply = reply;
    await renderHeader();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "공부 시작하기" })).toBeNull();
    expect(screen.queryByText("공부 시작하기")).toBeNull();
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("img", { name: "최근 30일의 공부량" })).toBeNull();
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(within(banner()).getByRole("link", { name: "로드맵 보기" })).toHaveAttribute("href", "/learn");
  });

  it("기록이 있으면 지금의 진행 단추(막대 · 'os 9/38' · 누르면 기록 모달) — '공부 시작하기'는 없다", async () => {
    const user = userEvent.setup();
    await renderHeader();
    const progressButton = await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME });
    expect(within(progressButton).getByRole("img", { name: "최근 30일의 공부량" })).toBeInTheDocument();
    expect(progressButton.textContent).toMatch(/os\s?9\/38/);
    expect(screen.queryByRole("link", { name: "공부 시작하기" })).toBeNull();
    expect(screen.queryByText("공부 시작하기")).toBeNull();
    await user.click(progressButton);
    expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();
  });
});

describe("모달이 열린 채 진행 조회가 실패로 바뀌면(고침 1 의 3)", () => {
  it("모달이 사라지고 · 이어 조회가 성공으로 바뀌어도 저절로 다시 열리지 않는다(진행 단추는 다시 선다)", async () => {
    const user = userEvent.setup();
    await renderHeader();
    await user.click(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME }));
    expect(screen.getByRole("dialog", { name: "공부 기록" })).toBeInTheDocument();

    historyReply = () => rejection(503, "backend_unreachable");
    act(() => { window.dispatchEvent(new Event(LEARNING_HISTORY_CHANGED_EVENT)); });
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeNull();

    historyReply = () => envelope(historyData());
    act(() => { window.dispatchEvent(new Event(LEARNING_HISTORY_CHANGED_EVENT)); });
    await settle();
    expect(callsTo(calls, HISTORY_PATHNAME)).toHaveLength(3);
    expect(await screen.findByRole("button", { name: PROGRESS_BUTTON_NAME })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("사용자 표시의 자리 — 둘째 줄의 오른쪽 끝", () => {
  it("'세션 a1b2c3'은 진행 단추 · 복습 · 로드맵 보기와 같은 줄(nav '학습 메뉴')의 마지막 단추 · 테마 단추는 그 줄에 없다", async () => {
    await renderHeader();
    const learningMenu = within(banner()).getByRole("navigation", { name: "학습 메뉴" });
    const progressButton = await within(learningMenu).findByRole("button", { name: PROGRESS_BUTTON_NAME });
    const userButton = within(learningMenu).getByRole("button", { name: USER_BUTTON_NAME });
    expect(userButton).toHaveTextContent("세션 a1b2c3");
    expect(learningMenu).toContainElement(reviewLink());
    expect(within(learningMenu).getAllByRole("button")).toEqual([progressButton, userButton]);
    for (const before of [progressButton, reviewLink(), within(learningMenu).getByRole("link", { name: "로드맵 보기" })]) {
      expect(before.compareDocumentPosition(userButton) & Node.DOCUMENT_POSITION_FOLLOWING, shownText(before)).toBeTruthy();
      expect(before.parentElement, shownText(before)).toBe(learningMenu);
    }
    // 오른쪽 끝으로 미는 묶음 안 — 왼쪽의 것들과 갈린다
    expect(userButton.parentElement).toBe(learningMenu.lastElementChild);
  });

  it("사용자 표시를 누르면 지금처럼 공부 기록의 모달이 '나' 탭으로 열린다", async () => {
    const user = userEvent.setup();
    await renderHeader();
    await user.click(await screen.findByRole("button", { name: USER_BUTTON_NAME }));
    const dialog = screen.getByRole("dialog", { name: "공부 기록" });
    expect(within(dialog).getByRole("tab", { name: "나" })).toHaveAttribute("aria-selected", "true");
  });

  it("기록이 없으면 사용자 표시는 없다", async () => {
    historyReply = NO_RECORDS;
    await renderHeader();
    await within(banner()).findByRole("link", { name: "공부 시작하기" });
    expect(screen.queryByRole("button", { name: USER_BUTTON_NAME })).toBeNull();
    expect(screen.queryByText(/세션 /)).toBeNull();
  });
});

describe("검색 칸 — 폰 폭은 placeholder 를 비운다 · 접근 이름은 '노트 검색' 그대로(고침 1 의 4)", () => {
  it("폭 390 이면 검색 칸의 placeholder 가 빈 글자(또는 없음) · 접근 이름은 '노트 검색'", async () => {
    stubViewport(390);
    await renderHeader();
    const searchBox = within(banner()).getByRole("textbox", { name: "노트 검색" });
    await waitFor(() => expect(searchBox.getAttribute("placeholder") ?? "").toBe(""));
    expect(within(banner()).getByRole("textbox", { name: "노트 검색" })).toBe(searchBox);
  });

  it("폭 1280 이면 placeholder '노트 검색' 그대로 · 접근 이름도 '노트 검색'", async () => {
    stubViewport(1280);
    await renderHeader();
    expect(within(banner()).getByRole("textbox", { name: "노트 검색" })).toHaveAttribute("placeholder", "노트 검색");
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { TWO_TOPIC_ITEMS, reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import TodayReview from "./TodayReview";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

// ---- 화면이 지키는 이름 · 글(정확히) ----
const REVIEW_REGION_NAME = "오늘 복습할 것";
const NOTHING_TO_REVIEW = "오늘 복습할 것이 없습니다";
const LOAD_FAILED = /불러오지 못했습니다/;

type Reply = Response | Error | (() => Response | Promise<Response>);

let unexpectedCalls: string[] = [];

/** 가짜 front 경로 — `/api/quiz/review` 에만 차례대로 답한다. 그 밖의 호출은 적어 두고 테스트를 실패시킨다 */
function reviewRoute(replies: Reply[]) {
  const { calls } = fakeFrontRoutes(async (call: BackendCall) => {
    const reply = call.url.pathname === "/api/quiz/review" ? replies.shift() : undefined;
    if (reply === undefined) {
      unexpectedCalls.push(`${call.method} ${call.url.pathname}${call.url.search}`);
      return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply() : reply;
  });
  return { calls };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

const settleNetwork = () => new Promise((resolve) => setTimeout(resolve, 20));
const pageText = () => document.body.textContent ?? "";
const reviewRegion = () => screen.findByRole("region", { name: REVIEW_REGION_NAME });
/** 주제 링크(`/wiki/…` 로 가는 것)만 — 같은 칸의 "복습 시작"(→ /review, S4)은 세지 않는다 */
const topicLinks = (region: HTMLElement) =>
  within(region).queryAllByRole("link").filter((link) => (link.getAttribute("href") ?? "").startsWith("/wiki/"));

beforeEach(() => { unexpectedCalls = []; });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 경로를 불렀다").toEqual([]);
});

describe("TodayReview — 부르는 길", () => {
  it("브라우저에서 front 의 GET /api/quiz/review 를 질의 없이 한 번 부른다(방문자는 쿠키로만 정해진다)", async () => {
    const { calls } = reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS })]);
    render(<TodayReview />);
    await reviewRegion();
    await settleNetwork();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.pathname).toBe("/api/quiz/review");
    expect(calls[0].url.search).toBe("");
  });
});

describe("TodayReview — 목록이 있을 때", () => {
  it("주제마다 한 줄 — '복습할 질문 N개'와 그 주제의 문서로 가는 링크가 있다", async () => {
    reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS })]);
    render(<TodayReview />);
    const region = await reviewRegion();

    const network = within(region).getByRole("link", { name: /tcp-handshake/ });
    expect(network).toHaveAttribute("href", "/wiki/cs/network/tcp-handshake");
    const os = within(region).getByRole("link", { name: /process-thread/ });
    expect(os).toHaveAttribute("href", "/wiki/cs/os/process-thread");
    expect(topicLinks(region)).toHaveLength(2);

    const networkRow = within(region).getAllByRole("listitem").find((row) => row.contains(network))!;
    const osRow = within(region).getAllByRole("listitem").find((row) => row.contains(os))!;
    expect(networkRow).toHaveTextContent(/복습할 질문\s*2\s*개/);
    expect(osRow).toHaveTextContent(/복습할 질문\s*1\s*개/);
  });

  it("언어 주제의 링크는 퀴즈가 있는 위키 화면(/wiki/<주제>)으로 간다 — 단계 학습(/study)이 아니다", async () => {
    reviewRoute([reviewResponse({ items: [reviewItem("languages/java/syntax/39-collections-map", 2)] })]);
    render(<TodayReview />);
    expect(within(await reviewRegion()).getByRole("link", { name: "languages/java/syntax/39-collections-map" }))
      .toHaveAttribute("href", "/wiki/languages/java/syntax/39-collections-map");
  });

  it("주제의 차례는 backend 가 준 목록에서 처음 나온 차례다(복습일이 이른 것이 먼저)", async () => {
    reviewRoute([reviewResponse({ items: [reviewItem("cs/os/process-thread", 3), ...TWO_TOPIC_ITEMS] })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    const hrefs = topicLinks(region).map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/wiki/cs/os/process-thread", "/wiki/cs/network/tcp-handshake"]);
    const osRow = within(region).getAllByRole("listitem")[0];
    expect(osRow).toHaveTextContent(/복습할 질문\s*2\s*개/);
  });

  it("복습 구역은 이름이 있는 영역이고(제목 '오늘 복습할 것') 링크는 키보드(Tab)로 닿는다", async () => {
    reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(within(region).getByRole("heading", { name: REVIEW_REGION_NAME })).toBeVisible();
    const user = userEvent.setup();
    await user.tab();
    expect(within(region).getAllByRole("link")[0]).toHaveFocus();
    await user.tab();
    expect(within(region).getAllByRole("link")[1]).toHaveFocus();
  });

  it("backend 가 목록을 잘랐으면(truncated) '최근 기록만으로' 계산했다고 알린다 — 조용히 줄이지 않는다", async () => {
    reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS, truncated: true })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(region).toHaveTextContent(/최근 기록만/);
  });

  it.each([
    ["missing_topics", { missing_topics: 1 }],
    ["unsplittable_topics", { unsplittable_topics: 2 }],
    ["missing_questions", { missing_questions: 3 }],
  ] as const)("내용이 바뀌어 계산에 넣지 못한 기록이 있으면(%s) '목록에 넣지 못한' 기록이 있다고 알린다", async (_label, counts) => {
    reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS, ...counts })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(region).toHaveTextContent(/목록에 넣지 못한/);
  });

  it("넣지 못한 기록이 없고 잘리지도 않았으면 그런 알림이 없다", async () => {
    reviewRoute([reviewResponse({ items: TWO_TOPIC_ITEMS })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(region).not.toHaveTextContent(/목록에 넣지 못한/);
    expect(region).not.toHaveTextContent(/최근 기록만/);
  });
});

describe("TodayReview — 목록이 없을 때", () => {
  it("기록은 있는데 오늘 복습할 것이 없으면(progress:loaded · 빈 목록) '오늘 복습할 것이 없습니다'", async () => {
    reviewRoute([reviewResponse({ progress: "loaded", items: [] })]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(region).toHaveTextContent(NOTHING_TO_REVIEW);
    expect(within(region).queryAllByRole("link")).toHaveLength(0);
  });

  it("기록이 없는 새 방문자(progress:none)에게는 복습 구역을 그리지 않는다", async () => {
    const { calls } = reviewRoute([reviewResponse({ progress: "none", items: [] })]);
    const { container } = render(<TodayReview />);
    await settleNetwork();
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole("region", { name: REVIEW_REGION_NAME })).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("불러오는 동안에는 '없습니다'도 '불러오지 못했습니다'도 말하지 않는다", async () => {
    const pending = deferred<Response>();
    reviewRoute([() => pending.promise]);
    render(<TodayReview />);
    await settleNetwork();
    expect(pageText()).not.toContain(NOTHING_TO_REVIEW);
    expect(pageText()).not.toMatch(LOAD_FAILED);
    pending.resolve(reviewResponse({ items: TWO_TOPIC_ITEMS }));
    await reviewRegion();
  });
});

describe("TodayReview — 불러오지 못했을 때", () => {
  it.each([
    ["기록 저장소 장애(progress:unavailable)", () => reviewResponse({ progress: "unavailable", items: [] })],
    ["내용 장애(503 content_unavailable)", () => backendResponse(503, { success: false, error: { code: "content_unavailable" } })],
    ["backend 에 닿지 못함(503 backend_unreachable)", () => backendResponse(503, { success: false, error: { code: "backend_unreachable" } })],
    ["봉투가 아님(엣지의 오류 화면)", () => new Response("<html>502 Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["네트워크 실패(fetch 거절)", () => new TypeError("Failed to fetch")],
  ])("%s — 복습 구역에 '불러오지 못했습니다'가 보이고 '없습니다'라고 하지 않는다", async (_label, reply) => {
    reviewRoute([reply()]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(region).toHaveTextContent(LOAD_FAILED);
    expect(region).not.toHaveTextContent(NOTHING_TO_REVIEW);
    expect(within(region).queryAllByRole("link")).toHaveLength(0);
    expect(pageText()).not.toContain("content_unavailable");
    expect(pageText()).not.toContain("backend_unreachable");
  });
});

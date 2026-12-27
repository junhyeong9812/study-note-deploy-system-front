// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import type { DocData, TreeData } from "@/shared/api/backend";
import {
  NETWORK_TOPICS, callsTo, envelope, learningPathReply, learningPathsData, networkPathData, rejection, stubSiteFetch, type SiteCall, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import { TWO_TOPIC_ITEMS, reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import { forgetReviewTodayCount, shareReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import { browserQuizApi } from "@/features/quiz/lib/browserQuizApi";
import { reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";
import { shareLearningHistory } from "@/features/learning/lib/learningHistory";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import button from "@/shared/ui/button.module.css";
import HomePage from "./page";

/*
 * 홈 — 맨 위에 오늘 할 일(복습 · 이어서 공부)과 최근 30일의 공부량, 그 아래 지금 경로의 지도, 그다음 README.
 * 받지 못한 것은 그 부분만 빠지고 README 는 늘 보인다. 기록이 없는 방문자는 첫 주제와 공부가 쌓이는 차례를 본다.
 * 폭마다 감추는 것과 색은 jsdom 이 계산하지 못한다 — 브라우저에서 본다.
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh }),
  usePathname: () => "/",
}));
// 미리 받기를 껐는지 DOM 에서 본다
vi.mock("next/link", () => ({
  default: ({ prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => <a {...rest} data-prefetch={String(prefetch)} />,
}));

const README_TEXT = "첫 화면의 README 글";
const TREE: TreeData = { commit_sha: "c".repeat(40), tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] } };
const README: DocData = { path: "README.md", topic: "", subject: "", doc_kind: "readme", form: "post", markdown: README_TEXT };
const HISTORY = {
  progress: "loaded", today: "2026-12-27", visitor_label: "a1b2c3",
  current_path: { id: "cs/network", name: "network", topics_total: 5, topics_completed: 2 },
  days: [
    { date: "2026-12-27", answered: 3, correct: 2, read: 0, topics: [], completed: [] },
    { date: "2026-12-20", answered: 14, correct: 9, read: 2, topics: [], completed: [] },
    { date: "2026-11-01", answered: 50, correct: 9, read: 0, topics: [], completed: [] },   // 30일 밖
  ],
};
/** 오늘 몫 — 끝나지 않은 복습 `count` 개 */
const todayShare = (count: number): SiteReply => () => envelope(reviewTodayData(
  Array.from({ length: count }, (_unused, index) => ({ ...reviewItemAt("elements", "ANSWER"), question: `Q${index + 1}` }))));
const FAILED: SiteReply = () => rejection(503, "content_unavailable");

let replies: Record<string, SiteReply>;
let calls: SiteCall[];

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForHome01" });
  replies = {
    "/api/tree": () => envelope(TREE),
    "/api/doc": () => envelope(README),
    "/api/quiz/review": () => reviewResponse({ items: TWO_TOPIC_ITEMS }),
    "/api/review/today": todayShare(TWO_TOPIC_ITEMS.length),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/learning/path": learningPathReply(),
    "/api/learning/history": () => envelope(HISTORY),
  };
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  shareLearningHistory(null);
  forgetReviewTodayCount();
  shareReviewTodayCount(undefined);
  refresh.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function openHome(overrides: Record<string, SiteReply> = {}) {
  ({ calls } = stubSiteFetch({ ...replies, ...overrides }));
  render(await HomePage());
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));   // 브라우저의 호출이 끝날 틈
}

const headline = () => screen.getByRole("heading", { level: 1, name: /주제|복습|끝냈|오늘 할 일/ }).textContent;
/** 주된 단추(주황)의 접근 이름 — 한 구역에 하나만 */
const primaryNames = () => [...document.querySelectorAll(`.${button.primary}`)].map((link) => link.getAttribute("aria-label") ?? link.textContent);
/** 이 id 의 경로만 남은 답 — 이어서 공부할 것(resume)은 없다 */
function pathsWithNext(unfinished: string[]) {
  const data = learningPathsData({ resume: null });
  for (const group of data.groups) for (const path of group.paths) if (!unfinished.includes(path.id)) path.next_topic = null;
  return data;
}
const map = () => screen.getByRole("region", { name: /경로 \d+\/\d+$/ });
const noRecords = learningPathsData({ progress: "none", resume: null });
/** 기록이 없는 방문자 — 경로도 기록 없이 온다. 첫 주제는 fixture 의 Part 1 첫 경로(architecture)의 다음 주제 */
const FIRST_VISIT: Record<string, SiteReply> = {
  "/api/learning/paths": () => envelope(noRecords),
  "/api/learning/path": learningPathReply(networkPathData({
    id: "cs/architecture", name: "architecture", progress: "none", next_topic: { topic: "cs/architecture/04-cache", name: "04-cache" },
    topics: [{ ...NETWORK_TOPICS[3], topic: "cs/architecture/04-cache", name: "04-cache" }, { ...NETWORK_TOPICS[3], topic: "cs/architecture/05-bus", name: "05-bus" }],
  })),
  "/api/learning/history": () => envelope({ ...HISTORY, progress: "none", visitor_label: null, current_path: null, days: [] }),
  "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
  "/api/review/today": todayShare(0),
};

describe("홈 — 오늘 할 일", () => {
  it("복습이 있으면 복습이 먼저다 — 문장 · 복습 시작 → 이어서 공부 → 지도 → README 의 차례", async () => {
    await openHome();
    expect(headline()).toBe(`복습 ${TWO_TOPIC_ITEMS.length}개를 먼저 풀고, network 3번째 주제로`);
    const inOrder = [
      screen.getByRole("link", { name: `복습 시작 — 오늘 ${TWO_TOPIC_ITEMS.length}개` }),
      screen.getByRole("link", { name: "이어서 공부: 03-tcp" }),
      map(), screen.getByText(README_TEXT),
    ];
    for (let index = 1; index < inOrder.length; index++) {
      expect(inOrder[index - 1].compareDocumentPosition(inOrder[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("복습할 것이 없으면 문장은 이어서 공부할 주제만 말한다", async () => {
    await openHome({ "/api/quiz/review": () => reviewResponse({ items: [] }), "/api/review/today": todayShare(0) });
    expect(headline()).toBe("network 3번째 주제로");
    expect(screen.getByText("오늘 복습할 것이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^복습 시작/ })).toBeNull();
  });

  it("복습할 주제가 셋을 넘으면 나머지는 접는다 — 모두 링크로 남고 수는 전체다", async () => {
    const items = ["01", "02", "03", "04", "05"].map((name) => reviewItem(`cs/network/${name}`, 1));
    await openHome({ "/api/quiz/review": () => reviewResponse({ items }), "/api/review/today": todayShare(5) });
    const region = screen.getByRole("region", { name: "오늘 복습할 것" });
    const folded = region.querySelector("details");
    expect(folded).not.toBeNull();
    expect(folded).not.toHaveAttribute("open");
    expect(within(region).getByText("주제 2개 더 보기")).toBeInTheDocument();
    expect([...folded!.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(["/wiki/cs/network/04", "/wiki/cs/network/05"]);
    expect(within(region).getByRole("link", { name: "복습 시작 — 오늘 5개" })).toBeInTheDocument();
  });

  it("남은 주제가 없으면 이어서 공부와 지도 대신 학습 경로로 가는 길을 둔다", async () => {
    const finished = learningPathsData({ resume: null });
    for (const group of finished.groups) for (const path of group.paths) path.next_topic = null;
    await openHome({ "/api/learning/paths": () => envelope(finished), "/api/quiz/review": () => reviewResponse({ items: [] }), "/api/review/today": todayShare(0) });
    expect(headline()).toBe("학습 경로를 모두 끝냈습니다");
    expect(screen.getByRole("link", { name: "학습 경로 전체 보기" })).toHaveAttribute("href", "/learn");
    expect(screen.queryByRole("link", { name: /^이어서 공부/ })).toBeNull();
    expect(callsTo(calls, "/api/learning/path")).toHaveLength(0);
  });

  it("모두 끝낸 사람도 복습이 있으면 복습을 말한다", async () => {
    await openHome({ "/api/learning/paths": () => envelope(pathsWithNext([])) });
    expect(headline()).toBe("복습 3개를 풀 차례입니다");
    expect(primaryNames()).toEqual(["복습 시작 — 오늘 3개"]);
  });

  it("골라 읽는 경로(병행 묶음)가 남았으면 모두 끝냈다고 하지 않는다 — 남은 이름을 말하고 학습 경로로 보낸다", async () => {
    await openHome({ "/api/learning/paths": () => envelope(pathsWithNext(["cs/math"])), "/api/quiz/review": () => reviewResponse({ items: [] }), "/api/review/today": todayShare(0) });
    expect(headline()).toBe("차례대로 가는 경로를 끝냈습니다");
    expect(screen.queryByText(/모두 끝냈습니다/)).toBeNull();
    expect(screen.getByText("남은 경로: math")).toBeInTheDocument();
    expect(primaryNames()).toEqual(["학습 경로 전체 보기"]);
  });

  it("남은 경로의 이름이 갈래끼리 같으면 갈래를 붙여 가른다 · 넷을 넘으면 나머지는 수로", async () => {
    const data = pathsWithNext(["cs/math"]);
    const [math] = data.groups[0].paths;
    const groups = [...data.groups, ...["history", "languages"].map((section) => ({
      id: section, title: section, parallel: true, section, paths: ["java", "python"].map((name) => ({ ...math, id: `${section}/${name}`, name })),
    }))];
    await openHome({ "/api/learning/paths": () => envelope({ ...data, groups }) });
    expect(screen.getByText("남은 경로: math · 변천사 java · 변천사 python · 언어 java 그 밖에 1개")).toBeInTheDocument();
  });

  it("밀린 복습이 하루 상한을 넘으면 문장과 단추가 머리띠와 같은 오늘 몫을 말한다", async () => {
    const items = Array.from({ length: 50 }, (_unused, index) => reviewItem("cs/network/01-osi", index + 1));
    await openHome({ "/api/quiz/review": () => reviewResponse({ items }), "/api/review/today": todayShare(20) });
    expect(headline()).toBe("복습 20개를 먼저 풀고, network 3번째 주제로");
    expect(primaryNames()).toEqual(["복습 시작 — 오늘 20개"]);
    expect(screen.getByRole("link", { name: "복습 20" })).toBeInTheDocument();
    expect(callsTo(calls, "/api/review/today")).toHaveLength(1);
  });

  it.each([
    ["오늘 몫을 마침", todayShare(0)],
    ["오늘 몫을 받지 못함", FAILED],
  ] as [string, SiteReply][])("밀린 복습이 있어도 %s 이면 이어서 공부가 주된 단추다", async (_label, today) => {
    await openHome({ "/api/review/today": today });
    expect(headline()).toBe("network 3번째 주제로");
    expect(primaryNames()).toEqual(["이어서 공부: 03-tcp"]);
  });

  it("처음 온 사람에게 복습이 있어도 주된 단추는 하나다", async () => {
    await openHome({ ...FIRST_VISIT, "/api/quiz/review": () => reviewResponse({ items: TWO_TOPIC_ITEMS }), "/api/review/today": todayShare(3) });
    expect(primaryNames()).toEqual(["복습 시작 — 오늘 3개"]);
  });

  it("복습 목록의 링크도 미리 받지 않는다 — 접은 것까지", async () => {
    const items = ["01", "02", "03", "04", "05"].map((name) => reviewItem(`cs/network/${name}`, 1));
    await openHome({ "/api/quiz/review": () => reviewResponse({ items }) });
    const links = [...screen.getByRole("region", { name: "오늘 복습할 것" }).querySelectorAll<HTMLElement>("li a")];
    expect(links.map((link) => link.dataset.prefetch)).toEqual(Array(5).fill("false"));
  });

  it("푸터에서 기록을 지우면 서버가 그린 진행을 다시 받는다", async () => {
    await openHome();
    expect(refresh).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("홈 — 지금 경로의 지도", () => {
  it("주제마다 번호 · 상태 · 이름의 링크 — 이어서 공부할 주제가 '지금'이고 진행 중보다 앞선다 · 미리 받지 않는다", async () => {
    await openHome();
    const links = within(within(map()).getByRole("list")).getAllByRole("link");
    expect(links.map((link) => [link.getAttribute("href"), link.querySelector("[role=img]")?.getAttribute("aria-label"), link.getAttribute("aria-current")])).toEqual([
      ["/wiki/cs/network/01-osi", "1번 끝냄", null],
      ["/wiki/cs/network/02-ip", "2번 끝냄", null],
      ["/wiki/cs/network/03-tcp", "3번 지금", "step"],
      ["/wiki/cs/network/04-udp", "4번 시작 전", null],
      ["/wiki/cs/network/05-dns", "5번 퀴즈 없음", null],
    ]);
    expect(links[3]).toHaveTextContent("udp");
    expect(links.map((link) => link.dataset.prefetch)).toEqual(links.map(() => "false"));
    expect(within(map()).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/cs/network");
  });

  it.each([
    ["503", FAILED],
    ["진행의 상태가 경로 전체의 답과 다름(기록을 읽지 못함)", learningPathReply(networkPathData({ progress: "unavailable" }))],
  ] as [string, SiteReply][])("경로 하나를 받지 못하면(%s) 칸만 빠진다 — 제목 줄과 이어서 공부는 남는다", async (_label, reply) => {
    await openHome({ "/api/learning/path": reply });
    expect(headline()).toBe(`복습 ${TWO_TOPIC_ITEMS.length}개를 먼저 풀고, network 다음 주제로`);
    expect(screen.getByRole("heading", { name: "network 경로 2/5" })).toBeInTheDocument();
    expect(within(map()).queryByRole("list")).toBeNull();
    expect(screen.getByRole("link", { name: "이어서 공부: 03-tcp" })).toBeInTheDocument();
  });
});

describe("홈 — 두 응답 사이에 기록이 바뀜", () => {
  const finishedThird = NETWORK_TOPICS.map((topic, index) => (index === 2 ? { ...topic, state: "completed" as const } : topic));

  it("지금 · 문장 · 수는 지도를 그린 응답을 따른다", async () => {
    await openHome({ "/api/learning/path": learningPathReply(networkPathData({ next_topic: { topic: "cs/network/04-udp", name: "04-udp" }, topics: finishedThird })) });
    expect(within(map()).getByRole("img", { name: "3번 끝냄" })).toBeInTheDocument();
    expect(within(map()).getByRole("img", { name: "4번 지금" })).toBeInTheDocument();
    expect(headline()).toBe("복습 3개를 먼저 풀고, network 4번째 주제로");
    expect(screen.getByRole("link", { name: "이어서 공부: 04-udp" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "network 경로 3/5" })).toBeInTheDocument();
  });

  it("그 사이 경로를 끝냈으면 지도에 '지금'이 없다", async () => {
    await openHome({ "/api/learning/path": learningPathReply(networkPathData({ next_topic: null, topics: finishedThird })) });
    expect(within(map()).queryByRole("img", { name: /지금/ })).toBeNull();
    expect(map().querySelector("[aria-current]")).toBeNull();
  });
});

describe("홈 — 최근 30일의 공부량", () => {
  it("60초 안에 다시 열면 머리띠가 쥔 답을 나눠 쓴다 — 부르지 않는다", async () => {
    await openHome();
    cleanup();
    shareLearningHistory(null);
    await openHome();
    expect(callsTo(calls, "/api/learning/history")).toHaveLength(0);
    expect(screen.getByText("30일 가운데 2일 공부 · 답한 질문과 읽은 글 19개")).toBeInTheDocument();
  });

  it("막대의 높이는 눈금에 맞는다 — 가장 많은 날(16)이 눈금 20 의 자리(100px)까지 차지 않는다", async () => {
    await openHome();
    const chart = screen.getByRole("img", { name: /^날짜별 공부량 막대/ });
    expect(chart.querySelector<HTMLElement>('[data-date="2026-12-20"]')!.style.height).toBe("80px");
    expect(chart.querySelector<HTMLElement>('[data-date="2026-12-27"]')!.style.height).toBe("15px");
  });

  it("기록을 지우면 새 답이 오기 전에도 옛 막대와 진행이 없다", async () => {
    let asked = 0;
    await openHome({ "/api/learning/history": () => (asked++ === 0 ? envelope(HISTORY) : new Promise<Response>(() => {})) });
    expect(screen.getByRole("button", { name: "공부 기록 열기" })).toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    expect(screen.queryByRole("img", { name: /공부량/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "공부 기록 열기" })).toBeNull();
    expect(asked).toBe(2);
  });

  it("'기록 없음'을 쥔 채 첫 답을 저장하고 돌아오면 다시 불러 진행을 보인다 — 답을 낼 때는 부르지 않는다", async () => {
    await openHome(FIRST_VISIT);
    expect(screen.getByRole("link", { name: "공부 시작하기" })).toBeInTheDocument();
    cleanup();
    ({ calls } = stubSiteFetch({ ...replies, "/api/quiz/answers": () => envelope({ saved: true }) }));
    await browserQuizApi.submitAnswer({ attempt_id: "a", topic: "cs/network/01-osi", question_number: 1, answer: "답", content_sha: "c", question_hash: "h" });
    expect(callsTo(calls, "/api/learning/history")).toHaveLength(0);
    await openHome();
    expect(callsTo(calls, "/api/learning/history")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "공부 기록 열기" })).toBeInTheDocument();
  });

  it("30일 안의 날과 수만 센다 · 머리띠가 받은 기록을 나눠 쓴다(한 번만 부른다)", async () => {
    await openHome();
    expect(screen.getByText("30일 가운데 2일 공부 · 답한 질문과 읽은 글 19개")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "날짜별 공부량 막대. 가장 많은 날 16개, 오늘 3개" })).toBeInTheDocument();
    expect(callsTo(calls, "/api/learning/history")).toHaveLength(1);
  });

  it("30일 안의 기록이 없으면 없다고 말한다", async () => {
    await openHome({ "/api/learning/history": () => envelope({ ...HISTORY, days: [] }) });
    expect(screen.getByText("최근 30일에는 공부한 기록이 없습니다.")).toBeInTheDocument();
  });

  it("기록을 받지 못하면 그 칸만 없다", async () => {
    await openHome({ "/api/learning/history": FAILED });
    expect(screen.queryByRole("heading", { name: "최근 30일의 공부량" })).toBeNull();
    expect(screen.getByRole("link", { name: "이어서 공부: 03-tcp" })).toBeInTheDocument();
  });
});

describe("홈 — 처음 온 사람", () => {
  it("쿠키가 없어도 첫 주제 · 공부가 쌓이는 차례 · 지도를 본다 — backend 에 쿠키를 만들어 보내지 않는다", async () => {
    nextRequest.headers = new Headers();
    await openHome(FIRST_VISIT);
    expect(headline()).toBe("architecture 1번째 주제부터");
    expect(screen.getByRole("link", { name: "공부 시작하기: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
    expect(screen.getByRole("link", { name: "학습 경로 전체 보기" })).toHaveAttribute("href", "/learn");
    const steps = within(screen.getByRole("heading", { name: "퀴즈에 답하면 여기에 진행이 쌓입니다" }).parentElement!).getAllByRole("listitem");
    expect(steps.map((step) => step.querySelector("strong")?.textContent)).toEqual(["글을 읽는다", "기억으로 답을 쓴다", "며칠 뒤 다시 푼다"]);
    // backend ReviewSchedule 의 단계 — 1 · 3 · 7 · 21 · 60 · 180일
    expect(steps[2]).toHaveTextContent("다음 날 나오고, 맞힐 때마다 3 · 7 · 21 · 60 · 180일 뒤로 늘어납니다");
    expect(within(map()).getByRole("img", { name: "1번 처음 볼 것" })).toBeInTheDocument();
    for (const pathname of ["/api/learning/paths", "/api/learning/path"]) {
      expect(callsTo(calls, pathname).map((call) => call.headers.get("cookie"))).toEqual([null]);
    }
  });

  it("오늘 복습할 것과 공부량의 칸은 없다", async () => {
    await openHome(FIRST_VISIT);
    expect(screen.queryByText("오늘 복습할 것이 없습니다.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "최근 30일의 공부량" })).toBeNull();
  });

  it("복습의 조회가 실패해도 처음 온 사람에게는 말하지 않는다", async () => {
    await openHome({ ...FIRST_VISIT, "/api/quiz/review": FAILED });
    expect(screen.queryByText(/오늘 복습할 것을 불러오지 못했습니다/)).toBeNull();
    expect(screen.getByRole("link", { name: "공부 시작하기: 04-cache" })).toBeInTheDocument();
  });
});

describe("홈 — 받지 못한 것", () => {
  it("경로를 받지 못해도 복습은 남는다", async () => {
    await openHome({ "/api/learning/paths": FAILED });
    expect(headline()).toBe(`복습 ${TWO_TOPIC_ITEMS.length}개를 풀 차례입니다`);
    expect(screen.queryByRole("region", { name: /경로 \d/ })).toBeNull();
    expect(screen.getByText(README_TEXT)).toBeInTheDocument();
  });

  it("기록을 읽지 못한 경로(unavailable)는 진행을 지어내지 않는다", async () => {
    await openHome({ "/api/learning/paths": () => envelope(learningPathsData({ progress: "unavailable", resume: null })) });
    expect(screen.queryByRole("link", { name: /이어서 공부|공부 시작하기:/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "학습 경로 전체 보기" })).toBeNull();   // 모두 끝낸 사람의 화면도 아니다
    expect(screen.getByText(README_TEXT)).toBeInTheDocument();
  });

  it("경로도 없고 복습도 그릴 것이 없으면 맨 위의 구역을 감춘다 — README 는 보인다", async () => {
    await openHome({ "/api/learning/paths": FAILED, "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }) });
    expect(screen.queryByRole("heading", { name: "오늘 할 일" })).toBeNull();
    expect(screen.getByText(README_TEXT)).toBeVisible();
  });
});

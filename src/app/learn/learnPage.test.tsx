// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { TreeData } from "@/shared/api/backend";
import {
  callsTo, envelope, learningPathReply, learningPathsData, stubSiteFetch, type LearningPathsData, type SiteCall,
} from "@/shared/api/fakeLearningBackend.testing";
import { reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import LearnPage from "./page";

/*
 * ⑩ S4 조각 1(T2) — 쪽 `/learn`. 서버가 backend `GET /api/learning/paths` 를 방문자의 쿠키(study_visitor)와 함께 불러 그린다.
 * 고정하는 계약(TESTING-learning-path.md):
 * - 제목 h1 "로드맵"(12-09 header-progress-review — 옛 "학습 경로"). 묶음(Part)마다 section — 접근 이름 = 묶음의 title. Part 0(parallel) 에는 "필요할 때 당겨 읽는 도구 트랙".
 * - 경로마다 카드: 이름 h3 · 이름은 `/learn/<경로 id>` 링크 · "N 가운데 M"(N = topics_total · M = topics_completed) ·
 *   progressbar(aria-valuenow = M · aria-valuemax = N · aria-label "<이름> 진행") · 링크 "다음: <주제 이름>"(→ /wiki/<topic>) 또는 "모두 끝냄".
 * - 맨 위 링크 "이어서 공부: <주제 이름>" — resume 이 null 이면 "처음부터 시작: <Part 1 첫 경로의 next_topic 이름>".
 * - progress unavailable → role="status" "진행 기록을 읽지 못했습니다 — 경로만 보입니다." · none → "퀴즈에 답하면 여기에 진행이 쌓입니다."
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const VISITOR_COOKIE = "study_visitor=VisitorTokenForLearnPage01";
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] },
};

let pathsData: LearningPathsData;
let calls: SiteCall[];

beforeEach(() => {
  pathsData = learningPathsData();
  nextRequest.headers = new Headers({ cookie: `${VISITOR_COOKIE}; chat_session=123e4567-e89b-12d3-a456-426614174000`, "x-request-id": "trace-learn_page01" });
  ({ calls } = stubSiteFetch({
    "/api/learning/paths": () => envelope(pathsData),
    "/api/learning/path": learningPathReply(),
    "/api/tree": () => envelope(TREE),
    "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function renderLearnPage() {
  const page = LearnPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  await screen.findByRole("heading", { level: 1, name: "로드맵" });
}

/** 경로 이름의 카드 — 그 이름의 h3 에서 위로 올라가 그 경로의 진행 막대를 품은 가장 가까운 요소 */
function cardOf(pathName: string): HTMLElement {
  const heading = screen.getByRole("heading", { level: 4, name: pathName });
  const progressbar = screen.getByRole("progressbar", { name: `${pathName} 진행` });
  let element: HTMLElement | null = heading;
  while (element !== null && !element.contains(progressbar)) element = element.parentElement;
  expect(element, `${pathName} 의 h3 와 진행 막대를 함께 품은 카드가 없다`).not.toBeNull();
  return element!;
}

describe("/learn — 서버가 backend 를 방문자의 쿠키와 함께 부른다", () => {
  it("backend 의 /api/learning/paths 를 study_visitor 쿠키 · 들어온 추적의 ID · 호출자 머리글과 함께 부른다", async () => {
    await renderLearnPage();
    const pathCalls = callsTo(calls, "/api/learning/paths");
    expect(pathCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of pathCalls) {
      expect(call.url.origin).not.toBe("http://front.test");   // 서버의 호출(브라우저의 상대 주소가 아니다)
      expect(call.headers.get("cookie") ?? "").toContain(VISITOR_COOKIE);
      expect(call.headers.get("x-request-id")).toBe("trace-learn_page01");
      expect(call.headers.get("x-caller-service")).toBe("front");
    }
  });

  it("쿠키가 없는 방문자도 쪽은 선다 — 그때는 study_visitor 를 싣지 않는다", async () => {
    nextRequest.headers = new Headers();
    pathsData = learningPathsData({ progress: "none", resume: null });
    await renderLearnPage();
    for (const call of callsTo(calls, "/api/learning/paths")) expect(call.headers.get("cookie") ?? "").not.toContain("study_visitor");
    expect(screen.getByRole("region", { name: "Part 1" })).toBeInTheDocument();
  });
});

describe("/learn — 묶음과 경로의 카드", () => {
  it("제목은 '로드맵'이고 묶음(Part)마다 그 title 을 이름으로 한 section 이 backend 가 준 차례로 있다", async () => {
    await renderLearnPage();
    const regions = ["Part 0", "Part 1", "Part 2"].map((title) => screen.getByRole("region", { name: title }));
    expect(regions[0].compareDocumentPosition(regions[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(regions[1].compareDocumentPosition(regions[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(regions[1]).getByRole("heading", { level: 4, name: "architecture" })).toBeInTheDocument();
    expect(within(regions[1]).getByRole("heading", { level: 4, name: "os" })).toBeInTheDocument();
    expect(within(regions[2]).getByRole("heading", { level: 4, name: "network" })).toBeInTheDocument();
  });

  it("Part 0(병행)에만 '필요할 때 당겨 읽는 도구 트랙' 한 줄이 있다", async () => {
    await renderLearnPage();
    expect(screen.getByRole("region", { name: "Part 0" })).toHaveTextContent("필요할 때 당겨 읽는 도구 트랙");
    expect(screen.getByRole("region", { name: "Part 1" })).not.toHaveTextContent("필요할 때 당겨 읽는 도구 트랙");
  });

  it("카드에 'N 가운데 M'(전체 가운데 끝낸 수)과 진행 막대(aria-valuenow = 끝낸 수 · aria-valuemax = 전체 수)", async () => {
    await renderLearnPage();
    expect(cardOf("architecture")).toHaveTextContent("22 가운데 3");
    const progressbar = screen.getByRole("progressbar", { name: "architecture 진행" });
    expect(progressbar).toHaveAttribute("aria-valuenow", "3");
    expect(progressbar).toHaveAttribute("aria-valuemax", "22");
    expect(cardOf("network")).toHaveTextContent("5 가운데 2");
  });

  it("카드의 경로 이름은 /learn/<경로 id> 로 가는 링크다", async () => {
    await renderLearnPage();
    expect(within(cardOf("architecture")).getByRole("link", { name: "architecture" })).toHaveAttribute("href", "/learn/cs/architecture");
    expect(within(cardOf("network")).getByRole("link", { name: "network" })).toHaveAttribute("href", "/learn/cs/network");
  });

  it("카드에 다음 주제의 링크 '다음: <주제 이름>' → /wiki/<topic>", async () => {
    await renderLearnPage();
    expect(within(cardOf("architecture")).getByRole("link", { name: "다음: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
  });

  it("모두 끝낸 경로(next_topic 이 null)의 카드는 다음 링크 대신 '모두 끝냄'", async () => {
    await renderLearnPage();
    const card = cardOf("os");
    expect(card).toHaveTextContent("모두 끝냄");
    expect(card).toHaveTextContent("15 가운데 15");
    expect(within(card).queryByRole("link", { name: /^다음:/ })).toBeNull();
  });
});

describe("/learn — 이어서 공부", () => {
  it("맨 위(첫 묶음보다 앞)에 링크 '이어서 공부: <주제 이름>' → /wiki/<resume.topic>", async () => {
    await renderLearnPage();
    const resume = screen.getByRole("link", { name: "이어서 공부: 03-tcp" });
    expect(resume).toHaveAttribute("href", "/wiki/cs/network/03-tcp");
    expect(resume.compareDocumentPosition(screen.getByRole("region", { name: "Part 0" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("resume 이 null 이면 '처음부터 시작: <Part 1 첫 경로의 next_topic 이름>' — Part 0 의 경로가 아니다", async () => {
    pathsData = learningPathsData({ resume: null, progress: "none" });
    await renderLearnPage();
    expect(screen.getByRole("link", { name: "처음부터 시작: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
    expect(screen.queryByRole("link", { name: /^이어서 공부:/ })).toBeNull();
  });

  it("진행 기록을 읽지 못하면(progress unavailable) role=status 안내 — 경로의 카드는 그대로 보인다", async () => {
    pathsData = learningPathsData({ progress: "unavailable", resume: null });
    await renderLearnPage();
    expect(screen.getByRole("status")).toHaveTextContent("진행 기록을 읽지 못했습니다 — 경로만 보입니다.");
    expect(screen.getByRole("heading", { level: 4, name: "network" })).toBeInTheDocument();
  });

  it("기록이 없으면(progress none) '퀴즈에 답하면 여기에 진행이 쌓입니다.' — 읽지 못함의 안내는 없다", async () => {
    pathsData = learningPathsData({ progress: "none", resume: null });
    await renderLearnPage();
    expect(document.body).toHaveTextContent("퀴즈에 답하면 여기에 진행이 쌓입니다.");
    expect(document.body).not.toHaveTextContent("진행 기록을 읽지 못했습니다");
  });

  it("기록이 있으면(progress loaded) 두 안내 모두 없다", async () => {
    await renderLearnPage();
    expect(document.body).not.toHaveTextContent("퀴즈에 답하면 여기에 진행이 쌓입니다.");
    expect(document.body).not.toHaveTextContent("진행 기록을 읽지 못했습니다");
  });
});

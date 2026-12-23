// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { envelope, learningPathsData, stubSiteFetch } from "@/shared/api/fakeLearningBackend.testing";
import LearnPage from "./page";
import LearnPathPage from "./[...path]/page";

/*
 * 로드맵의 언어 갈래(명세 2026-12-23 languages-in-path 1 · 2절, 설계 4.3) — 언어마다 한 묶음, 안에 문법(`languages/<언어>`)과 훈련(`playground/<갈래>`).
 * 경로가 둘 · 하나 · 없음, 언어 묶음이 아예 없는 답(지금의 운영), 빈 · 겹친 · 모르는 값에도 화면이 선다.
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

const LOAD_FAILED_TEXT = "학습 경로를 불러오지 못했습니다.";

function pathSummary(id: string, name: string, total = 60, completed = 0) {
  const firstTopic = { topic: `${id}/01-first`, name: `${name} 첫 주제` };
  return { id, name, topics_total: total, topics_completed: completed, topics_started: completed, next_topic: firstTopic };
}
const languageGroup = (id: string, title: string, paths: unknown[]) => ({ id, title, parallel: true, section: "languages", paths });
const CSS_GROUP = languageGroup("lang-css", "CSS", [pathSummary("languages/css", "CSS 문법", 48, 5), pathSummary("playground/css", "CSS 훈련", 40, 3)]);
const GO_GROUP = languageGroup("lang-go", "Go", [pathSummary("languages/go", "Go 문법")]);
const CS_GROUPS = learningPathsData().groups.map((group) => ({ ...group, section: "cs" }));
const HISTORY_GROUP = { id: "history", title: "변천사", parallel: true, section: "history", paths: [pathSummary("history/java", "java")] };
const PLAYGROUND_GROUP = { id: "playground", title: "Playground", parallel: true, section: "playground", paths: [pathSummary("playground/css", "css", 40, 3)] };

let groups: unknown[];

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenLanguages01" });
  stubSiteFetch({ "/api/learning/paths": () => envelope({ ...learningPathsData(), groups }) });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function renderRoadmap(shownGroups: unknown[]) {
  groups = shownGroups;
  const page = LearnPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  await screen.findByRole("heading", { level: 1, name: "로드맵" });
}

const sectionTitles = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
const region = (name: string) => screen.getByRole("region", { name });
/** 그 자리의 경로 카드 — [이름, 주소, 진행] */
const cards = (container: HTMLElement) => within(container).getAllByRole("listitem").map((card) => [
  within(card).getByRole("heading").textContent,
  within(card).getAllByRole("link")[0].getAttribute("href"),
  within(card).getByRole("progressbar").getAttribute("aria-valuetext"),
]);

describe("/learn — 언어의 묶음 안의 경로", () => {
  it("경로가 둘이면 문법 다음 훈련의 카드 — 훈련의 id 는 playground/css 그대로이고 진행도 제 것이다", async () => {
    await renderRoadmap([...CS_GROUPS, CSS_GROUP, HISTORY_GROUP]);
    expect(cards(region("CSS"))).toEqual([
      ["CSS 문법", "/learn/languages/css", "48 가운데 5"],
      ["CSS 훈련", "/learn/playground/css", "40 가운데 3"],
    ]);
  });

  it("경로가 하나인 언어도 제 묶음의 제목 아래 카드 하나로 선다", async () => {
    await renderRoadmap([...CS_GROUPS, CSS_GROUP, GO_GROUP]);
    const languages = region("언어");
    expect(within(languages).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["CSS", "Go"]);
    expect(cards(region("Go"))).toEqual([["Go 문법", "/learn/languages/go", "60 가운데 0"]]);
  });

  it("갈래는 답의 차례대로 — 언어가 CS 커리큘럼 뒤, 변천사 앞이다", async () => {
    await renderRoadmap([...CS_GROUPS, CSS_GROUP, GO_GROUP, HISTORY_GROUP, PLAYGROUND_GROUP]);
    expect(sectionTitles()).toEqual(["CS 커리큘럼", "언어", "변천사", "Playground"]);
  });

  it("언어 묶음이 아예 없는 답(지금의 운영)에는 '언어' 갈래가 없고 훈련은 Playground 에 그대로 있다", async () => {
    await renderRoadmap([...CS_GROUPS, HISTORY_GROUP, PLAYGROUND_GROUP]);
    expect(sectionTitles()).toEqual(["CS 커리큘럼", "변천사", "Playground"]);
    expect(cards(region("Playground"))).toEqual([["css", "/learn/playground/css", "40 가운데 3"]]);
  });
});

describe("/learn — 빈 · 겹친 · 모르는 값", () => {
  it("경로가 하나도 없는 언어 묶음이 와도 나머지 언어와 갈래가 그대로 선다", async () => {
    await renderRoadmap([...CS_GROUPS, languageGroup("lang-shell", "셸", []), GO_GROUP, HISTORY_GROUP]);
    expect(within(region("셸")).queryAllByRole("listitem")).toHaveLength(0);
    expect(cards(region("Go"))).toEqual([["Go 문법", "/learn/languages/go", "60 가운데 0"]]);
    expect(cards(region("변천사"))).toEqual([["java", "/learn/history/java", "60 가운데 0"]]);
  });

  it("묶음이 하나도 없는 답에도 쪽이 선다 — 불러오지 못했다고 하지 않는다", async () => {
    await renderRoadmap([]);
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
    expect(document.body).not.toHaveTextContent(LOAD_FAILED_TEXT);
  });

  it("떨어져 온 언어 묶음도 '언어' 갈래 하나로 모인다", async () => {
    await renderRoadmap([CSS_GROUP, HISTORY_GROUP, GO_GROUP]);
    expect(sectionTitles()).toEqual(["언어", "변천사"]);
    expect(within(region("언어")).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["CSS", "Go"]);
  });

  it("같은 훈련 경로가 언어와 Playground 두 묶음에 겹쳐 와도 두 자리에 같은 카드가 선다", async () => {
    await renderRoadmap([CSS_GROUP, PLAYGROUND_GROUP]);
    expect(cards(region("CSS"))[1]).toEqual(["CSS 훈련", "/learn/playground/css", "40 가운데 3"]);
    expect(cards(region("Playground"))).toEqual([["css", "/learn/playground/css", "40 가운데 3"]]);
  });

  it("모르는 갈래는 받은 이름을 제목으로 삼고 카드가 선다 — 아는 갈래는 그대로다", async () => {
    await renderRoadmap([...CS_GROUPS, { ...GO_GROUP, section: "shell-tools" }, CSS_GROUP]);
    expect(sectionTitles()).toEqual(["CS 커리큘럼", "shell-tools", "언어"]);
    expect(cards(region("shell-tools"))).toEqual([["Go 문법", "/learn/languages/go", "60 가운데 0"]]);
  });
});

describe("/learn/languages/<언어> — 언어의 문법 경로", () => {
  it("backend 의 id 'languages/java' 로 묻고, 읽을 글과 퀴즈 주제를 제 상태 글자로 그린다", async () => {
    const topic = (path: string, kind: string, state: string) => ({
      topic: path, name: path.split("/").slice(2).join("/"), kind, state, questions_total: 5, questions_answered: 3, questions_correct: 2,
    });
    const { calls } = stubSiteFetch({ "/api/learning/path": () => envelope({
      id: "languages/java", name: "Java 문법", progress: "loaded", content_sha: "d".repeat(40), next_topic: null,
      topics: [topic("languages/java/언어-특성", "reading", "completed"), topic("languages/java/syntax/01-variables", "quiz", "in_progress")],
    }) });
    render(await LearnPathPage({ params: Promise.resolve({ path: ["languages", "java"] }) }));
    expect(screen.getByRole("heading", { level: 1, name: "Java 문법" })).toBeInTheDocument();
    expect(calls.filter((call) => call.url.pathname === "/api/learning/path").map((call) => call.url.searchParams.get("id"))).toEqual(["languages/java"]);
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual(["언어-특성읽음", "syntax/01-variables진행 중 (5 가운데 2 맞음)"]);
    expect(screen.getByRole("link", { name: "syntax/01-variables" })).toHaveAttribute("href", "/wiki/languages/java/syntax/01-variables");
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { TreeData } from "@/shared/api/backend";
import {
  envelope, learningPathReply, learningPathsData, stubSiteFetch, type LearningPathsData,
} from "@/shared/api/fakeLearningBackend.testing";
import { reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import LearnPage from "./page";

/*
 * ⑩ S4 조각 2(T4) — 쪽 `/learn` 의 세 갈래. backend(T3)의 답에서 묶음마다 `section`(cs · history · playground)이 온다.
 * - 갈래마다 section(접근 이름 = 갈래의 제목): cs → "CS 커리큘럼" · history → "변천사" · playground → "Playground".
 *   차례는 답의 묶음 차례 · 같은 갈래의 묶음은 한 갈래 제목 아래.
 * - 그 안에 묶음의 제목(답의 title)과 경로 카드 — 갈래에 묶음이 하나이고 제목이 갈래의 제목과 같으면 묶음의 제목은 그리지 않는다.
 * - "필요할 때 당겨 읽는 도구 트랙"은 section === "cs" 이고 parallel 인 묶음에만.
 * - section 칸이 없는 답(옛 backend)은 모두 cs 로 본다.
 * 계약: 명세 끝의 "조각 2 의 계약"(T3 1항 · T4) · TESTING-learning-path.md 의 "조각 2" 절.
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

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] },
};
const TOOL_TRACK_HINT = "필요할 때 당겨 읽는 도구 트랙";

/** T3 의 답 — cs 의 묶음 셋(Part 0 병행 · Part 1 · Part 2)에 section "cs" · 그 뒤에 history(병행) · playground(병행) 묶음 하나씩 */
function sectionedPathsData(): unknown {
  const base = learningPathsData();
  return {
    ...base,
    groups: [
      ...base.groups.map((group) => ({ ...group, section: "cs" })),
      { id: "history", title: "변천사", parallel: true, section: "history", paths: [
        { id: "history/java", name: "java", topics_total: 28, topics_completed: 2, topics_started: 2,
          next_topic: { topic: "history/java/jdk-1.2", name: "jdk-1.2" } },
        { id: "history/spring", name: "spring", topics_total: 13, topics_completed: 0, topics_started: 0,
          next_topic: { topic: "history/spring/framework-1.x", name: "framework-1.x" } },
      ] },
      { id: "playground", title: "Playground", parallel: true, section: "playground", paths: [
        { id: "playground/css", name: "css", topics_total: 40, topics_completed: 1, topics_started: 3,
          next_topic: { topic: "playground/css/layout/01-flex", name: "layout/01-flex" } },
      ] },
    ],
  };
}

let pathsData: unknown;

beforeEach(() => {
  pathsData = sectionedPathsData();
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForSections01", "x-request-id": "trace-learn_sect01" });
  stubSiteFetch({
    "/api/learning/paths": () => envelope(pathsData),
    "/api/learning/path": learningPathReply(),
    "/api/tree": () => envelope(TREE),
    "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  });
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

const sectionRegion = (title: string) => screen.getByRole("region", { name: title });
const isBefore = (first: HTMLElement, second: HTMLElement) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("/learn — 배포의 차례(잠금): 더해진 칸(section)이 있는 답을 버리지 않는다", () => {
  it("section 이 더해진 답에도 경로의 카드가 보이고 '학습 경로를 불러오지 못했습니다.'가 없다", async () => {
    await renderLearnPage();
    expect(screen.getByRole("heading", { level: 4, name: "network" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("학습 경로를 불러오지 못했습니다.");
  });
});

describe("/learn — 갈래마다 section", () => {
  it("갈래의 section 은 답의 묶음 차례로 'CS 커리큘럼' → '변천사' → 'Playground' 이고 각 하나다", async () => {
    await renderLearnPage();
    for (const title of ["CS 커리큘럼", "변천사", "Playground"]) {
      expect(screen.getAllByRole("region", { name: title }), title).toHaveLength(1);
    }
    expect(isBefore(sectionRegion("CS 커리큘럼"), sectionRegion("변천사"))).toBe(true);
    expect(isBefore(sectionRegion("변천사"), sectionRegion("Playground"))).toBe(true);
  });

  it("같은 갈래(cs)의 묶음 셋은 한 'CS 커리큘럼' 아래에 묶음의 제목(Part 0 · 1 · 2)과 그 카드로 있다", async () => {
    await renderLearnPage();
    const cs = sectionRegion("CS 커리큘럼");
    const partHeadings = ["Part 0", "Part 1", "Part 2"].map((title) => within(cs).getByRole("heading", { name: title }));
    expect(isBefore(partHeadings[0], partHeadings[1])).toBe(true);
    expect(isBefore(partHeadings[1], partHeadings[2])).toBe(true);
    for (const name of ["math", "architecture", "os", "network"]) {
      expect(within(cs).getByRole("heading", { level: 4, name })).toBeInTheDocument();
    }
    expect(within(cs).queryByRole("heading", { level: 4, name: "java" })).toBeNull();
  });

  it("history · playground 의 경로 카드는 그 갈래 안에 있고 이름은 /learn/<경로 id> 링크 · 다음 주제는 /wiki/<topic>", async () => {
    await renderLearnPage();
    const history = sectionRegion("변천사");
    expect(within(history).getByRole("link", { name: "java" })).toHaveAttribute("href", "/learn/history/java");
    expect(within(history).getByRole("link", { name: "spring" })).toHaveAttribute("href", "/learn/history/spring");
    expect(within(history).getByRole("link", { name: "다음: jdk-1.2" })).toHaveAttribute("href", "/wiki/history/java/jdk-1.2");
    expect(history).toHaveTextContent("28 가운데 2");
    const playground = sectionRegion("Playground");
    expect(within(playground).getByRole("link", { name: "css" })).toHaveAttribute("href", "/learn/playground/css");
    expect(within(playground).getByRole("link", { name: "다음: layout/01-flex" })).toHaveAttribute("href", "/wiki/playground/css/layout/01-flex");
  });

  it("갈래에 묶음이 하나이고 그 제목이 갈래의 제목과 같으면 묶음의 제목을 다시 그리지 않는다", async () => {
    await renderLearnPage();
    expect(within(sectionRegion("변천사")).getAllByRole("heading", { name: "변천사" })).toHaveLength(1);
    expect(within(sectionRegion("Playground")).getAllByRole("heading", { name: "Playground" })).toHaveLength(1);
  });

  it("갈래에 묶음이 하나여도 제목이 갈래의 제목과 다르면 묶음의 제목을 그린다", async () => {
    const data = sectionedPathsData() as LearningPathsData;
    pathsData = { ...data, groups: data.groups.map((group) => (group.id === "history" ? { ...group, title: "언어의 변천" } : group)) };
    await renderLearnPage();
    expect(within(sectionRegion("변천사")).getByRole("heading", { name: "언어의 변천" })).toBeInTheDocument();
  });

  it(`'${TOOL_TRACK_HINT}'은 cs 갈래의 병행 묶음(Part 0)에만 — history · playground 의 병행 묶음에는 없다`, async () => {
    await renderLearnPage();
    expect(screen.getAllByText(TOOL_TRACK_HINT)).toHaveLength(1);
    expect(sectionRegion("CS 커리큘럼")).toHaveTextContent(TOOL_TRACK_HINT);
    expect(sectionRegion("변천사")).not.toHaveTextContent(TOOL_TRACK_HINT);
    expect(sectionRegion("Playground")).not.toHaveTextContent(TOOL_TRACK_HINT);
  });
});

describe("/learn — 언어 갈래(languages)", () => {
  it("제목은 '언어'이고, 언어의 묶음 하나에 문법(languages/css)과 훈련(playground/css)의 카드가 함께 선다", async () => {
    const data = sectionedPathsData() as LearningPathsData;
    const card = (id: string, name: string) => ({ id, name, topics_total: 60, topics_completed: 0, topics_started: 0, next_topic: null });
    pathsData = { ...data, groups: [...data.groups, { id: "lang-css", title: "CSS", parallel: true, section: "languages",
      paths: [card("languages/css", "CSS 문법"), card("playground/css", "CSS 훈련")] }] };
    await renderLearnPage();
    const group = within(sectionRegion("언어")).getByRole("region", { name: "CSS" });
    expect(within(group).getByRole("link", { name: "CSS 문법" })).toHaveAttribute("href", "/learn/languages/css");
    expect(within(group).getByRole("link", { name: "CSS 훈련" })).toHaveAttribute("href", "/learn/playground/css");
    expect(group).not.toHaveTextContent(TOOL_TRACK_HINT);
  });
});

describe("/learn — section 칸이 없는 답(옛 backend)", () => {
  it("모든 묶음을 cs 로 본다 — 'CS 커리큘럼' 하나 아래에 Part 0 · 1 · 2 · 도구 트랙 문구 · 다른 갈래는 없다", async () => {
    pathsData = learningPathsData();
    await renderLearnPage();
    const cs = sectionRegion("CS 커리큘럼");
    for (const title of ["Part 0", "Part 1", "Part 2"]) expect(within(cs).getByRole("heading", { name: title })).toBeInTheDocument();
    expect(cs).toHaveTextContent(TOOL_TRACK_HINT);
    expect(within(cs).getByRole("heading", { level: 4, name: "network" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "변천사" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Playground" })).toBeNull();
  });
});

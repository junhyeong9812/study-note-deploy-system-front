// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NETWORK_TOPICS, learningPathsData, networkPathData } from "@/shared/api/fakeLearningBackend.testing";
import { pathMapCells } from "@/features/learning/lib/topicCell";
import LearningPathView from "./LearningPathView";
import LearningPathsView from "./LearningPathsView";
import PathMeter from "./PathMeter";

/* 경로의 목록 `/learn` 과 경로 하나의 지도 — 칸 막대 · 지금의 자리 · 주된 단추 · 미리 받지 않는 링크.
 * 미리 받기는 빌드된 사이트에서만 돌아 시험에서는 요청으로 볼 수 없다 — Link 가 받은 값을 본다. */
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>{children}</a>
  ),
}));
vi.mock("@/shared/ui/Header", () => ({ default: () => null }));
vi.mock("./RoadmapAgentPanel", () => ({ default: () => null }));
afterEach(cleanup);

const rowOf = (name: string) => screen.getByRole("link", { name }).closest("li")!;
const states = (container: Element) => [...container.querySelectorAll("[data-state]")].map((cell) => cell.getAttribute("data-state"));

describe("칸 막대", () => {
  it("끝낸 수만큼 왼쪽부터 채우고 지금의 자리는 그리지 않는다", () => {
    const { container } = render(<PathMeter completed={2} total={5} wide />);
    expect(states(container)).toEqual(["done", "done", "left", "left", "left"]);
  });

  it("주제가 60 을 넘으면 채운 비율의 막대 하나다", () => {
    const { container } = render(<PathMeter completed={33} total={66} wide />);
    expect(states(container)).toEqual([]);
    expect(container.querySelector("[style]")).toHaveStyle({ width: "50%" });
  });

  it("좁은 화면에서 감추는 것은 머리띠의 막대뿐이다", () => {
    const styles = readFileSync("src/features/learning/ui/LearningRecord.module.css", "utf8");
    expect(styles).toMatch(/@media \(max-width: 1199px\) \{\s*\.meter:not\(\[data-wide\]\), \.meterBar:not\(\[data-wide\]\) \{ display: none; \}/);
  });
});

describe("경로의 목록", () => {
  it("모든 링크를 미리 받지 않는다", () => {
    render(<LearningPathsView data={learningPathsData()} />);
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(6);
    for (const link of links) expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("지금 경로는 이어서 공부할 주제의 경로 하나뿐이고 글로도 말한다", () => {
    render(<LearningPathsView data={learningPathsData()} />);
    expect(screen.getAllByText("지금 경로")).toHaveLength(1);
    expect(within(rowOf("network")).getByText("지금 경로")).toBeVisible();
    expect(within(rowOf("os")).getByText("모두 끝냄")).toBeVisible();
  });

  it.each([
    ["기록을 읽지 못함", { progress: "unavailable" }], ["기록 없음", { progress: "none", resume: null }], ["이어 갈 것이 없음", { resume: null }],
  ] as const)("%s — 지금 경로를 그리지 않는다", (_name, overrides) => {
    render(<LearningPathsView data={learningPathsData(overrides)} />);
    expect(screen.queryByText("지금 경로")).toBeNull();
    expect(rowOf("network")).not.toHaveAttribute("data-current");
  });

  it("거꾸로 옮긴 키보드 초점이 머리띠에 가리지 않게 자리를 비운다 — 단계 학습과 복습도", () => {
    for (const path of ["src/features/learning/ui/LearningPath.module.css", "src/features/study/ui/StudyTopicView.module.css"]) {
      expect(readFileSync(path, "utf8")).toMatch(/html:has\(\.page\):not\(:has\(header :focus\)\) \{ scroll-padding-top: var\(--header-h\); \}/);
    }
  });

  it("로드맵 칸의 자리를 미리 둔다(좁은 화면은 접힌 높이) — 칸이 늦게 서도 아래가 밀리지 않게", () => {
    const styles = readFileSync("src/features/learning/ui/LearningPath.module.css", "utf8");
    expect(styles).toMatch(/\.side \{[^}]*min-height: 57px;/);
  });
});

describe("경로 하나", () => {
  it("지도의 칸 — 지금 주제가 제 상태를 이기고, 모르면 지금이 없다", () => {
    expect(pathMapCells(NETWORK_TOPICS, "cs/network/03-tcp", "지금").map(({ state, word }) => [state, word]))
      .toEqual([["done", "끝냄"], ["done", "끝냄"], ["now", "지금"], ["left", "시작 전"], ["noQuiz", "퀴즈 없음"]]);
    expect(pathMapCells(NETWORK_TOPICS, null, "지금").map(({ state }) => state)).toEqual(["done", "done", "part", "left", "noQuiz"]);
  });

  it("이어서 공부의 단추와 지금 줄이 같은 주제를 가리키고, 줄에는 제 상태도 남는다", () => {
    render(<LearningPathView data={networkPathData()} />);
    expect(screen.getByRole("link", { name: "이어서 공부: 03-tcp" })).toHaveAttribute("href", "/wiki/cs/network/03-tcp");
    const current = document.querySelector('[aria-current="step"]') as HTMLElement;
    expect(within(current).getByRole("link", { name: "03-tcp" })).toBeVisible();
    expect(within(current).getByText("지금 · 진행 중 (10 가운데 4 맞음)")).toBeVisible();
    for (const link of screen.getAllByRole("link")) expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("기록이 없으면 처음부터 시작이고 지금 자리는 처음 볼 것이다", () => {
    const first = { topic: "cs/network/01-osi", name: "01-osi" };
    const topics = NETWORK_TOPICS.map((topic) => ({ ...topic, state: "not_started" as const }));
    render(<LearningPathView data={networkPathData({ progress: "none", next_topic: first, topics })} />);
    expect(screen.getByRole("link", { name: "처음부터 시작: 01-osi" })).toBeVisible();
    expect(screen.getByText("처음 볼 것 · 시작 전")).toBeVisible();
  });

  it("기록을 읽지 못했으면 답이 준 다음 주제를 지금으로 그리지 않는다", () => {
    render(<LearningPathView data={networkPathData({ progress: "unavailable" })} />);
    expect(document.querySelector("[aria-current]")).toBeNull();
    expect(screen.queryByRole("link", { name: /이어서 공부|처음부터 시작/ })).toBeNull();
  });
});

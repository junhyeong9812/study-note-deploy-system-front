// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { envelope, learningPathReply, learningPathsData, stubSiteFetch } from "@/shared/api/fakeLearningBackend.testing";
import { reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import LearnPage from "./page";

/*
 * ⑩ S4 조각 2(T4) 리뷰의 반영 — `/learn` 의 제목 단계. 갈래 h2 · 묶음 h3 · 경로 카드는 묶음의 제목이 있으면 h4,
 * 묶음의 제목을 다시 그리지 않는 갈래(묶음 하나 · 갈래와 같은 제목)에서는 h3.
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

beforeEach(() => {
  const base = learningPathsData();
  const data = {
    ...base,
    groups: [
      ...base.groups.map((group) => ({ ...group, section: "cs" })),
      { id: "history", title: "변천사", parallel: true, section: "history", paths: [
        { id: "history/java", name: "java", topics_total: 28, topics_completed: 2, topics_started: 2,
          next_topic: { topic: "history/java/jdk-1.2", name: "jdk-1.2" } },
      ] },
    ],
  };
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForHeadings01" });
  stubSiteFetch({
    "/api/learning/paths": () => envelope(data),
    "/api/learning/path": learningPathReply(),
    "/api/tree": () => envelope({ commit_sha: "c".repeat(40), tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] } }),
    "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

async function renderLearnPage() {
  const page = LearnPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  await screen.findByRole("heading", { level: 1, name: "학습 경로" });
}

describe("/learn — 제목의 단계", () => {
  it("갈래 h2 · 묶음 h3 · 묶음 아래의 경로 카드 h4", async () => {
    await renderLearnPage();
    const cs = screen.getByRole("region", { name: "CS 커리큘럼" });
    expect(within(cs).getByRole("heading", { level: 2, name: "CS 커리큘럼" })).toBeInTheDocument();
    expect(within(cs).getByRole("heading", { level: 3, name: "Part 1" })).toBeInTheDocument();
    expect(within(cs).getByRole("heading", { level: 4, name: "network" })).toBeInTheDocument();
  });

  it("묶음의 제목을 다시 그리지 않는 갈래(변천사)의 경로 카드는 h3", async () => {
    await renderLearnPage();
    const history = screen.getByRole("region", { name: "변천사" });
    expect(within(history).getByRole("heading", { level: 3, name: "java" })).toBeInTheDocument();
    expect(within(history).queryByRole("heading", { level: 4 })).toBeNull();
  });
});

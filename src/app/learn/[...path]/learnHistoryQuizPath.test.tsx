// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { TreeData } from "@/shared/api/backend";
import { envelope, learningPathReply, learningPathsData, stubSiteFetch, type LearningPathData } from "@/shared/api/fakeLearningBackend.testing";
import LearnPathPage from "./page";

/*
 * 변천사(`history/`) 갱신 task 02 — front 5(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 학습 경로 화면 `/learn/history/<갈래>`: `quiz` 가 된 변천사 편은 다른 퀴즈 주제처럼 보이고(끝냄 · 진행 중 · 시작 전 · 퀴즈 없음),
 * 링크는 지금처럼 편의 읽는 화면(`/wiki/<편>`). 같은 갈래의 `reading` 편은 지금처럼 "읽음" · "읽기 전".
 * backend 5 · 6: 종류 · 상태는 backend 가 정한다 — 화면은 받은 값을 그대로 보인다.
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn/history/rust",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const TREE: TreeData = { commit_sha: "c".repeat(40), tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] } };

const topic = (name: string, kind: "quiz" | "reading", state: string, total: number, correct: number) => ({
  topic: `history/rust/${name}`, name, kind, state, questions_total: total, questions_answered: correct, questions_correct: correct,
});

/** rust 갈래 — 퀴즈가 된 편 넷(끝냄 · 진행 중 · 시작 전 · 퀴즈 없음)과 아직 읽을 글인 편 하나 */
const RUST_HISTORY: LearningPathData = {
  id: "history/rust", name: "rust", progress: "loaded", content_sha: "d".repeat(40),
  next_topic: { topic: "history/rust/02-에디션", name: "02-에디션" },
  topics: [
    topic("01-소유권", "quiz", "completed", 6, 6),
    topic("02-에디션", "quiz", "in_progress", 7, 3),
    topic("03-비동기", "quiz", "not_started", 5, 0),
    topic("04-매크로", "quiz", "no_quiz", 0, 0),
    topic("05-그-뒤", "reading", "not_started", 0, 0),
  ] as unknown as LearningPathData["topics"],
};

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForHistoryQuiz1", "x-request-id": "trace-learn_hquiz1" });
  stubSiteFetch({
    "/api/learning/path": (url) => learningPathReply(RUST_HISTORY)(url),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/tree": () => envelope(TREE),
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderRust() {
  const page = LearnPathPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({ path: ["history", "rust"] }), searchParams: Promise.resolve({}) }));
  await screen.findByRole("heading", { level: 1, name: "rust" });
}

function topicRows(): HTMLElement[] {
  const list = screen.getByRole("link", { name: "01-소유권" }).closest("ol");
  expect(list, "주제의 링크가 ol 안에 없다").not.toBeNull();
  return [...list!.querySelectorAll<HTMLElement>(":scope > li")];
}

describe("/learn/history/rust — quiz 가 된 변천사 편은 다른 퀴즈 주제처럼", () => {
  it("quiz 편의 상태 글자 — 끝냄 · 진행 중 (7 가운데 3 맞음) · 시작 전 · 퀴즈 없음 — '읽음' · '읽기 전'이 아니다", async () => {
    await renderRust();
    const rows = topicRows();
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("끝냄");
    expect(rows[1]).toHaveTextContent("진행 중 (7 가운데 3 맞음)");
    expect(rows[2]).toHaveTextContent("시작 전");
    expect(rows[3]).toHaveTextContent("퀴즈 없음");
    for (const row of rows.slice(0, 4)) {
      expect(row).not.toHaveTextContent("읽음");
      expect(row).not.toHaveTextContent("읽기 전");
    }
  });

  it("같은 갈래의 reading 편은 지금처럼 '읽기 전'", async () => {
    await renderRust();
    expect(topicRows()[4]).toHaveTextContent("읽기 전");
    expect(topicRows()[4]).not.toHaveTextContent("시작 전");
  });

  it("링크는 quiz 편이든 reading 편이든 편의 읽는 화면(/wiki/history/rust/<편>) — /study/ 가 아니다", async () => {
    await renderRust();
    const rows = topicRows();
    const names = ["01-소유권", "02-에디션", "03-비동기", "04-매크로", "05-그-뒤"];
    rows.forEach((row, index) => {
      const link = within(row).getByRole("link", { name: names[index] });
      expect(decodeURI(link.getAttribute("href") ?? "")).toBe(`/wiki/history/rust/${names[index]}`);
    });
  });

  it("진행 막대는 backend 가 준 completed 만 센다 — '5 가운데 1' · 다음 주제(02-에디션)의 줄에 aria-current=\"step\"", async () => {
    await renderRust();
    expect(document.body).toHaveTextContent("5 가운데 1");
    expect(topicRows()[1]).toHaveAttribute("aria-current", "step");
  });
});

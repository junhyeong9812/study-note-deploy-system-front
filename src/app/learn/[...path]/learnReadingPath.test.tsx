// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { TreeData } from "@/shared/api/backend";
import {
  NETWORK_TOPICS, envelope, learningPathReply, learningPathsData, networkPathData, stubSiteFetch, type LearningPathData, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import LearnPathPage from "./page";

/*
 * ⑩ S4 조각 2(T4) — 쪽 `/learn/<경로 id>` 의 주제 줄의 상태 글자. backend(T3)의 답에서 주제마다 `kind`(quiz | reading)가 온다.
 * - kind === "reading": completed "읽음" · not_started "읽기 전".
 * - kind === "quiz"(또는 kind 없음 — 옛 backend): 지금처럼 "끝냄" · "진행 중 (N 가운데 M 맞음)" · "시작 전" · "퀴즈 없음".
 * 계약: 명세 끝의 "조각 2 의 계약"(T3 3항 · T4) · "조각 2 — 설계 선검증의 반영" 1항(상태 넷 · 종류 둘).
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn/history/java",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] },
};

const readingTopic = (name: string, state: "completed" | "not_started") => ({
  topic: `history/java/${name}`, name, kind: "reading", state, questions_total: 0, questions_answered: 0, questions_correct: 0,
});

/** `GET /api/learning/path?id=history/java` 의 data — 읽음 둘 · 읽기 전 둘(다음 주제 = java-5) */
const JAVA_HISTORY: LearningPathData = {
  id: "history/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
  next_topic: { topic: "history/java/java-5", name: "java-5" },
  topics: [
    readingTopic("jdk-1.0", "completed"), readingTopic("jdk-1.1", "completed"),
    readingTopic("java-5", "not_started"), readingTopic("java-8", "not_started"),
  ] as unknown as LearningPathData["topics"],
};

let pathReply: SiteReply;

beforeEach(() => {
  pathReply = learningPathReply(JAVA_HISTORY);
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForReading01", "x-request-id": "trace-learn_read01" });
  stubSiteFetch({
    "/api/learning/path": (url) => pathReply(url),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/tree": () => envelope(TREE),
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

async function renderPath(segments: string[], title: string) {
  const page = LearnPathPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({ path: segments }), searchParams: Promise.resolve({}) }));
  await screen.findByRole("heading", { level: 1, name: title });
}

/** 주제의 차례 목록(ol)의 줄들 — 첫 주제의 링크가 든 ol */
function topicRows(firstTopicName: string): HTMLElement[] {
  const list = screen.getByRole("link", { name: firstTopicName }).closest("ol");
  expect(list, "주제의 링크가 ol 안에 없다").not.toBeNull();
  return [...list!.querySelectorAll<HTMLElement>(":scope > li")];
}

describe("/learn/<경로 id> — 읽을 글(kind reading)의 상태 글자", () => {
  it("history 의 경로(/learn/history/java)를 backend 의 id 'history/java' 로 불러 그린다 — 줄마다 /wiki/<topic> 링크", async () => {
    await renderPath(["history", "java"], "java");
    const rows = topicRows("jdk-1.0");
    expect(rows).toHaveLength(4);
    expect(within(rows[3]).getByRole("link", { name: "java-8" })).toHaveAttribute("href", "/wiki/history/java/java-8");
  });

  it("읽음으로 끝낸 글(completed)은 '읽음' — '끝냄'이 아니다", async () => {
    await renderPath(["history", "java"], "java");
    const rows = topicRows("jdk-1.0");
    for (const row of rows.slice(0, 2)) {
      expect(row).toHaveTextContent("읽음");
      expect(row).not.toHaveTextContent("끝냄");
    }
  });

  it("아직 읽지 않은 글(not_started)은 '읽기 전' — '시작 전'이 아니다", async () => {
    await renderPath(["history", "java"], "java");
    const rows = topicRows("jdk-1.0");
    for (const row of rows.slice(2)) {
      expect(row).toHaveTextContent("읽기 전");
      expect(row).not.toHaveTextContent("시작 전");
      expect(row).not.toHaveTextContent("읽음");
    }
  });

  it("진행 막대는 읽음도 끝낸 수로 센다 — '4 가운데 2' · 다음 주제의 줄에 aria-current=\"step\"", async () => {
    await renderPath(["history", "java"], "java");
    expect(document.body).toHaveTextContent("4 가운데 2");
    expect(screen.getByRole("progressbar", { name: "java 진행" })).toHaveAttribute("aria-valuenow", "2");
    expect(topicRows("jdk-1.0")[2]).toHaveAttribute("aria-current", "step");
  });
});

describe("/learn/<경로 id> — 퀴즈 주제(kind quiz · kind 없음)는 지금처럼", () => {
  it("kind 가 quiz 인 답 — 끝냄 · 진행 중 (전체 가운데 맞은 수 맞음) · 시작 전 · 퀴즈 없음", async () => {
    pathReply = learningPathReply(networkPathData({
      topics: NETWORK_TOPICS.map((topic) => ({ ...topic, kind: "quiz" })) as unknown as LearningPathData["topics"],
    }));
    await renderPath(["cs", "network"], "network");
    const rows = topicRows("01-osi");
    expect(rows[0]).toHaveTextContent("끝냄");
    expect(rows[0]).not.toHaveTextContent("읽음");
    expect(rows[2]).toHaveTextContent("진행 중 (10 가운데 4 맞음)");
    expect(rows[3]).toHaveTextContent("시작 전");
    expect(rows[3]).not.toHaveTextContent("읽기 전");
    expect(rows[4]).toHaveTextContent("퀴즈 없음");
  });
});

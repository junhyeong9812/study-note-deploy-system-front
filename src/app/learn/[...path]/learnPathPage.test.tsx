// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { TreeData } from "@/shared/api/backend";
import {
  NETWORK_TOPICS, callsTo, envelope, learningPathReply, learningPathsData, networkPathData, stubSiteFetch,
  type SiteCall, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import LearnPathPage from "./page";

/*
 * ⑩ S4 조각 1(T2) — 쪽 `/learn/<경로 id>`(예 `/learn/cs/network`). 서버가 backend `GET /api/learning/path?id=<경로 id>` 를 쿠키와 함께 불러 그린다.
 * 고정하는 계약(TESTING-learning-path.md):
 * - 제목(h1) = 경로 이름 · "N 가운데 M" · progressbar(aria-label "<이름> 진행").
 * - 주제의 차례 목록 ol — 줄(li)마다 주제 이름의 링크(→ /wiki/<topic> · 상태와 무관하게 늘 링크) · 상태 글자:
 *   completed "끝냄" · in_progress "진행 중 (<questions_total> 가운데 <questions_correct> 맞음)" · not_started "시작 전" · no_quiz "퀴즈 없음".
 * - next_topic 의 줄(li)에 aria-current="step" — 그 줄 하나만.
 * - backend 가 404 면 notFound().
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn/cs/network",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const VISITOR_COOKIE = "study_visitor=VisitorTokenForPathPage01";
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] },
};

let pathReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  pathReply = learningPathReply();
  nextRequest.headers = new Headers({ cookie: VISITOR_COOKIE, "x-request-id": "trace-learn_path01" });
  ({ calls } = stubSiteFetch({
    "/api/learning/path": (url) => pathReply(url),
    "/api/learning/paths": () => envelope(learningPathsData()),
    "/api/tree": () => envelope(TREE),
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

function pathPage(segments: string[]): Promise<ReactElement> {
  const page = LearnPathPage as unknown as (props: unknown) => Promise<ReactElement>;
  return page({ params: Promise.resolve({ path: segments }), searchParams: Promise.resolve({}) });
}

async function renderNetworkPath() {
  render(await pathPage(["cs", "network"]));
  await screen.findByRole("heading", { level: 1, name: "network" });
}

/** 주제의 차례 목록(ol)과 그 줄들 — 첫 주제의 링크가 든 ol */
function topicRows(): { list: HTMLElement; rows: HTMLElement[] } {
  const firstLink = screen.getByRole("link", { name: NETWORK_TOPICS[0].name });
  const list = firstLink.closest("ol") as HTMLElement | null;
  expect(list, "주제의 링크가 ol 안에 없다").not.toBeNull();
  return { list: list!, rows: [...list!.querySelectorAll<HTMLElement>(":scope > li")] };
}

describe("/learn/<경로 id> — backend 호출", () => {
  it("경로 id(쪽 주소의 조각을 / 로 이은 것)로 backend 의 /api/learning/path?id= 를 쿠키 · 추적의 ID 와 함께 부른다", async () => {
    await renderNetworkPath();
    const pathCalls = callsTo(calls, "/api/learning/path");
    expect(pathCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of pathCalls) {
      expect(call.url.origin).not.toBe("http://front.test");
      expect(call.url.searchParams.get("id")).toBe("cs/network");
      expect(call.headers.get("cookie") ?? "").toContain(VISITOR_COOKIE);
      expect(call.headers.get("x-request-id")).toBe("trace-learn_path01");
    }
  });

  it("backend 가 404(설정에 없는 경로)면 notFound()", async () => {
    await expect(pathPage(["cs", "nowhere"])).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("/learn/<경로 id> — 제목 · 진행", () => {
  it("제목(h1)은 경로 이름이고 'N 가운데 M'과 진행 막대(aria-valuenow = 끝낸 수 · aria-valuemax = 전체 수)가 있다", async () => {
    await renderNetworkPath();
    expect(document.body).toHaveTextContent("5 가운데 2");
    const progressbar = screen.getByRole("progressbar", { name: "network 진행" });
    expect(progressbar).toHaveAttribute("aria-valuenow", "2");
    expect(progressbar).toHaveAttribute("aria-valuemax", "5");
  });
});

describe("/learn/<경로 id> — 주제의 차례 목록", () => {
  it("주제는 backend 가 준 차례대로 ol 의 줄(li) 하나씩이고 이름은 /wiki/<topic> 링크다", async () => {
    await renderNetworkPath();
    const { rows } = topicRows();
    expect(rows).toHaveLength(NETWORK_TOPICS.length);
    rows.forEach((row, index) => {
      const topic = NETWORK_TOPICS[index];
      expect(within(row).getByRole("link", { name: topic.name })).toHaveAttribute("href", `/wiki/${topic.topic}`);
    });
  });

  it("끝내지 않은 주제 뒤의 주제도 링크다 — 시작 전 · 퀴즈 없음의 주제도 잠그지 않는다", async () => {
    await renderNetworkPath();
    const { rows } = topicRows();
    expect(within(rows[3]).getByRole("link", { name: "04-udp" })).toHaveAttribute("href", "/wiki/cs/network/04-udp");
    expect(within(rows[4]).getByRole("link", { name: "05-dns" })).toHaveAttribute("href", "/wiki/cs/network/05-dns");
    for (const row of rows) expect(row.querySelector("[aria-disabled='true']")).toBeNull();
  });

  it("줄마다 상태 글자 — 끝냄 · 진행 중 (전체 가운데 맞은 수 맞음) · 시작 전 · 퀴즈 없음", async () => {
    await renderNetworkPath();
    const { rows } = topicRows();
    expect(rows[0]).toHaveTextContent("끝냄");
    expect(rows[1]).toHaveTextContent("끝냄");
    expect(rows[2]).toHaveTextContent("진행 중 (10 가운데 4 맞음)");
    expect(rows[3]).toHaveTextContent("시작 전");
    expect(rows[4]).toHaveTextContent("퀴즈 없음");
    expect(rows[0]).not.toHaveTextContent("진행 중");
    expect(rows[3]).not.toHaveTextContent("끝냄");
  });

  it("다음 주제(next_topic)의 줄에만 aria-current=\"step\"", async () => {
    await renderNetworkPath();
    const { list, rows } = topicRows();
    expect(rows[2]).toHaveAttribute("aria-current", "step");
    expect(list.querySelectorAll("[aria-current='step']")).toHaveLength(1);
  });

  it("모두 끝낸 경로(next_topic null)에는 aria-current 가 없다", async () => {
    const allDone = NETWORK_TOPICS.map((topic) => ({ ...topic, state: "completed" as const, questions_correct: topic.questions_total }));
    pathReply = learningPathReply(networkPathData({ next_topic: null, topics: allDone }));
    await renderNetworkPath();
    expect(topicRows().list.querySelectorAll("[aria-current]")).toHaveLength(0);
  });
});

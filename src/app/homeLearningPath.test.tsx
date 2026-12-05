// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { DocData, TreeData } from "@/shared/api/backend";
import { envelope, learningPathsData, rejection, stubSiteFetch, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import HomePage from "./page";

/*
 * ⑩ S4 조각 1(T2) — 홈의 "이어서 공부" 카드. 기존 내용(오늘 복습할 것 · README) 위에 링크 "이어서 공부: <주제 이름>"(→ /wiki/<resume.topic>)과
 * "학습 경로 전체 보기"(→ /learn). 경로를 가져오지 못하면 카드는 없고 홈의 나머지는 지금과 같다.
 * 경로를 서버가 부르든 브라우저가 부르든(/api/learning/paths) 같은 답을 준다 — 테스트는 어느 쪽인지 기대지 않는다.
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const README_TEXT = "첫 화면의 README 글";
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [{ name: "cs", path: "cs", prev: "", is_subject: false, docs: [], children: [] }],
  },
};
const README: DocData = { path: "README.md", topic: "", subject: "", doc_kind: "readme", form: "post", markdown: README_TEXT };

let learningPathsReply: SiteReply;

beforeEach(() => {
  learningPathsReply = () => envelope(learningPathsData());
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForHome01" });
  stubSiteFetch({
    "/api/tree": () => envelope(TREE),
    "/api/doc": () => envelope(README),
    "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
    "/api/learning/paths": (url) => learningPathsReply(url),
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

/** 브라우저의 호출이 끝날 틈 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("홈 — 이어서 공부 카드", () => {
  it("링크 '이어서 공부: <주제 이름>'(→ /wiki/<resume.topic>)과 '학습 경로 전체 보기'(→ /learn)가 README 보다 앞에 있다", async () => {
    render(await HomePage());
    const resume = await screen.findByRole("link", { name: "이어서 공부: 03-tcp" });
    expect(resume).toHaveAttribute("href", "/wiki/cs/network/03-tcp");
    expect(screen.getByRole("link", { name: "학습 경로 전체 보기" })).toHaveAttribute("href", "/learn");
    expect(resume.compareDocumentPosition(screen.getByText(README_TEXT)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["backend 의 503", () => rejection(503, "content_unavailable")],
    ["backend 에 닿지 못함", () => { throw new TypeError("fetch failed: connect ECONNREFUSED"); }],
  ] as const)("경로를 가져오지 못하면(%s) 카드가 없고 README · 사이드바는 그대로다", async (_label, reply) => {
    learningPathsReply = reply as SiteReply;
    render(await HomePage());
    await settle();
    expect(screen.queryByRole("link", { name: /^이어서 공부/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "학습 경로 전체 보기" })).toBeNull();
    expect(screen.getByText(README_TEXT)).toBeVisible();
    expect(screen.getByRole("complementary", { name: "문서 트리" })).toBeInTheDocument();
  });
});

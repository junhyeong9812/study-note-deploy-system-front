// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { BackendError, backendGet, type DocData, type TreeData } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import { TWO_TOPIC_ITEMS, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import HomePage from "./page";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-hometest0001" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const REVIEW_REGION_NAME = "오늘 복습할 것";
const README_TEXT = "첫 화면의 README 글";
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [{ name: "cs", path: "cs", prev: "", is_subject: false, docs: [], children: [] }],
  },
};

/** 서버가 backend 에 낸 경로(backendGet) */
let serverPaths: string[] = [];
/** 브라우저가 부른 front 의 경로 */
let browserPaths: string[] = [];
/** 브라우저의 `/api/quiz/review` 에 줄 답 — 함수면 그때 부른다 */
let reviewReply: () => Response | Promise<Response> = () => reviewResponse({ items: TWO_TOPIC_ITEMS });

async function fakeBackendGet(path: string): Promise<unknown> {
  serverPaths.push(path);
  if (path === "/api/tree") return TREE;
  if (path === `/api/doc?path=${encodeURIComponent("README.md")}`) {
    const readme: DocData = { path: "README.md", topic: "", subject: "", doc_kind: "readme", form: "post", markdown: README_TEXT };
    return readme;
  }
  throw new BackendError("not_found", 404);
}

beforeEach(() => {
  serverPaths = [];
  browserPaths = [];
  reviewReply = () => reviewResponse({ items: TWO_TOPIC_ITEMS });
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://front.test");
    browserPaths.push(url.pathname);
    if (url.pathname === "/api/quiz/review") return reviewReply();
    return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** 서버 컴포넌트를 만들되, 정한 시간 안에 끝나지 않으면 실패한다(복습 목록을 기다리느라 붙잡히는지) */
async function homePageWithin(milliseconds: number) {
  const timeout = new Promise<never>((_resolve, reject) =>
    setTimeout(() => reject(new Error(`첫 화면의 서버 렌더가 ${milliseconds}ms 안에 끝나지 않았다`)), milliseconds));
  return Promise.race([HomePage(), timeout]);
}

describe("첫 화면 — 오늘 복습할 것", () => {
  it("서버 렌더는 복습 목록을 부르지 않는다 — backend 에는 트리 · README · 학습 경로만 묻는다(복습처럼 방문자에 매인 것은 브라우저가 부른다)", async () => {
    render(await homePageWithin(1_000));
    expect([...serverPaths].sort()).toEqual([`/api/doc?path=${encodeURIComponent("README.md")}`, "/api/learning/paths", "/api/tree"]);
    await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    expect([...browserPaths].sort()).toEqual(["/api/account/me", "/api/learning/history", "/api/quiz/review", "/api/review/today"]);
  });

  it("복습 목록이 오래 걸려도 서버 렌더는 끝나고 첫 화면의 나머지(README · 사이드바)는 그대로 보인다", async () => {
    reviewReply = () => new Promise<Response>(() => { /* 끝나지 않는 응답 */ });
    render(await homePageWithin(1_000));
    expect(screen.getByText(README_TEXT)).toBeVisible();
    expect(screen.getByRole("complementary", { name: "문서 트리" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: REVIEW_REGION_NAME })?.textContent ?? "").not.toMatch(/없습니다/);
  });

  it("복습 목록이 있으면 첫 화면에 '오늘 복습할 것'이 README 보다 먼저 보인다", async () => {
    render(await HomePage());
    const region = await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    expect(within(region).getByRole("link", { name: /tcp-handshake/ })).toHaveAttribute("href", "/wiki/cs/network/tcp-handshake");
    const readme = screen.getByText(README_TEXT);
    expect(region.compareDocumentPosition(readme) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("복습 목록을 부르지 못해도(503) 첫 화면의 나머지는 그대로이고 복습 구역에만 '불러오지 못했습니다'", async () => {
    reviewReply = () => backendResponse(503, { success: false, error: { code: "backend_unreachable" } });
    render(await HomePage());
    const region = await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    expect(region).toHaveTextContent(/불러오지 못했습니다/);
    expect(screen.getByText(README_TEXT)).toBeVisible();
  });

  it("기록이 없는 새 방문자에게는 복습 구역이 없고 첫 화면의 나머지는 그대로다", async () => {
    reviewReply = () => reviewResponse({ progress: "none", items: [] });
    render(await HomePage());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([...browserPaths].sort()).toEqual(["/api/account/me", "/api/learning/history", "/api/quiz/review", "/api/review/today"]);
    expect(screen.queryByRole("region", { name: REVIEW_REGION_NAME })).toBeNull();
    expect(screen.getByText(README_TEXT)).toBeVisible();
  });
});

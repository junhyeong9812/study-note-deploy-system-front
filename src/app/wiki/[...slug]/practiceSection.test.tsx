// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { BackendError, backendGet, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * 주제 화면의 실습 영역(명세 ⑭ §24 "자리" · TESTING-practice.md "주제 화면") — 위키 쪽에 꽂힌 모습:
 * - cs 주제 화면은 그 주제 값으로 문제 목록을 부르고, 문제가 있으면 "실습" 영역이 퀴즈와 질문 칸 사이에 선다.
 * - 목록을 못 불러오거나 문제가 없으면 영역이 없고, 정리 · 퀴즈 · 질문 칸은 그대로다.
 * - cs 주제가 아닌 화면은 문제 목록을 부르지 않는다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-practice0001" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const KIND_BY_FILE_NAME: Record<string, string> = { "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme" };

function treeNode(path: string, fileNames: string[], options: { subject: boolean; children?: TreeNode[] }): TreeNode {
  const segments = path.split("/");
  return {
    name: path === "" ? "" : segments[segments.length - 1], path, prev: path === "" ? null : segments.slice(0, -1).join("/"),
    is_subject: options.subject, children: options.children ?? [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], { subject: false, children: [treeNode("cs/os", ["README.md"], { subject: false, children: [treeNode("cs/os/process", CHAPTER_FILES, { subject: true })] })] }),
      treeNode("languages", [], { subject: false, children: [treeNode("languages/basics", CHAPTER_FILES, { subject: true })] }),
    ],
  }),
};

async function fakeBackendGet(path: string): Promise<unknown> {
  if (path === "/api/tree") return TREE;
  const url = new URL(path, "http://backend.test");
  const docPath = url.searchParams.get("path") ?? "";
  if (url.pathname !== "/api/doc") throw new BackendError("not_found", 404);
  const segments = docPath.split("/");
  const document: DocData = {
    path: docPath, topic: segments[0], subject: segments[segments.length - 2] ?? segments[0],
    doc_kind: KIND_BY_FILE_NAME[segments[segments.length - 1]] ?? "post", form: "chapter", markdown: `${docPath} 의 글`,
  };
  return document;
}

const PROBLEM_PATH = "cs/os/process/practice/01-fork";
let practiceRequestUrls: URL[] = [];
let problemsReply: () => Response = () => backendResponse(200, { success: true, data: { topic: "cs/os/process", content_sha: "a".repeat(40), problems: [] } });

beforeEach(() => {
  practiceRequestUrls = [];
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(String(input), "http://front.test");
    if (url.pathname.startsWith("/api/practice/")) {
      practiceRequestUrls.push(url);
      if (url.pathname === "/api/practice/problems") return problemsReply();
      return backendResponse(403, { success: false, error: { code: "owner_only" } });
    }
    if (url.pathname === "/api/owner") return backendResponse(200, { success: true, data: { owner: false } });
    if (url.pathname.startsWith("/api/quiz/")) {
      return backendResponse(200, { success: true, data: {
        topic: "cs/os/process", content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: "none",
        questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
      } });
    }
    return backendResponse(200, { success: true, data: { messages: [] } });
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function renderWikiPage(path: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) }));
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("위키 화면 — cs 주제의 실습 영역", () => {
  it("문제가 있으면 '실습' 영역이 퀴즈와 질문 칸 사이에 서고, 문제마다 작업 화면으로 가는 링크가 있다", async () => {
    problemsReply = () => backendResponse(200, { success: true, data: {
      topic: "cs/os/process", content_sha: "a".repeat(40),
      problems: [{ path: PROBLEM_PATH, title: "fork 의 수 세기", language: "python", kind: "implementation", time_limit_seconds: 10 }],
    } });
    await renderWikiPage("cs/os/process");
    const practice = await screen.findByRole("region", { name: "실습" });
    expect(within(practice).getByRole("link", { name: "fork 의 수 세기" })).toHaveAttribute("href", `/practice/${PROBLEM_PATH}`);
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    const chat = screen.getByRole("region", { name: "문서에게 질문" });
    expect(quiz.compareDocumentPosition(practice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(practice.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(practiceRequestUrls.filter((url) => url.pathname === "/api/practice/problems").map((url) => url.searchParams.get("topic"))).toEqual(["cs/os/process"]);
  });

  it.each([
    ["문제가 없음", () => backendResponse(200, { success: true, data: { topic: "cs/os/process", content_sha: "a".repeat(40), problems: [] } })],
    ["목록을 못 불러옴(503)", () => backendResponse(503, { success: false, error: { code: "backend_unreachable" } })],
  ])("%s 이면 '실습' 영역이 없고 정리 · 퀴즈 · 질문 칸은 그대로다", async (_label, reply) => {
    problemsReply = reply;
    await renderWikiPage("cs/os/process");
    expect(await within(screen.getByRole("region", { name: "퀴즈" })).findByRole("textbox", { name: "답" })).toBeVisible();
    await settle();
    expect(screen.queryByRole("region", { name: "실습" })).toBeNull();
    expect(screen.getByRole("region", { name: "정리" })).toBeVisible();
    expect(within(screen.getByRole("region", { name: "문서에게 질문" })).getByRole("button", { name: "보내기" })).toBeVisible();
  });

  it("cs 주제가 아닌 화면은 문제 목록을 부르지 않는다", async () => {
    await renderWikiPage("languages/basics");
    await settle();
    expect(practiceRequestUrls).toEqual([]);
    expect(screen.queryByRole("region", { name: "실습" })).toBeNull();
  });
});

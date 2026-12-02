// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { BackendError, backendGet, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/**
 * 위키 화면 — `playground/` 아래의 주제 화면에도 `cs/` 주제와 같은 조건으로 퀴즈 진입(퀴즈 영역 · 그 주제 값의 질문 목록 요청)이 보인다.
 * 준비는 `page.test.tsx` 의 관례 그대로(가짜 backendGet · 가짜 fetch).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-pagetest0002" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

function treeNode(path: string, fileNames: string[], options: { subject: boolean; children?: TreeNode[] }): TreeNode {
  const segments = path.split("/");
  return {
    name: path === "" ? "" : segments[segments.length - 1], path,
    prev: path === "" ? null : segments.slice(0, -1).join("/"),
    is_subject: options.subject, children: options.children ?? [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md"];
const BISECT_TOPIC = "playground/python/python-data-structures/07-bisect";
const NUMBER_THEORY_TOPIC = "playground/cse/05-number-theory";
const LOOK_ALIKE_TOPIC = "playgroundx/cse/05-number-theory";

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], {
        subject: false,
        children: [treeNode("cs/os", ["README.md"], { subject: false, children: [treeNode("cs/os/process", CHAPTER_FILES, { subject: true })] })],
      }),
      treeNode("playground", ["README.md"], {
        subject: false,
        children: [
          treeNode("playground/python", [], {
            subject: false,
            children: [treeNode("playground/python/python-data-structures", [], {
              subject: false, children: [treeNode(BISECT_TOPIC, CHAPTER_FILES, { subject: true })],
            })],
          }),
          treeNode("playground/cse", ["README.md"], { subject: false, children: [treeNode(NUMBER_THEORY_TOPIC, CHAPTER_FILES, { subject: true })] }),
        ],
      }),
      treeNode("playgroundx", [], {
        subject: false,
        children: [treeNode("playgroundx/cse", [], { subject: false, children: [treeNode(LOOK_ALIKE_TOPIC, CHAPTER_FILES, { subject: true })] })],
      }),
    ],
  }),
};

function chapterMarkdown(topic: string): Record<string, string> {
  return {
    [`${topic}/1-question.md`]: `## 질문\n\n1. 질문 글: ${topic} 의 질문`,
    [`${topic}/2-summary.md`]: `## 정리\n\n정리 글: ${topic} 의 정리`,
    [`${topic}/3-answer.md`]: `## 정답\n\n### 1. 답\n\n정답 글: ${topic} 의 정답`,
    [`${topic}/metadata.md`]: "메타 글",
  };
}

const MARKDOWN_BY_PATH: Record<string, string> = {
  "cs/README.md": "cs 폴더의 README 글",
  "cs/os/README.md": "운영체제 폴더의 README 글",
  "playground/README.md": "playground 폴더의 README 글",
  "playground/cse/README.md": "cse 폴더의 README 글",
  ...chapterMarkdown("cs/os/process"),
  ...chapterMarkdown(BISECT_TOPIC),
  ...chapterMarkdown(NUMBER_THEORY_TOPIC),
  ...chapterMarkdown(LOOK_ALIKE_TOPIC),
};

let requestedDocPaths: string[] = [];
let quizRequestUrls: URL[] = [];

function quizQuestionsResponse(topic: string): Response {
  return backendResponse(200, { success: true, data: {
    topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문: bisect_left 와 bisect_right 는 무엇이 다른가?", hash: "e".repeat(64), status: null }],
  } });
}

async function fakeBackendGet(path: string): Promise<unknown> {
  if (path === "/api/tree") return TREE;
  const url = new URL(path, "http://backend.test");
  if (url.pathname !== "/api/doc") throw new BackendError("not_found", 404);
  const docPath = url.searchParams.get("path") ?? "";
  requestedDocPaths.push(docPath);
  const markdown = MARKDOWN_BY_PATH[docPath];
  if (markdown === undefined) throw new BackendError("not_found", 404);
  const segments = docPath.split("/");
  const document: DocData = {
    path: docPath, topic: segments[0], subject: segments[segments.length - 2] ?? segments[0],
    doc_kind: KIND_BY_FILE_NAME[segments[segments.length - 1]] ?? "post", form: "chapter", markdown,
  };
  return document;
}

beforeEach(() => {
  requestedDocPaths = [];
  quizRequestUrls = [];
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(String(input), "http://front.test");
    if (url.pathname.startsWith("/api/quiz/")) {
      quizRequestUrls.push(url);
      return quizQuestionsResponse(url.searchParams.get("topic") ?? "");
    }
    return { ok: true, json: async () => ({ success: true, data: { messages: [] } }) };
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
  const page = await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) });
  return render(page);
}

describe("위키 화면 — playground 주제의 퀴즈", () => {
  it.each([BISECT_TOPIC, NUMBER_THEORY_TOPIC])("playground 주제(%s) 화면의 퀴즈 영역에 퀴즈가 그려지고 그 주제 값으로 질문 목록을 부른다", async (topic) => {
    await renderWikiPage(topic);
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    expect(await within(quiz).findByRole("textbox", { name: "답" })).toBeVisible();
    expect(within(quiz).getByText(/퀴즈 질문: bisect_left 와 bisect_right/)).toBeVisible();
    expect(quizRequestUrls.map((url) => [url.pathname, url.searchParams.get("topic")])).toEqual([["/api/quiz/questions", topic]]);
  });

  it("playground 주제 화면도 정리 문서만 가져오고 DOM 에 질문 · 정답 글이 없다", async () => {
    await renderWikiPage(BISECT_TOPIC);
    expect(requestedDocPaths).toEqual([`${BISECT_TOPIC}/2-summary.md`]);
    const pageText = document.body.textContent ?? "";
    expect(pageText).toContain(`정리 글: ${BISECT_TOPIC} 의 정리`);
    expect(pageText).not.toContain(`정답 글: ${BISECT_TOPIC} 의 정답`);
    expect(pageText).not.toContain(`질문 글: ${BISECT_TOPIC} 의 질문`);
  });

  it("cs 주제 화면의 퀴즈는 그대로다", async () => {
    await renderWikiPage("cs/os/process");
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    expect(await within(quiz).findByRole("textbox", { name: "답" })).toBeVisible();
    expect(quizRequestUrls.map((url) => url.searchParams.get("topic"))).toEqual(["cs/os/process"]);
  });

  it.each(["playground", "playground/cse", LOOK_ALIKE_TOPIC])("퀴즈의 주제가 아닌 화면(%s)에서는 퀴즈 영역도 /api/quiz/ 요청도 없다", async (path) => {
    await renderWikiPage(path);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(quizRequestUrls).toEqual([]);
  });
});

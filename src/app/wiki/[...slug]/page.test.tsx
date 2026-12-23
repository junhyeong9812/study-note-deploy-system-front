// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BackendError, backendGet, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-pagetest0001" };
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
const LANGUAGE_TOPIC = "languages/java/syntax/39-collections-map";
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], {
        subject: false,
        children: [
          treeNode("cs/os", ["README.md"], { subject: false, children: [treeNode("cs/os/process", CHAPTER_FILES, { subject: true })] }),
          treeNode("cs/gc-tuning", ["gc-tuning.md"], { subject: true }),
        ],
      }),
      treeNode("reference", [], { subject: false, children: [treeNode("reference/basics", CHAPTER_FILES, { subject: true })] }),
      treeNode("languages", [], { subject: false, children: [treeNode("languages/java", [], { subject: false, children: [
        treeNode("languages/java/syntax", [], { subject: false, children: [treeNode(LANGUAGE_TOPIC, CHAPTER_FILES, { subject: true })] }),
      ] })] }),
      treeNode("csharp", [], { subject: false, children: [treeNode("csharp/linq", CHAPTER_FILES, { subject: true })] }),
    ],
  }),
};

/** 문서마다 그 문서에만 있는 글 — 화면에 실렸는지 글로 본다 */
const MARKDOWN_BY_PATH: Record<string, string> = {
  "cs/README.md": "cs 폴더의 README 글",
  "cs/os/README.md": "운영체제 폴더의 README 글",
  "cs/os/process/1-question.md": "## 질문\n\n1. 질문 글: 프로세스와 스레드는 무엇이 다른가?",
  "cs/os/process/2-summary.md": "## 프로세스란\n\n정리 글: 실행 중인 프로그램이 프로세스다.",
  "cs/os/process/3-answer.md": "## 정답\n\n### 1. 차이\n\n정답 글: 프로세스는 자원을 갖는 단위다.",
  "cs/os/process/metadata.md": "메타 글: 출처",
  "cs/gc-tuning/gc-tuning.md": "단일 기록 글: GC 튜닝",
  "reference/basics/1-question.md": "참고 질문 글",
  "reference/basics/2-summary.md": "참고 정리 글",
  "reference/basics/3-answer.md": "참고 정답 글",
  "reference/basics/metadata.md": "참고 메타 글",
  [`${LANGUAGE_TOPIC}/1-question.md`]: "언어 질문 글",
  [`${LANGUAGE_TOPIC}/2-summary.md`]: "언어 정리 글",
  [`${LANGUAGE_TOPIC}/3-answer.md`]: "언어 정답 글",
  "csharp/linq/1-question.md": "링크 질문 글",
  "csharp/linq/2-summary.md": "링크 정리 글",
  "csharp/linq/3-answer.md": "링크 정답 글",
  "csharp/linq/metadata.md": "링크 메타 글",
};

/** 서버가 backend 에 낸 `/api/doc?path=` 요청의 문서 경로 */
let requestedDocPaths: string[] = [];
let chatHistoryDocPaths: string[] = [];
/** 브라우저가 부른 front 의 `/api/quiz/…` 주소 */
let quizRequestUrls: URL[] = [];

/** 퀴즈의 질문 목록 응답 — 그 주제의 질문 하나(질문 문서의 글과 다르다) */
function quizQuestionsResponse(topic: string): Response {
  return backendResponse(200, { success: true, data: {
    topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문: 문맥 교환은 언제 일어나는가?", hash: "e".repeat(64), status: null }],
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
  chatHistoryDocPaths = [];
  quizRequestUrls = [];
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(String(input), "http://front.test");
    if (url.pathname === "/api/chat/history") chatHistoryDocPaths.push(url.searchParams.get("doc_path") ?? "");
    if (url.pathname.startsWith("/api/quiz/")) {
      quizRequestUrls.push(url);
      return quizQuestionsResponse(url.searchParams.get("topic") ?? "");
    }
    return { ok: true, json: async () => ({ success: true, data: { messages: [] } }) };
  }));
  // 큰 화면(데스크톱) — LayoutShell 이 화면 폭을 읽는다
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

// jsdom 에는 요소의 scrollTo 가 없다 — 채팅 패널이 새 말에 맞춰 내려 보내는 데 쓴다(배치와 무관)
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

describe("위키 화면 — cs 주제는 새 배치", () => {
  it("cs 주제의 화면을 만들 때 서버는 정리 문서만 가져온다 — 질문 · 정답 문서를 가져오지 않는다", async () => {
    await renderWikiPage("cs/os/process");
    expect(requestedDocPaths).toEqual(["cs/os/process/2-summary.md"]);
  });

  it("cs 주제 화면의 DOM 에는 정답 글도 질문 글도 없다(숨긴 채로도)", async () => {
    await renderWikiPage("cs/os/process");
    const pageText = document.body.textContent ?? "";
    expect(pageText).toContain("정리 글: 실행 중인 프로그램이 프로세스다.");
    expect(pageText).not.toContain("정답 글: 프로세스는 자원을 갖는 단위다.");
    expect(pageText).not.toContain("질문 글: 프로세스와 스레드는 무엇이 다른가?");
    expect(screen.queryByRole("button", { name: "3 · 정답", hidden: true })).toBeNull();
  });

  it("cs 주제 화면에 정리 · 퀴즈 · 문서에게 질문의 영역이 이 순서로 있다", async () => {
    await renderWikiPage("cs/os/process");
    const summary = screen.getByRole("region", { name: "정리" });
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    const chat = screen.getByRole("region", { name: "문서에게 질문" });
    expect(within(summary).getByText("정리 글: 실행 중인 프로그램이 프로세스다.")).toBeVisible();
    expect(summary.compareDocumentPosition(quiz) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(quiz.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("cs 주제 화면의 채팅은 새 배치 안의 하나뿐이고 정리 문서를 대상으로 한다", async () => {
    await renderWikiPage("cs/os/process");
    const chat = screen.getByRole("region", { name: "문서에게 질문" });
    expect(screen.getAllByRole("button", { name: "보내기", hidden: true })).toHaveLength(1);
    expect(within(chat).getByRole("button", { name: "보내기" })).toBeVisible();
    // 오른쪽 채팅 aside(LayoutShell)는 닫힌 채로도 두지 않는다 — 열면 채팅이 둘이 된다
    expect(screen.queryByRole("complementary", { name: "문서 질문 챗", hidden: true })).toBeNull();
    expect(chatHistoryDocPaths).toEqual(["cs/os/process/2-summary.md"]);
  });
});

describe("위키 화면 — cs 주제의 퀴즈", () => {
  it("cs 주제 화면의 퀴즈 영역에 퀴즈가 그려진다 — 그 주제 값으로 질문 목록을 부르고, 자리 글은 없다", async () => {
    await renderWikiPage("cs/os/process");
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    expect(await within(quiz).findByRole("textbox", { name: "답" })).toBeVisible();
    expect(within(quiz).getByText(/퀴즈 질문: 문맥 교환은 언제 일어나는가/)).toBeVisible();
    expect(within(quiz).getByRole("button", { name: "답 내기" })).toBeVisible();
    expect(quizRequestUrls.map((url) => [url.pathname, url.searchParams.get("topic")])).toEqual([
      ["/api/quiz/questions", "cs/os/process"],
    ]);
    expect(document.body.textContent).not.toContain("퀴즈를 준비하고 있습니다.");
  });

  it.each(["reference/basics", "csharp/linq", "cs/os", "cs/gc-tuning"])("cs 주제가 아닌 화면(%s)에서는 /api/quiz/ 요청이 나가지 않는다", async (path) => {
    await renderWikiPage(path);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(quizRequestUrls).toEqual([]);
  });
});

describe("위키 화면 — 언어 주제(languages/)도 cs 주제와 같은 퀴즈 화면", () => {
  it("답을 내기 전에는 정답이 없다 — 정리 문서만 가져오고, 정답 탭 · 정답 글 · 질문 글이 DOM 에 없고, 그 주제 값으로 질문 목록만 부른다", async () => {
    await renderWikiPage(LANGUAGE_TOPIC);
    const quiz = screen.getByRole("region", { name: "퀴즈" });
    expect(await within(quiz).findByRole("textbox", { name: "답" })).toBeVisible();
    expect(requestedDocPaths).toEqual([`${LANGUAGE_TOPIC}/2-summary.md`]);
    expect(quizRequestUrls.map((url) => [url.pathname, url.searchParams.get("topic")])).toEqual([["/api/quiz/questions", LANGUAGE_TOPIC]]);
    const pageText = document.body.textContent ?? "";
    expect(pageText).toContain("언어 정리 글");
    expect(pageText).not.toContain("언어 정답 글");
    expect(pageText).not.toContain("언어 질문 글");
    expect(screen.queryByRole("button", { name: "3 · 정답", hidden: true })).toBeNull();
  });
});

describe("위키 화면 — 다른 화면은 그대로", () => {
  it("cs 가 아닌 묶음 주제는 질문 · 정리 · 정답 세 탭이고, 셋을 가져오며, 채팅은 오른쪽 aside 하나다", async () => {
    const user = userEvent.setup();
    await renderWikiPage("reference/basics");
    expect([...requestedDocPaths].sort()).toEqual([
      "reference/basics/1-question.md", "reference/basics/2-summary.md", "reference/basics/3-answer.md",
    ]);
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "3 · 정답" }));
    expect(screen.getByText("참고 정답 글")).toBeVisible();

    const chatAside = screen.getByRole("complementary", { name: "문서 질문 챗" });
    expect(within(chatAside).getByRole("button", { name: "보내기" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: "보내기", hidden: true })).toHaveLength(1);
    expect(chatHistoryDocPaths).toEqual(["reference/basics/2-summary.md"]);
  });

  it("csharp 의 묶음 주제는 cs 주제가 아니다 — 정답 탭이 있는 지금 화면이다", async () => {
    await renderWikiPage("csharp/linq");
    expect(screen.getByRole("button", { name: "3 · 정답" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(requestedDocPaths).toContain("csharp/linq/3-answer.md");
  });

  it("cs 아래의 폴더는 README 를 그리는 지금 화면이다", async () => {
    await renderWikiPage("cs/os");
    expect(requestedDocPaths).toEqual(["cs/os/README.md"]);
    expect(screen.getByText("운영체제 폴더의 README 글")).toBeVisible();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(screen.queryByRole("button", { name: "3 · 정답" })).toBeNull();
  });

  it("cs 아래의 단일 문서 주제는 그 문서만 그리는 지금 화면(리더)이다", async () => {
    await renderWikiPage("cs/gc-tuning");
    expect(requestedDocPaths).toEqual(["cs/gc-tuning/gc-tuning.md"]);
    expect(screen.getByText("단일 기록 글: GC 튜닝")).toBeVisible();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
  });
});

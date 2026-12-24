// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import {
  envelope, learningPathReply, learningPathsData, rejection, stubSiteFetch, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import WikiPage from "./page";

/*
 * ⑩ S4 조각 1(T2) — cs 주제 화면(`/wiki/<cs 주제>`)의 경로 줄. 주제가 설정된 경로에 속하면 제목 아래에 nav(이름 "학습 경로") 한 줄:
 * "<경로 이름> 경로의 N 번째 (전체 M)" · 링크 "다음 주제: <이름>"(그 경로의 차례에서 바로 다음 주제 — 마지막이면 없음) · 링크 "경로 보기"(→ /learn/<경로 id>).
 * 경로 조회에 실패하거나 경로 밖의 주제(옛 컬렉션 · 설정에 없는 경로(404)의 주제 · 경로의 주제 목록에 없는 주제)면 이 줄이 없고 나머지는 지금과 같다.
 * 경로를 서버가 부르든 브라우저가 부르든 같은 답을 준다 — 테스트는 어느 쪽인지 기대지 않는다.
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
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const KIND_BY_FILE_NAME: Record<string, string> = { "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer" };

function chapterTopic(path: string): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: CHAPTER_FILES.map((fileName) => ({ path: `${path}/${fileName}`, doc_kind: KIND_BY_FILE_NAME[fileName], form: "chapter" })),
  };
}

function folder(path: string, children: TreeNode[]): TreeNode {
  const segments = path.split("/");
  return { name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: false, docs: [], children };
}

const LANGUAGE_TOPICS = ["01-variables", "02-operators"].map((name) => `languages/java/syntax/${name}`);

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [
      folder("cs", [
        folder("cs/network", ["01-osi", "02-ip", "03-tcp", "04-udp", "05-dns", "99-extra"].map((name) => chapterTopic(`cs/network/${name}`))),
        folder("cs/foundations", [chapterTopic("cs/foundations/old-topic")]),
      ]),
      folder("languages", [folder("languages/java", [folder("languages/java/syntax", LANGUAGE_TOPICS.map(chapterTopic))])]),
      folder("playground", [folder("playground/java", [chapterTopic("playground/java/01-basics")])]),
    ],
  },
};

function summaryDoc(url: URL): Response {
  const docPath = url.searchParams.get("path") ?? "";
  if (!docPath.endsWith("/2-summary.md")) return rejection(404, "not_found");
  const document: DocData = { path: docPath, topic: "cs", subject: docPath.split("/").slice(-2)[0], doc_kind: "summary", form: "chapter", markdown: `정리 글: ${docPath}` };
  return envelope(document);
}

function quizQuestions(url: URL): Response {
  return backendResponse(200, { success: true, data: {
    topic: url.searchParams.get("topic"), content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
  } });
}

let pathReply: SiteReply;
let pathsReply: SiteReply;

beforeEach(() => {
  pathReply = learningPathReply();
  pathsReply = () => envelope(learningPathsData());
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForTopic01" });
  stubSiteFetch({
    "/api/tree": () => envelope(TREE),
    "/api/doc": summaryDoc,
    "/api/learning/path": (url) => pathReply(url),
    "/api/learning/paths": (url) => pathsReply(url),
    "/api/quiz/questions": quizQuestions,
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

// jsdom 에는 요소의 scrollTo 가 없다 — 채팅 패널이 쓴다
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function renderTopic(path: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) }));
}

/** 경로 줄이 없음을 보기 전에 — 퀴즈가 그려지고(브라우저의 호출이 돈 뒤) 조금 더 기다린다 */
async function settleTopicPage() {
  await within(screen.getByRole("region", { name: "퀴즈" })).findByRole("textbox", { name: "답" });
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("cs 주제 화면 — 경로 줄", () => {
  it("경로에 속한 주제면 제목 아래 nav '학습 경로'에 '<경로 이름> 경로의 N 번째 (전체 M)' · '다음 주제' · '경로 보기'", async () => {
    await renderTopic("cs/network/03-tcp");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("network 경로의 3 번째 (전체 5)");
    expect(within(line).getByRole("link", { name: "다음 주제: 04-udp" })).toHaveAttribute("href", "/wiki/cs/network/04-udp");
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/cs/network");
    const title = screen.getByRole("heading", { level: 1, name: "03-tcp" });
    expect(title.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("다음 주제는 진행과 무관하게 차례의 바로 다음이다 — 끝낸 첫 주제의 다음은 02-ip", async () => {
    await renderTopic("cs/network/01-osi");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("network 경로의 1 번째 (전체 5)");
    expect(within(line).getByRole("link", { name: "다음 주제: 02-ip" })).toHaveAttribute("href", "/wiki/cs/network/02-ip");
  });

  it("경로의 마지막 주제에는 '다음 주제' 링크가 없고 '경로 보기'는 있다", async () => {
    await renderTopic("cs/network/05-dns");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("network 경로의 5 번째 (전체 5)");
    expect(within(line).queryByRole("link", { name: /다음 주제/ })).toBeNull();
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/cs/network");
  });
});

describe("언어 주제 화면 — 경로 줄", () => {
  it("경로는 앞 두 마디(languages/java)로 묻고, 경로의 이름 · 자리 · 다음 주제 · 경로 보기를 보인다", async () => {
    pathReply = (url) => (url.searchParams.get("id") === "languages/java" ? envelope({
      id: "languages/java", name: "Java 문법", progress: "none", content_sha: "d".repeat(40), next_topic: null,
      topics: LANGUAGE_TOPICS.map((topic) => ({
        topic, name: topic.split("/").slice(2).join("/"), kind: "quiz", state: "not_started", questions_total: 3, questions_answered: 0, questions_correct: 0,
      })),
    }) : rejection(404, "not_found"));
    await renderTopic(LANGUAGE_TOPICS[0]);
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("Java 문법 경로의 1 번째 (전체 2)");
    expect(within(line).getByRole("link", { name: "다음 주제: syntax/02-operators" })).toHaveAttribute("href", `/wiki/${LANGUAGE_TOPICS[1]}`);
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/languages/java");
  });
});

describe("cs 주제 화면 — 경로 줄이 없는 때(나머지는 지금과 같다)", () => {
  it.each([
    ["옛 컬렉션의 주제(설정에 없는 폴더)", "cs/foundations/old-topic"],
    ["설정에 없는 경로(404)의 주제", "playground/java/01-basics"],
    ["경로의 주제 목록에 없는 주제", "cs/network/99-extra"],
  ])("%s 에는 경로 줄이 없다", async (_label, path) => {
    await renderTopic(path);
    await settleTopicPage();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.getByRole("region", { name: "정리" })).toHaveTextContent(`정리 글: ${path}/2-summary.md`);
  });

  it.each([
    ["backend 의 503", () => rejection(503, "content_unavailable")],
    ["backend 에 닿지 못함", () => { throw new TypeError("fetch failed: connect ECONNREFUSED"); }],
  ] as const)("경로 조회가 실패하면(%s) 경로 줄이 없고 정리 · 퀴즈는 그대로다", async (_label, reply) => {
    pathReply = reply as SiteReply;
    pathsReply = reply as SiteReply;
    await renderTopic("cs/network/03-tcp");
    await settleTopicPage();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.getByRole("region", { name: "정리" })).toHaveTextContent("정리 글: cs/network/03-tcp/2-summary.md");
  });
});

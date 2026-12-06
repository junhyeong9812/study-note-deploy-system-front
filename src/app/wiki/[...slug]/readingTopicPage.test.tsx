// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { TEST_FRONT_ORIGIN, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * ⑩ S4 조각 2(T4) — 경로 줄의 일반화와 history 의 편 화면의 "다 읽음" 단추.
 * - 경로 줄: 주제 경로의 앞 두 마디가 경로 id(`cs/<영역>` · `history/<주제>` · `playground/<갈래>`). history 의 편 화면(단일 글의 분할 리더)과
 *   playground 의 주제 화면(퀴즈 주제)에도 nav(이름 "학습 경로") — "<경로 이름> 경로의 N 번째 (전체 M)" · "다음 주제: <이름>" · "경로 보기".
 *   조회 실패 · 경로 밖이면 없다(쿠키 없이 부른다 — 조각 1 과 같은 규칙).
 * - "다 읽음" 단추(history 의 편 — 그 편이 경로의 reading 주제일 때만): 분할 리더의 왼쪽(처음) 창의 글 끝에 button(이름 "다 읽음" · aria-pressed).
 *   처음 상태는 브라우저가 부른 `/api/learning/path?id=<경로 id>` 의 그 주제의 state(서버 렌더에는 방문자의 상태가 없다 — 눌리지 않은 모습으로 그린 뒤 맞춘다).
 *   누르면 `POST /api/learning/reading` 본문 {"topic", "read": true}(content-type application/json) → 200 이면 aria-pressed="true" 와 "다음 편: <이름>" 링크
 *   (마지막 편이면 "경로를 다 읽었습니다"와 "경로 보기" 링크). 다시 누르면 read:false. 요청하는 동안 disabled.
 *   실패(4xx · 5xx · 닿지 못함)면 상태를 되돌리고 role="status" "기록하지 못했습니다. 다시 눌러 주세요." · 429 면 "잠시 뒤 다시 눌러 주세요."
 *   저장하면(200) 머리띠의 기록(`/api/learning/history`)을 다시 부른다.
 *   퀴즈 주제(cs · playground)의 화면 · 링크로 연 오른쪽 창에는 없다. 경로 조회가 실패하면 그리지 않는다.
 * 계약: 명세 끝의 "조각 2 의 계약"(T4) · TESTING-learning-path.md 의 "조각 2" 절.
 * 화면의 내부(컴포넌트 이름)에는 기대지 않는다 — 쪽을 그려 DOM 과 요청(서버의 호출 · 브라우저의 호출)만 본다.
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

// jsdom 에는 요소의 scrollTo 가 없다 — 채팅 패널이 쓴다
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const READ_BUTTON_NAME = "다 읽음";
const FAILED_TEXT = "기록하지 못했습니다. 다시 눌러 주세요.";
const RATE_LIMITED_TEXT = "잠시 뒤 다시 눌러 주세요.";
const VISITOR_COOKIE = "study_visitor=VisitorTokenForReading02";

// ---- 트리 ----
const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const KIND_BY_FILE_NAME: Record<string, string> = { "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer" };

function chapterTopic(path: string): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: CHAPTER_FILES.map((fileName) => ({ path: `${path}/${fileName}`, doc_kind: KIND_BY_FILE_NAME[fileName], form: "chapter" })),
  };
}

/** history 의 편 — 폴더 하나에 post.md 하나(퀴즈 없음) */
function postTopic(path: string): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: [{ path: `${path}/post.md`, doc_kind: "post", form: "post" }],
  };
}

function folder(path: string, children: TreeNode[]): TreeNode {
  const segments = path.split("/");
  return { name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: false, docs: [], children };
}

const JAVA_POSTS = ["java-8", "java-9", "java-26", "java-99-extra"];
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [
      folder("cs", [folder("cs/network", ["03-tcp", "04-udp"].map((name) => chapterTopic(`cs/network/${name}`)))]),
      folder("history", [folder("history/java", JAVA_POSTS.map((name) => postTopic(`history/java/${name}`)))]),
      folder("playground", [folder("playground/java", ["01-basics", "02-loops"].map((name) => chapterTopic(`playground/java/${name}`)))]),
    ],
  },
};

// ---- 글 ----
const POST_MARKDOWN: Record<string, string> = {
  "history/java/java-8/post.md": "# Java 8\n\n람다와 스트림.\n\n[Java 9 편으로](../java-9/post.md)",
  "history/java/java-9/post.md": "# Java 9\n\n모듈 시스템.",
  "history/java/java-26/post.md": "# Java 26\n\n가장 나중의 판.",
  "history/java/java-99-extra/post.md": "# 덧붙인 글\n\n경로의 목록에 없는 글.",
};

function docReply(call: BackendCall): Response {
  const docPath = call.url.searchParams.get("path") ?? "";
  const markdown = POST_MARKDOWN[docPath] ?? (docPath.endsWith("/2-summary.md") ? `정리 글: ${docPath}` : null);
  if (markdown === null) return backendResponse(404, { success: false, error: { code: "not_found" } });
  const document: DocData = {
    path: docPath, topic: docPath.split("/")[0], subject: docPath.split("/").slice(-2)[0],
    doc_kind: docPath.endsWith("post.md") ? "post" : "summary", form: docPath.endsWith("post.md") ? "post" : "chapter", markdown,
  };
  return backendResponse(200, { success: true, data: document });
}

// ---- 경로 ----
type TopicState = "completed" | "in_progress" | "not_started" | "no_quiz";
const readingTopic = (name: string, state: TopicState = "not_started", kind = "reading") => ({
  topic: `history/java/${name}`, name, kind, state, questions_total: 0, questions_answered: 0, questions_correct: 0,
});

/** history/java 의 차례 — java-8 → java-9 → java-26(마지막) · java-99-extra 는 목록에 없다 */
function javaHistoryPath(java8State: TopicState = "not_started", java8Kind = "reading") {
  return {
    id: "history/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
    next_topic: { topic: "history/java/java-8", name: "java-8" },
    topics: [readingTopic("java-8", java8State, java8Kind), readingTopic("java-9"), readingTopic("java-26")],
  };
}

const quizTopic = (path: string) => ({
  topic: path, name: path.split("/").pop(), kind: "quiz", state: "not_started", questions_total: 3, questions_answered: 0, questions_correct: 0,
});
const PLAYGROUND_JAVA_PATH = {
  id: "playground/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
  next_topic: { topic: "playground/java/01-basics", name: "01-basics" },
  topics: [quizTopic("playground/java/01-basics"), quizTopic("playground/java/02-loops")],
};
const NETWORK_PATH = {
  id: "cs/network", name: "network", progress: "loaded", content_sha: "d".repeat(40),
  next_topic: { topic: "cs/network/03-tcp", name: "03-tcp" },
  topics: [quizTopic("cs/network/03-tcp"), quizTopic("cs/network/04-udp")],
};

const envelopeOf = (data: unknown) => backendResponse(200, { success: true, data });
const rejectionOf = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });
const isBrowserCall = (call: BackendCall) => call.url.origin === TEST_FRONT_ORIGIN;

type Reply = (call: BackendCall) => Response | Promise<Response>;

/** 서버의 경로 조회(쿠키 없음 — 방문자의 상태가 없다)와 브라우저의 경로 조회(방문자의 쿠키 — 그 방문자의 상태)를 가른다 */
let serverPathReply: Reply;
let browserPathReply: Reply;
let readingReply: Reply;
let calls: BackendCall[];

function pathById(byId: Record<string, unknown>): Reply {
  return (call) => {
    const data = byId[call.url.searchParams.get("id") ?? ""];
    return data === undefined ? rejectionOf(404, "not_found") : envelopeOf(data);
  };
}

const HISTORY_DATA = {
  progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
  current_path: { id: "history/java", name: "java", topics_total: 3, topics_completed: 0 },
  days: [{ date: "2026-12-05", answered: 2, correct: 1, read: 0, topics: [{ topic: "cs/network/03-tcp", name: "03-tcp", answered: 2, correct: 1 }], completed: [] }],
};

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: VISITOR_COOKIE });
  serverPathReply = pathById({ "history/java": javaHistoryPath(), "playground/java": PLAYGROUND_JAVA_PATH, "cs/network": NETWORK_PATH });
  browserPathReply = serverPathReply;
  readingReply = (call) => {
    const body = JSON.parse(call.body) as { topic: string; read: boolean };
    return envelopeOf({ topic: body.topic, read: body.read, marked_at: "2026-12-06T15:30:00+09:00" });
  };
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/tree": return envelopeOf(TREE);
      case "/api/doc": return docReply(call);
      case "/api/learning/path": return isBrowserCall(call) ? browserPathReply(call) : serverPathReply(call);
      case "/api/learning/reading": return call.method === "POST" ? readingReply(call) : rejectionOf(405, "method_not_allowed");
      case "/api/learning/history": return envelopeOf(HISTORY_DATA);
      case "/api/quiz/questions": return envelopeOf({
        topic: call.url.searchParams.get("topic"), content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null,
        unavailable_numbers: [], progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
      });
      case "/api/chat/history": return envelopeOf({ messages: [] });
      case "/api/owner": return envelopeOf({ owner: false });
      default: return rejectionOf(404, "not_found");
    }
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function renderPage(path: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) }));
}

/** history 의 편을 그리고 글이 보이기를 기다린다 */
async function renderPost(name: string, heading: string) {
  await renderPage(`history/java/${name}`);
  await screen.findByRole("heading", { name: heading });
}

/** 브라우저의 호출이 돌고 그 결과가 그려질 틈 */
async function settle(milliseconds = 60) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, milliseconds)); });
}

const callsOf = (pathname: string, method?: string) =>
  calls.filter((call) => call.url.pathname === pathname && (method === undefined || call.method === method));
const browserPathCalls = () => callsOf("/api/learning/path").filter(isBrowserCall);
const readingPosts = () => callsOf("/api/learning/reading", "POST");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settleWith) => { resolve = settleWith; });
  return { promise, resolve };
}

/** 단추가 브라우저의 상태 조회를 마친 뒤의 모습 */
async function readButtonAfterLoad(): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: READ_BUTTON_NAME });
  await waitFor(() => expect(browserPathCalls().length).toBeGreaterThanOrEqual(1));
  await settle();
  return button;
}

async function expectStatusText(text: string) {
  await waitFor(() => {
    const texts = screen.queryAllByRole("status").map((status) => status.textContent ?? "");
    expect(texts.some((statusText) => statusText.includes(text)), `role="status" 가운데 '${text}' 가 없다 — ${JSON.stringify(texts)}`).toBe(true);
  });
}

describe("경로 줄의 일반화 — history 의 편 화면", () => {
  it("history 의 편에 nav '학습 경로' — 'java 경로의 1 번째 (전체 3)' · '다음 주제: java-9' · '경로 보기'(→ /learn/history/java)", async () => {
    await renderPost("java-8", "Java 8");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("java 경로의 1 번째 (전체 3)");
    expect(within(line).getByRole("link", { name: "다음 주제: java-9" })).toHaveAttribute("href", "/wiki/history/java/java-9");
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/history/java");
  });

  it("마지막 편의 경로 줄에는 '다음 주제'가 없다", async () => {
    await renderPost("java-26", "Java 26");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("java 경로의 3 번째 (전체 3)");
    expect(within(line).queryByRole("link", { name: /다음 주제/ })).toBeNull();
  });

  it("서버가 경로 줄을 위해 부르는 경로 조회에는 방문자의 쿠키가 없다", async () => {
    await renderPost("java-8", "Java 8");
    await screen.findByRole("navigation", { name: "학습 경로" });
    const serverCalls = callsOf("/api/learning/path").filter((call) => !isBrowserCall(call));
    expect(serverCalls.length).toBeGreaterThanOrEqual(1);
    expect(serverCalls.some((call) => call.url.searchParams.get("id") === "history/java")).toBe(true);
    for (const call of serverCalls) expect(call.headers.get("cookie") ?? "").not.toContain("study_visitor");
  });
});

describe("경로 줄의 일반화 — playground 의 주제 화면(퀴즈 주제)", () => {
  it("playground 의 주제에 nav '학습 경로' — 'java 경로의 1 번째 (전체 2)' · '다음 주제: 02-loops' · '경로 보기'(→ /learn/playground/java)", async () => {
    await renderPage("playground/java/01-basics");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("java 경로의 1 번째 (전체 2)");
    expect(within(line).getByRole("link", { name: "다음 주제: 02-loops" })).toHaveAttribute("href", "/wiki/playground/java/02-loops");
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/playground/java");
  });
});

describe("경로 줄과 '다 읽음'이 없는 때", () => {
  it("경로 조회가 실패하면(503) history 의 편에 경로 줄도 '다 읽음'도 없고 글은 그대로다", async () => {
    serverPathReply = () => rejectionOf(503, "content_unavailable");
    browserPathReply = serverPathReply;
    await renderPost("java-8", "Java 8");
    await settle(150);
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(screen.getByText("람다와 스트림.")).toBeInTheDocument();
  });

  it("경로의 목록에 없는 history 의 글에는 경로 줄도 '다 읽음'도 없다", async () => {
    await renderPost("java-99-extra", "덧붙인 글");
    await settle(150);
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });

  it("경로의 주제가 reading 이 아니면(kind quiz) '다 읽음'이 없다 — 경로 줄은 있다", async () => {
    serverPathReply = pathById({ "history/java": javaHistoryPath("not_started", "quiz") });
    browserPathReply = serverPathReply;
    await renderPost("java-8", "Java 8");
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle(150);
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });

  it.each([["playground 의 주제", "playground/java/01-basics"], ["cs 의 주제", "cs/network/03-tcp"]])(
    "퀴즈 주제의 화면(%s)에는 '다 읽음'이 없다", async (_label, path) => {
      await renderPage(path);
      await screen.findByRole("navigation", { name: "학습 경로" });
      await within(screen.getByRole("region", { name: "퀴즈" })).findByRole("textbox", { name: "답" });
      await settle(100);
      expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
      expect(readingPosts()).toHaveLength(0);
    },
  );
});

describe("'다 읽음' — 자리와 처음 상태", () => {
  it("왼쪽(처음) 창의 글 끝에 하나 — 링크로 연 오른쪽 창(역시 읽을 글)에는 없다", async () => {
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    const lastOfLeftDoc = screen.getByRole("link", { name: "Java 9 편으로" });
    expect(lastOfLeftDoc.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.setup().click(lastOfLeftDoc);
    const rightHeading = await screen.findByRole("heading", { name: "Java 9" });
    await settle();
    expect(screen.getAllByRole("button", { name: READ_BUTTON_NAME })).toHaveLength(1);
    expect(button.compareDocumentPosition(rightHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("처음 상태는 브라우저가 부른 경로 조회의 state — 아직 읽지 않았으면 aria-pressed=\"false\"", async () => {
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    expect(browserPathCalls().some((call) => call.url.searchParams.get("id") === "history/java")).toBe(true);
    expect(button).toHaveAttribute("aria-pressed", "false");
  });

  it("눌리지 않은 모습으로 그린 뒤 브라우저의 답(completed)이 오면 aria-pressed=\"true\" 로 맞춘다 — 서버의 답(쿠키 없음 · not_started)이 아니다", async () => {
    const browserAnswer = deferred<Response>();
    browserPathReply = () => browserAnswer.promise;
    await renderPost("java-8", "Java 8");
    const button = await screen.findByRole("button", { name: READ_BUTTON_NAME });
    await waitFor(() => expect(browserPathCalls().length).toBeGreaterThanOrEqual(1));
    expect(button).toHaveAttribute("aria-pressed", "false");
    await act(async () => { browserAnswer.resolve(envelopeOf(javaHistoryPath("completed"))); });
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true"));
  });
});

describe("'다 읽음' — 누르기", () => {
  it("누르면 POST /api/learning/reading 본문 {topic, read: true}(application/json) → 200 이면 aria-pressed=\"true\" · '다음 편: java-9' 링크", async () => {
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    await userEvent.setup().click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true"));
    expect(readingPosts()).toHaveLength(1);
    expect(isBrowserCall(readingPosts()[0])).toBe(true);
    expect(JSON.parse(readingPosts()[0].body)).toEqual({ topic: "history/java/java-8", read: true });
    expect(readingPosts()[0].headers.get("content-type") ?? "").toContain("application/json");
    const next = screen.getByRole("link", { name: /^다음 편: java-9/ });
    expect(next).toHaveAttribute("href", "/wiki/history/java/java-9");
  });

  it("요청하는 동안 단추는 disabled — 답이 오면 풀린다", async () => {
    const saved = deferred<Response>();
    readingReply = () => saved.promise;
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    await userEvent.setup().click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toBeDisabled());
    await act(async () => {
      saved.resolve(envelopeOf({ topic: "history/java/java-8", read: true, marked_at: "2026-12-06T15:30:00+09:00" }));
    });
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toBeEnabled());
    expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true");
  });

  it("다시 누르면 read: false 를 보내고 눌리지 않은 상태로", async () => {
    await renderPost("java-8", "Java 8");
    const user = userEvent.setup();
    await user.click(await readButtonAfterLoad());
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true"));
    await user.click(screen.getByRole("button", { name: READ_BUTTON_NAME }));
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "false"));
    expect(readingPosts().map((call) => JSON.parse(call.body))).toEqual([
      { topic: "history/java/java-8", read: true }, { topic: "history/java/java-8", read: false },
    ]);
  });

  it("처음 상태가 읽음(completed)이면 누를 때 read: false 를 보낸다", async () => {
    browserPathReply = pathById({ "history/java": javaHistoryPath("completed") });
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    await userEvent.setup().click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "false"));
    expect(JSON.parse(readingPosts()[0].body)).toEqual({ topic: "history/java/java-8", read: false });
  });

  it("마지막 편을 읽음으로 하면 '다음 편' 대신 '경로를 다 읽었습니다'와 '경로 보기' 링크", async () => {
    await renderPost("java-26", "Java 26");
    await userEvent.setup().click(await readButtonAfterLoad());
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true"));
    expect(document.body).toHaveTextContent("경로를 다 읽었습니다");
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    const pathLinks = screen.getAllByRole("link", { name: "경로 보기" });
    expect(pathLinks.length).toBeGreaterThanOrEqual(2);   // 경로 줄의 것 + 다 읽은 뒤의 것
    for (const link of pathLinks) expect(link).toHaveAttribute("href", "/learn/history/java");
  });

  it("읽음을 저장하면(200) 머리띠의 기록 /api/learning/history 를 다시 부른다", async () => {
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    await waitFor(() => expect(callsOf("/api/learning/history").length).toBeGreaterThanOrEqual(1));
    await settle();
    const before = callsOf("/api/learning/history").length;
    await userEvent.setup().click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() => expect(callsOf("/api/learning/history").length).toBeGreaterThan(before));
  });
});

describe("'다 읽음' — 실패하면 상태를 되돌리고 안내한다", () => {
  it.each([
    ["404 not_found", () => rejectionOf(404, "not_found")],
    ["409 quiz_topic", () => rejectionOf(409, "quiz_topic")],
    ["503 content_unavailable", () => rejectionOf(503, "content_unavailable")],
    ["닿지 못함(fetch 가 던짐)", () => { throw new TypeError("Failed to fetch"); }],
  ] as [string, Reply][])("%s → aria-pressed=\"false\" 로 되돌리고 role=status '기록하지 못했습니다. 다시 눌러 주세요.'", async (_label, reply) => {
    readingReply = reply;
    await renderPost("java-8", "Java 8");
    await userEvent.setup().click(await readButtonAfterLoad());
    await expectStatusText(FAILED_TEXT);
    const button = screen.getByRole("button", { name: READ_BUTTON_NAME });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(button).toBeEnabled();
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
  });

  it("429 → '잠시 뒤 다시 눌러 주세요.' · 상태는 되돌린다", async () => {
    readingReply = () => rejectionOf(429, "daily_limit");
    await renderPost("java-8", "Java 8");
    await userEvent.setup().click(await readButtonAfterLoad());
    await expectStatusText(RATE_LIMITED_TEXT);
    expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "false");
  });

  it("읽음을 취소(read: false)하다 실패하면 눌린 상태(true)로 되돌린다", async () => {
    browserPathReply = pathById({ "history/java": javaHistoryPath("completed") });
    readingReply = () => rejectionOf(503, "content_unavailable");
    await renderPost("java-8", "Java 8");
    const button = await readButtonAfterLoad();
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    await userEvent.setup().click(button);
    await expectStatusText(FAILED_TEXT);
    expect(screen.getByRole("button", { name: READ_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true");
  });
});

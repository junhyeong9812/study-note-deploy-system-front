// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { TEST_FRONT_ORIGIN, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * ⑩ S4 조각 2(T4) 리뷰의 반영 — history 의 편 화면의 "다 읽음"의 가장자리.
 * - 200 · 성공 봉투여도 저장되지 않은 답(`not_saved_reason` · "읽음"인데 `marked_at` null)은 실패다 — 되돌리고 다음 편 · 머리띠의 재조회가 없다.
 *   취소(`read: false`)의 `marked_at` null 은 성공. 200 인데 `success` 가 true 가 아니면 실패.
 * - 브라우저의 상태 조회가 끝나기 전에는 단추가 막혀 있다(조회가 실패하면 눌리지 않은 모습으로 풀린다).
 * - 창이 셋 이상 쌓이면(보이는 왼쪽 창이 처음 글이 아니다) 경로 줄도 단추도 없다.
 * - 다시 누르면 앞의 안내가 지워진다 · 저장하는 동안에는 "다음 편"이 없다 · kind 가 없는 경로(옛 backend)의 글에는 단추가 없다.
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
const NEW_VISITOR_LIMITED_TEXT = "지금 처음 오는 사람이 몰려 기록하지 못했습니다. 잠시 뒤 다시 눌러 주세요.";

function postTopic(path: string): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: [{ path: `${path}/post.md`, doc_kind: "post", form: "post" }],
  };
}

const JAVA_POSTS = ["java-8", "java-9", "java-26"];
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [{
      name: "history", path: "history", prev: "", is_subject: false, docs: [],
      children: [{
        name: "java", path: "history/java", prev: "history", is_subject: false, docs: [],
        children: JAVA_POSTS.map((name) => postTopic(`history/java/${name}`)),
      }],
    }],
  },
};

const POST_MARKDOWN: Record<string, string> = {
  "history/java/java-8/post.md": "# Java 8\n\n람다와 스트림.\n\n[Java 9 편으로](../java-9/post.md)",
  "history/java/java-9/post.md": "# Java 9\n\n모듈 시스템.\n\n[Java 26 편으로](../java-26/post.md)",
  "history/java/java-26/post.md": "# Java 26\n\n가장 나중의 판.",
};

function docReply(call: BackendCall): Response {
  const docPath = call.url.searchParams.get("path") ?? "";
  const markdown = POST_MARKDOWN[docPath];
  if (markdown === undefined) return backendResponse(404, { success: false, error: { code: "not_found" } });
  const document: DocData = { path: docPath, topic: "history", subject: docPath.split("/").slice(-2)[0], doc_kind: "post", form: "post", markdown };
  return backendResponse(200, { success: true, data: document });
}

type TopicState = "completed" | "not_started";
function javaHistoryPath(java8State: TopicState = "not_started", withKind = true) {
  const topic = (name: string, state: TopicState = "not_started") => ({
    topic: `history/java/${name}`, name, ...(withKind ? { kind: "reading" } : {}), state,
    questions_total: 0, questions_answered: 0, questions_correct: 0,
  });
  return {
    id: "history/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
    next_topic: { topic: "history/java/java-8", name: "java-8" },
    topics: [topic("java-8", java8State), topic("java-9"), topic("java-26")],
  };
}

const envelopeOf = (data: unknown) => backendResponse(200, { success: true, data });
const rejectionOf = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });
const isBrowserCall = (call: BackendCall) => call.url.origin === TEST_FRONT_ORIGIN;

type Reply = (call: BackendCall) => Response | Promise<Response>;
let serverPathReply: Reply;
let browserPathReply: Reply;
let readingReplies: Reply[];
let calls: BackendCall[];

const HISTORY_DATA = {
  progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
  current_path: { id: "history/java", name: "java", topics_total: 3, topics_completed: 0 },
  days: [{ date: "2026-12-05", answered: 2, correct: 1, read: 0, topics: [], completed: [] }],
};

const savedReply: Reply = (call) => {
  const body = JSON.parse(call.body) as { topic: string; read: boolean };
  return envelopeOf({ topic: body.topic, read: body.read, marked_at: "2026-12-06T15:30:00+09:00" });
};

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForReading03" });
  serverPathReply = () => envelopeOf(javaHistoryPath());
  browserPathReply = serverPathReply;
  readingReplies = [];
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/tree": return envelopeOf(TREE);
      case "/api/doc": return docReply(call);
      case "/api/learning/path": return isBrowserCall(call) ? browserPathReply(call) : serverPathReply(call);
      case "/api/learning/reading": return (readingReplies.shift() ?? savedReply)(call);
      case "/api/learning/history": return envelopeOf(HISTORY_DATA);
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

async function renderPost(name: string, heading: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: `history/java/${name}`.split("/") }) }));
  await screen.findByRole("heading", { name: heading });
}

async function settle(milliseconds = 60) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, milliseconds)); });
}

const callsOf = (pathname: string) => calls.filter((call) => call.url.pathname === pathname);
const readButton = () => screen.getByRole("button", { name: READ_BUTTON_NAME });
const statusTexts = () => screen.queryAllByRole("status").map((status) => status.textContent ?? "");

/** 단추가 브라우저의 상태 조회를 마치고 풀린 뒤 */
async function readyButton(): Promise<HTMLElement> {
  await screen.findByRole("button", { name: READ_BUTTON_NAME });
  await waitFor(() => expect(readButton()).toBeEnabled());
  return readButton();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settleWith) => { resolve = settleWith; });
  return { promise, resolve };
}

describe("'다 읽음' — 200 이어도 저장되지 않은 답은 실패다", () => {
  it("새 방문자의 분당 제한(not_saved_reason · marked_at null)이면 되돌리고 '지금 처음 오는 사람이 몰려…' · 다음 편 · 머리띠의 재조회가 없다", async () => {
    readingReplies = [() => envelopeOf({
      topic: "history/java/java-8", read: true, marked_at: null, not_saved_reason: "new_visitor_rate_limited",
    })];
    await renderPost("java-8", "Java 8");
    const button = await readyButton();
    await waitFor(() => expect(callsOf("/api/learning/history").length).toBeGreaterThanOrEqual(1));
    await settle();
    const historyCallsBefore = callsOf("/api/learning/history").length;
    await userEvent.setup().click(button);
    await waitFor(() => expect(statusTexts().some((text) => text.includes(NEW_VISITOR_LIMITED_TEXT))).toBe(true));
    expect(readButton()).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    await settle();
    expect(callsOf("/api/learning/history")).toHaveLength(historyCallsBefore);
  });

  it("'읽음'을 보냈는데 marked_at 이 null 이면(까닭 없음) 되돌리고 '기록하지 못했습니다'", async () => {
    readingReplies = [() => envelopeOf({ topic: "history/java/java-8", read: true, marked_at: null })];
    await renderPost("java-8", "Java 8");
    await userEvent.setup().click(await readyButton());
    await waitFor(() => expect(statusTexts().some((text) => text.includes(FAILED_TEXT))).toBe(true));
    expect(readButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("취소(read: false)의 marked_at null 은 성공 — 눌리지 않은 모습 그대로 · 안내가 없다", async () => {
    browserPathReply = () => envelopeOf(javaHistoryPath("completed"));
    readingReplies = [() => envelopeOf({ topic: "history/java/java-8", read: false, marked_at: null })];
    await renderPost("java-8", "Java 8");
    const button = await readyButton();
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    await userEvent.setup().click(button);
    await waitFor(() => expect(readButton()).toBeEnabled());
    expect(readButton()).toHaveAttribute("aria-pressed", "false");
    expect(statusTexts().join("")).toBe("");
  });

  it("200 인데 봉투의 success 가 true 가 아니면 되돌리고 '기록하지 못했습니다'", async () => {
    readingReplies = [() => backendResponse(200, { success: false, data: { topic: "history/java/java-8", read: true, marked_at: "2026-12-06T15:30:00+09:00" } })];
    await renderPost("java-8", "Java 8");
    await userEvent.setup().click(await readyButton());
    await waitFor(() => expect(statusTexts().some((text) => text.includes(FAILED_TEXT))).toBe(true));
    expect(readButton()).toHaveAttribute("aria-pressed", "false");
  });
});

describe("'다 읽음' — 처음 상태를 기다리는 동안", () => {
  it("브라우저의 상태 조회가 끝나기 전에는 막혀 있고 답(completed)이 오면 눌린 모습으로 풀린다", async () => {
    const browserAnswer = deferred<Response>();
    browserPathReply = () => browserAnswer.promise;
    await renderPost("java-8", "Java 8");
    const button = await screen.findByRole("button", { name: READ_BUTTON_NAME });
    await waitFor(() => expect(callsOf("/api/learning/path").filter(isBrowserCall).length).toBeGreaterThanOrEqual(1));
    expect(button).toBeDisabled();
    await act(async () => { browserAnswer.resolve(envelopeOf(javaHistoryPath("completed"))); });
    await waitFor(() => expect(readButton()).toBeEnabled());
    expect(readButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("브라우저의 상태 조회가 실패하면(503) 눌리지 않은 모습으로 풀리고 누르면 저장한다", async () => {
    browserPathReply = () => rejectionOf(503, "content_unavailable");
    await renderPost("java-8", "Java 8");
    const button = await readyButton();
    expect(button).toHaveAttribute("aria-pressed", "false");
    await userEvent.setup().click(button);
    await waitFor(() => expect(readButton()).toHaveAttribute("aria-pressed", "true"));
    expect(callsOf("/api/learning/reading")).toHaveLength(1);
  });
});

describe("'다 읽음' — 그 밖의 가장자리", () => {
  it("창이 셋 쌓이면(보이는 왼쪽 창이 처음 글이 아니다) 경로 줄도 단추도 없다", async () => {
    await renderPost("java-8", "Java 8");
    await readyButton();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "Java 9 편으로" }));
    await screen.findByRole("heading", { name: "Java 9" });
    expect(screen.getAllByRole("button", { name: READ_BUTTON_NAME })).toHaveLength(1);   // 둘일 때는 처음 창에 있다
    await user.click(await screen.findByRole("link", { name: "Java 26 편으로" }));
    await screen.findByRole("heading", { name: "Java 26" });
    await settle();
    expect(screen.queryByRole("heading", { name: "Java 8" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });

  it("다시 누르면 앞의 실패 안내가 지워진다", async () => {
    readingReplies = [() => rejectionOf(503, "content_unavailable")];
    await renderPost("java-8", "Java 8");
    const user = userEvent.setup();
    await user.click(await readyButton());
    await waitFor(() => expect(statusTexts().some((text) => text.includes(FAILED_TEXT))).toBe(true));
    await user.click(readButton());
    await waitFor(() => expect(readButton()).toHaveAttribute("aria-pressed", "true"));
    expect(statusTexts().some((text) => text.includes(FAILED_TEXT))).toBe(false);
  });

  it("저장하는 동안에는 '다음 편'이 없고 저장되면 보인다", async () => {
    const saved = deferred<Response>();
    readingReplies = [() => saved.promise];
    await renderPost("java-8", "Java 8");
    await userEvent.setup().click(await readyButton());
    await waitFor(() => expect(readButton()).toBeDisabled());
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    await act(async () => { saved.resolve(envelopeOf({ topic: "history/java/java-8", read: true, marked_at: "2026-12-06T15:30:00+09:00" })); });
    expect(await screen.findByRole("link", { name: /^다음 편: java-9/ })).toHaveAttribute("href", "/wiki/history/java/java-9");
  });

  it("kind 칸이 없는 경로(옛 backend)의 글에는 '다 읽음'이 없다 — 경로 줄은 있다", async () => {
    serverPathReply = () => envelopeOf(javaHistoryPath("not_started", false));
    browserPathReply = serverPathReply;
    await renderPost("java-8", "Java 8");
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/history/java");
    await settle(150);
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });
});

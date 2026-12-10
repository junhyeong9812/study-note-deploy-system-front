// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { TEST_FRONT_ORIGIN, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * 변천사(`history/`) 갱신 task 02 — front 의 계약(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」 front 1 · 2 · 4).
 * - front 1: 변천사 편은 **늘 단일 글** — 트리가 그 편의 docs 에 질문 · 정답 · 정리 · 그 밖의 글을 실어 줘도(backend 를 되돌린 창) `post.md` 를 읽는 화면이고
 *   세 탭 · 질문 글 · 정답 글이 그려지지 않는다(그 글을 가져오지도 않는다).
 * - front 2: 신호는 하나 — 학습 경로가 준 그 편의 종류(kind).
 *   `quiz` → 경로 줄 자리에 "단계로 공부하기"(`/study/history/<갈래>/<편>`) · 글 끝에 "다 읽음" 대신 "단계로 공부하기"와 "다음 편".
 *   `reading` → 지금 그대로("다 읽음" · 학습 링크 없음) · 학습 API(`/api/study/topic`)를 부르지 않는다.
 *   학습 경로를 못 읽었거나 경로 밖의 글이면 지금처럼 경로 줄 · "다 읽음"이 없다 — 학습 링크도 없고 학습 API 도 부르지 않는다.
 * - front 4: 위키의 퀴즈 창은 history 에 열리지 않는다.
 * 쪽을 그려 DOM 과 요청(서버 · 브라우저)만 본다 — 컴포넌트 이름에 기대지 않는다(`readingTopicPage.test.tsx` 의 관례).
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

vi.setConfig({ testTimeout: 20_000 });
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const STUDY_LINK_NAME = "단계로 공부하기";
const READ_BUTTON_NAME = "다 읽음";
const VISITOR_COOKIE = "study_visitor=VisitorTokenForHistoryStudy01";

// ---- 트리 — rust 갈래의 세 편(한글 편 이름) ----
const RUST_POSTS = ["01-소유권", "02-에디션", "03-비동기"];
const FIRST = `history/rust/${RUST_POSTS[0]}`;
const LAST = `history/rust/${RUST_POSTS[2]}`;

/** 트리가 그 편의 docs 에 실어 주는 것 — 새 backend(post 하나) · 되돌린 backend(질문 · 정답이 보임) · 그 밖의 글까지 */
type TreeShape = "post-only" | "with-study-files" | "with-extras";
const DOC_KIND_BY_FILE: Record<string, string> = {
  "post.md": "post", "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "notes.md": "post", "metadata.md": "post",
};
const FILES_BY_SHAPE: Record<TreeShape, string[]> = {
  "post-only": ["post.md"],
  "with-study-files": ["1-question.md", "3-answer.md", "post.md"],
  "with-extras": ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md", "notes.md", "post.md"],
};

function historyPost(path: string, shape: TreeShape): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: FILES_BY_SHAPE[shape].map((fileName) => ({
      path: `${path}/${fileName}`, doc_kind: DOC_KIND_BY_FILE[fileName], form: DOC_KIND_BY_FILE[fileName] === "post" ? "post" : "chapter",
    })),
  };
}

function folder(path: string, children: TreeNode[]): TreeNode {
  const segments = path.split("/");
  return { name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: false, docs: [], children };
}

function treeOf(shape: TreeShape): TreeData {
  return {
    commit_sha: "c".repeat(40),
    tree: {
      name: "", path: "", prev: null, is_subject: false, docs: [],
      children: [folder("history", [folder("history/rust", RUST_POSTS.map((name) => historyPost(`history/rust/${name}`, shape)))])],
    },
  };
}

// ---- 글 — 글마다 표지(화면에 나오면 안 되는 글은 표지로 찾는다) ----
const QUESTION_MARK = "질문표지: 소유권은 왜 생겼나";
const ANSWER_MARK = "정답표지: 빌림 검사기가 데이터 경합을 컴파일 때 막는다";
const SUMMARY_MARK = "정리표지: 소유권의 정리 글";
const EXTRA_MARK = "덧글표지: 편 폴더의 다른 글";
const POST_BODY = "본문표지: 소유권은 가비지 컬렉터 없이 메모리를 지킨다.";

function markdownOf(docPath: string): string | null {
  const fileName = docPath.split("/").pop() ?? "";
  const postName = docPath.split("/").slice(-2)[0];
  switch (fileName) {
    case "post.md":
      if (docPath === `${FIRST}/post.md`) return `# 소유권\n\n${POST_BODY}\n\n[에디션 편으로](../02-에디션/post.md)`;
      return `# ${postName}\n\n${postName} 편의 본문.`;
    case "1-question.md": return `## 질문\n\n1. ${QUESTION_MARK}`;
    case "3-answer.md": return `## 정답\n\n### 1.\n\n${ANSWER_MARK}`;
    case "2-summary.md": return `## 정리\n\n${SUMMARY_MARK}`;
    case "notes.md":
    case "metadata.md": return EXTRA_MARK;
    default: return null;
  }
}

function docReply(call: BackendCall): Response {
  const docPath = call.url.searchParams.get("path") ?? "";
  const markdown = markdownOf(docPath);
  if (markdown === null) return rejectionOf(404, "not_found");
  const fileName = docPath.split("/").pop() ?? "";
  const document: DocData = {
    path: docPath, topic: "history", subject: docPath.split("/").slice(-2)[0],
    doc_kind: DOC_KIND_BY_FILE[fileName] ?? "post", form: DOC_KIND_BY_FILE[fileName] === "post" ? "post" : "chapter", markdown,
  };
  return backendResponse(200, { success: true, data: document });
}

// ---- 학습 경로 ----
type TopicKind = "quiz" | "reading";
const rustTopic = (name: string, kind: TopicKind) => ({
  topic: `history/rust/${name}`, name, kind, state: "not_started",
  questions_total: kind === "quiz" ? 6 : 0, questions_answered: 0, questions_correct: 0,
});
function rustPath(kind: TopicKind) {
  return {
    id: "history/rust", name: "rust", progress: "loaded", content_sha: "d".repeat(40),
    next_topic: { topic: FIRST, name: RUST_POSTS[0] },
    topics: RUST_POSTS.map((name) => rustTopic(name, kind)),
  };
}

const envelopeOf = (data: unknown) => backendResponse(200, { success: true, data });
const rejectionOf = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });
const isBrowserCall = (call: BackendCall) => call.url.origin === TEST_FRONT_ORIGIN;

type Reply = (call: BackendCall) => Response | Promise<Response>;
let treeShape: TreeShape;
let pathReply: Reply;
let studyTopicReply: Reply;
let calls: BackendCall[];

function pathById(byId: Record<string, unknown>): Reply {
  return (call) => {
    const data = byId[call.url.searchParams.get("id") ?? ""];
    return data === undefined ? rejectionOf(404, "not_found") : envelopeOf(data);
  };
}

const studyAvailable = (call: BackendCall) => envelopeOf({
  topic: call.url.searchParams.get("topic"), available: true, unavailable_reason: null, sections: [], thinking_prompts: [],
});

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: VISITOR_COOKIE });
  treeShape = "post-only";
  pathReply = pathById({ "history/rust": rustPath("quiz") });
  studyTopicReply = studyAvailable;
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/tree": return envelopeOf(treeOf(treeShape));
      case "/api/doc": return docReply(call);
      case "/api/doc/sections": return rejectionOf(404, "not_found");
      case "/api/learning/path": return pathReply(call);
      case "/api/learning/reading": return envelopeOf({ topic: "x", read: true, marked_at: "2026-12-10T08:00:00+09:00" });
      case "/api/learning/history": return envelopeOf({
        progress: "loaded", today: "2026-12-10", visitor_label: "a1b2c3",
        current_path: { id: "history/rust", name: "rust", topics_total: 3, topics_completed: 0 }, days: [],
      });
      case "/api/study/topic": return studyTopicReply(call);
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

/** 편을 그린다 — 주소의 조각은 브라우저가 보내는 꼴(한글은 퍼센트 인코딩) */
async function renderPost(path: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/").map(encodeURIComponent) }) }));
  await settle();
}

async function settle(milliseconds = 120) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, milliseconds)); });
}

const callsOf = (pathname: string) => calls.filter((call) => call.url.pathname === pathname);
const studyTopicCalls = () => callsOf("/api/study/topic");
const requestedDocPaths = () => callsOf("/api/doc").map((call) => call.url.searchParams.get("path") ?? "");
const readingPosts = () => callsOf("/api/learning/reading").filter((call) => call.method === "POST");
const studyLinks = () => screen.queryAllByRole("link", { name: STUDY_LINK_NAME });
/** 링크의 주소 — 한글이 인코딩되어 있든 아니든 같은 값으로 비교한다 */
const decodedHref = (link: HTMLElement) => decodeURI(link.getAttribute("href") ?? "");
const follows = (earlier: Node, later: Node) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

/** 변천사 편의 읽는 화면(단일 글)인가 — 본문이 보이고 세 탭 · 질문 · 정답 · 정리 · 덧글의 표지가 없다 */
function expectSinglePostReader(heading = "소유권", body = POST_BODY) {
  expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
  expect(screen.getByText(body)).toBeInTheDocument();
  for (const tab of ["1 · 질문", "2 · 정리", "3 · 정답"]) {
    expect(screen.queryByRole("button", { name: tab, hidden: true }), `세 탭의 '${tab}' 이 그려졌다`).toBeNull();
  }
  const pageText = document.body.textContent ?? "";
  for (const mark of [QUESTION_MARK, ANSWER_MARK, SUMMARY_MARK, EXTRA_MARK]) expect(pageText, mark).not.toContain(mark);
}

describe("변천사 편은 늘 단일 글 — 트리가 무엇을 주든 post.md 를 읽는 화면", () => {
  it("트리가 편의 docs 에 질문 · 정답 글을 실어 줘도(되돌린 backend) post.md 를 읽는 화면이고 세 탭 · 질문 · 정답 글이 없다", async () => {
    treeShape = "with-study-files";
    await renderPost(FIRST);
    expectSinglePostReader();
  });

  it("트리가 질문 · 정답 글을 실어 줘도 서버는 그 편의 post.md 만 가져온다 — 질문 · 정답 글을 backend 에 묻지 않는다", async () => {
    treeShape = "with-study-files";
    await renderPost(FIRST);
    expect(requestedDocPaths()).toEqual([`${FIRST}/post.md`]);
  });

  it("편 폴더에 정리 · 메타 · 다른 글까지 보여도 post.md 를 읽는 화면이다 — 글 목록('기타')이나 다른 글이 그려지지 않는다", async () => {
    treeShape = "with-extras";
    await renderPost(FIRST);
    expectSinglePostReader();
    expect(requestedDocPaths()).toEqual([`${FIRST}/post.md`]);
    expect(screen.queryByRole("link", { name: /^(notes|metadata|1-question|3-answer)/ })).toBeNull();
  });

  it("트리가 질문 · 정답 글을 실어 줘도 kind reading 이면 지금의 읽는 화면 그대로 — 경로 줄과 '다 읽음'이 있다", async () => {
    treeShape = "with-study-files";
    pathReply = pathById({ "history/rust": rustPath("reading") });
    await renderPost(FIRST);
    expectSinglePostReader();
    expect(await screen.findByRole("navigation", { name: "학습 경로" })).toHaveTextContent("rust 경로의 1 번째 (전체 3)");
    expect(await screen.findByRole("button", { name: READ_BUTTON_NAME })).toBeInTheDocument();
  });

  it("트리가 질문 · 정답 글을 실어 줘도 채팅이 묻는 글은 post.md 다(정리 · 질문 글이 아니다)", async () => {
    treeShape = "with-study-files";
    await renderPost(FIRST);
    await waitFor(() => expect(callsOf("/api/chat/history").length).toBeGreaterThanOrEqual(1));
    const chatDocPaths = callsOf("/api/chat/history").map((call) => call.url.searchParams.get("doc_path"));
    expect(new Set(chatDocPaths)).toEqual(new Set([`${FIRST}/post.md`]));
  });
});

describe("위키의 퀴즈 창은 변천사 편에 열리지 않는다", () => {
  it.each<[TreeShape, TopicKind]>([["with-study-files", "quiz"], ["post-only", "quiz"], ["with-study-files", "reading"]])(
    "트리 %s · kind %s — 퀴즈 영역이 없고 /api/quiz/ 를 부르지 않는다", async (shape, kind) => {
      treeShape = shape;
      pathReply = pathById({ "history/rust": rustPath(kind) });
      await renderPost(FIRST);
      expect(screen.queryByRole("region", { name: "퀴즈", hidden: true })).toBeNull();
      expect(calls.filter((call) => call.url.pathname.startsWith("/api/quiz/"))).toEqual([]);
    },
  );
});

describe("kind quiz — 경로 줄 자리와 글 끝에 '단계로 공부하기'", () => {
  it("경로 줄 자리(글 위)에 '단계로 공부하기' — 주소는 /study/history/rust/01-소유권(한글 편 이름) · 경로 줄은 그대로 있다", async () => {
    await renderPost(FIRST);
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("rust 경로의 1 번째 (전체 3)");
    const links = studyLinks();
    expect(links.length, "'단계로 공부하기' 링크가 없다").toBeGreaterThanOrEqual(1);
    const top = links[0];
    expect(decodedHref(top)).toBe(`/study/${FIRST}`);
    expect(follows(top, screen.getByRole("heading", { name: "소유권" })), "첫 '단계로 공부하기'가 글 위(경로 줄 자리)에 있지 않다").toBe(true);
  });

  it("글 끝에는 '다 읽음' 단추가 없고 '단계로 공부하기'와 '다음 편'(→ /wiki/history/rust/02-에디션)이 있다", async () => {
    await renderPost(FIRST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();

    const lastOfDoc = screen.getByRole("link", { name: "에디션 편으로" });
    const links = studyLinks();
    expect(links, "'단계로 공부하기'가 경로 줄 자리와 글 끝의 둘이 아니다").toHaveLength(2);
    const end = links[1];
    expect(decodedHref(end)).toBe(`/study/${FIRST}`);
    expect(follows(lastOfDoc, end), "둘째 '단계로 공부하기'가 글 끝(본문 뒤)에 있지 않다").toBe(true);

    const next = screen.getByRole("link", { name: /^다음 편/ });
    expect(next).toHaveTextContent("02-에디션");
    expect(decodedHref(next)).toBe(`/wiki/history/rust/${RUST_POSTS[1]}`);
    expect(follows(lastOfDoc, next), "'다음 편'이 글 끝(본문 뒤)에 있지 않다").toBe(true);
  });

  it("마지막 편의 글 끝에는 '다음 편'이 없다 — '단계로 공부하기'는 있다", async () => {
    await renderPost(LAST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle();
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(studyLinks().map(decodedHref)).toEqual([`/study/${LAST}`, `/study/${LAST}`]);
  });

  it("'다 읽음'을 보내지 않는다 — POST /api/learning/reading 이 없다", async () => {
    await renderPost(FIRST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle(200);
    expect(readingPosts()).toHaveLength(0);
  });

  it.each<[string, Reply]>([
    ["학습 API 가 available=false", (call) => envelopeOf({
      topic: call.url.searchParams.get("topic"), available: false, unavailable_reason: "no_content", sections: [], thinking_prompts: [],
    })],
    ["학습 API 가 404", () => rejectionOf(404, "not_found")],
    ["학습 API 가 503", () => rejectionOf(503, "backend_unreachable")],
  ])("신호는 학습 경로의 kind 하나 — %s 여도 '단계로 공부하기'가 경로 줄 자리와 글 끝에 있다", async (_label, reply) => {
    studyTopicReply = reply;
    await renderPost(FIRST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle();
    expect(studyLinks().map(decodedHref)).toEqual([`/study/${FIRST}`, `/study/${FIRST}`]);
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });

  it("트리가 질문 · 정답 글을 실어 줘도(되돌린 backend) kind quiz 면 읽는 화면 위에 같은 링크들이 선다", async () => {
    treeShape = "with-study-files";
    await renderPost(FIRST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    await settle();
    expectSinglePostReader();
    expect(studyLinks().map(decodedHref)).toEqual([`/study/${FIRST}`, `/study/${FIRST}`]);
  });
});

describe("kind reading — 지금 그대로", () => {
  it("'다 읽음' 단추가 있고 '단계로 공부하기'가 없으며 학습 API 를 부르지 않는다(서버 · 브라우저 모두 0 번)", async () => {
    pathReply = pathById({ "history/rust": rustPath("reading") });
    await renderPost(FIRST);
    expect(await screen.findByRole("button", { name: READ_BUTTON_NAME })).toBeInTheDocument();
    await settle(200);
    expect(studyLinks()).toHaveLength(0);
    expect(studyTopicCalls()).toHaveLength(0);
  });
});

describe("학습 경로를 못 읽었거나 경로 밖이면 — 지금 그대로(경로 줄 · '다 읽음' 없음) · 학습 링크 없음 · 학습 API 0 번", () => {
  it.each<[string, Reply]>([
    ["503", () => rejectionOf(503, "content_unavailable")],
    ["404(설정에 없는 갈래)", () => rejectionOf(404, "not_found")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("경로 조회가 %s — 글은 그대로 서고 경로 줄 · '다 읽음' · '단계로 공부하기'가 없다", async (_label, reply) => {
    treeShape = "with-study-files";
    pathReply = reply;
    await renderPost(FIRST);
    await settle(200);
    expectSinglePostReader();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(studyLinks()).toHaveLength(0);
    expect(studyTopicCalls()).toHaveLength(0);
  });

  it("경로의 목록에 없는 편이면 경로 줄 · '다 읽음' · '단계로 공부하기'가 없고 학습 API 를 부르지 않는다", async () => {
    pathReply = pathById({ "history/rust": { ...rustPath("quiz"), topics: [rustTopic(RUST_POSTS[1], "quiz")] } });
    await renderPost(FIRST);
    await settle(200);
    expect(screen.getByText(POST_BODY)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(studyLinks()).toHaveLength(0);
    expect(studyTopicCalls()).toHaveLength(0);
  });
});

describe("경로 조회에는 방문자의 쿠키를 싣지 않는다(지금 규칙 그대로) — 종류는 차례와 함께 온다", () => {
  it("서버가 부른 경로 조회(id=history/rust)에 study_visitor 쿠키가 없다", async () => {
    await renderPost(FIRST);
    await screen.findByRole("navigation", { name: "학습 경로" });
    const serverPathCalls = callsOf("/api/learning/path").filter((call) => !isBrowserCall(call));
    expect(serverPathCalls.map((call) => call.url.searchParams.get("id"))).toContain("history/rust");
    for (const call of serverPathCalls) expect(call.headers.get("cookie") ?? "").not.toContain("study_visitor");
  });
});

describe("cs 의 주제 화면은 지금 그대로(같은 링크 이름 — 다른 신호)", () => {
  it("cs 퀴즈 주제의 '단계로 공부하기'는 지금처럼 학습 API 의 available 로 정한다 — 경로의 kind 가 quiz 여도 available=false 면 없다", async () => {
    const csTree: TreeData = {
      commit_sha: "c".repeat(40),
      tree: {
        name: "", path: "", prev: null, is_subject: false, docs: [],
        children: [folder("cs", [folder("cs/os", [{
          name: "process", path: "cs/os/process", prev: "cs/os", is_subject: true, children: [],
          docs: ["1-question.md", "2-summary.md", "3-answer.md"].map((fileName) => ({
            path: `cs/os/process/${fileName}`, doc_kind: DOC_KIND_BY_FILE[fileName], form: "chapter",
          })),
        }])])],
      },
    };
    ({ calls } = fakeFrontRoutes((call) => {
      switch (call.url.pathname) {
        case "/api/tree": return envelopeOf(csTree);
        case "/api/doc": return envelopeOf({ path: call.url.searchParams.get("path"), topic: "cs", subject: "process", doc_kind: "summary", form: "chapter", markdown: "## 정리\n\n정리 글" });
        case "/api/learning/path": return envelopeOf({
          id: "cs/os", name: "os", progress: "loaded", content_sha: "d".repeat(40), next_topic: { topic: "cs/os/process", name: "process" },
          topics: [{ topic: "cs/os/process", name: "process", kind: "quiz", state: "not_started", questions_total: 3, questions_answered: 0, questions_correct: 0 }],
        });
        case "/api/study/topic": return envelopeOf({ topic: "cs/os/process", available: false, unavailable_reason: "no_content", sections: [], thinking_prompts: [] });
        case "/api/quiz/questions": return envelopeOf({
          topic: "cs/os/process", content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: "none", questions: [],
        });
        case "/api/chat/history": return envelopeOf({ messages: [] });
        case "/api/owner": return envelopeOf({ owner: false });
        default: return rejectionOf(404, "not_found");
      }
    }));
    render(await WikiPage({ params: Promise.resolve({ slug: ["cs", "os", "process"] }) }));
    await settle();
    expect(screen.getByRole("region", { name: "퀴즈" })).toBeInTheDocument();
    expect(studyLinks()).toHaveLength(0);
    expect(within(screen.getByRole("navigation", { name: "학습 경로" })).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/cs/os");
  });
});

describe("편 아래 학습용 글의 직접 주소는 없는 글(명세 front 1 의 덧붙임) — 트리에 질문 · 정답 글이 보여도", () => {
  /** 주소의 조각을 그 글로 — 지금 판 · 옛 판(`at`) */
  const renderAddress = async (path: string, at?: string) =>
    render(await WikiPage({
      params: Promise.resolve({ slug: path.split("/").map(encodeURIComponent) }),
      ...(at === undefined ? {} : { searchParams: Promise.resolve({ at }) }),
    }));
  /** 그 글을 backend 에 물었는가 — 어떤 요청의 질의에든 그 파일 이름이 들어 있으면 물은 것 */
  const askedFor = (fileName: string) => calls.some((call) => decodeURIComponent(call.url.search).toLowerCase().includes(fileName.toLowerCase()));

  it.each(["1-question", "3-answer", "4-study", "3-Answer"])("지금 판 /wiki/<편>/%s 는 404 이고 그 글을 backend 에 묻지 않는다", async (fileName) => {
    treeShape = "with-study-files";
    await expect(renderAddress(`${FIRST}/${fileName}`)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(askedFor(`${fileName}.md`)).toBe(false);
  });

  it.each(["1-question", "3-answer", "4-study"])("옛 판 /wiki/<편>/%s?at=<커밋> 도 404 이고 그 글 · 이력을 묻지 않는다", async (fileName) => {
    treeShape = "with-study-files";
    await expect(renderAddress(`${FIRST}/${fileName}`, "a".repeat(40))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(askedFor(`${fileName}.md`)).toBe(false);
  });

  it("같은 편의 /wiki/<편>/post 는 열린다", async () => {
    treeShape = "with-study-files";
    await renderAddress(`${FIRST}/post`);
    await settle();
    expect(screen.getByText(POST_BODY)).toBeInTheDocument();
  });

  it("cs 의 /wiki/<주제>/3-answer 는 지금 그대로 — 그 글을 가져와 그린다", async () => {
    await renderAddress("cs/os/process/3-answer");
    await settle();
    expect(requestedDocPaths()).toEqual(["cs/os/process/3-answer.md"]);
    expect(screen.getByText(ANSWER_MARK)).toBeInTheDocument();
  });
});

describe("경로 응답에 종류 칸이 없으면(옛 backend) 변천사 편은 지금 그대로 — 학습 링크는 응답에 quiz 가 적혀 있을 때만", () => {
  it("종류 칸이 없는 응답 — '단계로 공부하기' 0 · '다 읽음' 없음 · 경로 줄은 있다 · 학습 API 0 번", async () => {
    const withoutKind = rustPath("quiz");
    pathReply = pathById({
      "history/rust": { ...withoutKind, topics: withoutKind.topics.map(({ kind: _kind, ...topic }) => topic) },
    });
    await renderPost(FIRST);
    expect(await screen.findByRole("navigation", { name: "학습 경로" })).toHaveTextContent("rust 경로의 1 번째 (전체 3)");
    await settle(200);
    expect(studyLinks()).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(studyTopicCalls()).toHaveLength(0);
  });
});

describe("변천사 밖의 단일 글 주제는 종류가 quiz 여도 '단계로 공부하기'가 서지 않는다(지금 그대로)", () => {
  it("playground 의 단일 글 주제 + 경로의 kind quiz — 경로 줄은 있고 '단계로 공부하기' · '다음 편' · '다 읽음'이 없다", async () => {
    const playgroundTree: TreeData = {
      commit_sha: "c".repeat(40),
      tree: {
        name: "", path: "", prev: null, is_subject: false, docs: [],
        children: [folder("playground", [folder("playground/redis", ["01-strings", "02-lists"].map((name) => ({
          name, path: `playground/redis/${name}`, prev: "playground/redis", is_subject: true, children: [],
          docs: [{ path: `playground/redis/${name}/post.md`, doc_kind: "post", form: "post" }],
        })))])],
      },
    };
    ({ calls } = fakeFrontRoutes((call) => {
      switch (call.url.pathname) {
        case "/api/tree": return envelopeOf(playgroundTree);
        case "/api/doc": return envelopeOf({ path: call.url.searchParams.get("path"), topic: "playground", subject: "01-strings", doc_kind: "post", form: "post", markdown: "# 문자열\n\n본문" });
        case "/api/learning/path": return envelopeOf({
          id: "playground/redis", name: "redis", progress: "loaded", content_sha: "d".repeat(40), next_topic: { topic: "playground/redis/01-strings", name: "01-strings" },
          topics: ["01-strings", "02-lists"].map((name) => ({
            topic: `playground/redis/${name}`, name, kind: "quiz", state: "not_started", questions_total: 3, questions_answered: 0, questions_correct: 0,
          })),
        });
        case "/api/chat/history": return envelopeOf({ messages: [] });
        case "/api/owner": return envelopeOf({ owner: false });
        default: return rejectionOf(404, "not_found");
      }
    }));
    render(await WikiPage({ params: Promise.resolve({ slug: ["playground", "redis", "01-strings"] }) }));
    await settle(200);
    expect(screen.getByRole("navigation", { name: "학습 경로" })).toHaveTextContent("redis 경로의 1 번째 (전체 2)");
    expect(studyLinks()).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /^다음 편/ })).toBeNull();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(studyTopicCalls()).toHaveLength(0);
  });
});

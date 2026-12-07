// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BackendError, backendGet, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * 절 단위 학습 프로세스 — 조각 1(S1)의 front: 정리 글을 절마다 그리기 · 목차 · "이 절에 질문" · 채팅의 대상 절.
 * 정본: 명세 `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md`(study-note)의 "조각 1 의 계약" — front 와 backend 의 응답 꼴.
 * 준비는 `page.test.tsx` 의 관례 그대로(가짜 backendGet · 가짜 fetch) — 쪽(서버 컴포넌트)을 그려 역할 · 이름 · 글자 · 보낸 요청만 본다.
 * 절은 서버가 `GET /api/doc/sections?path=<정리 글>` 로 받는다. backendGet 으로 부르든 fetch 로 부르든 가짜는 같은 답을 준다(받은 요청도 함께 센다).
 * DOM 의 약속은 `TESTING-section-study.md`.
 */

// 부하가 큰 기계에서(다른 빌드와 함께) 기다림이 5초까지 갈 수 있다 — 테스트 하나의 기한은 그 몇 배로
vi.setConfig({ testTimeout: 20_000 });

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-sectiontest01" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };

// ---- 가짜 글 저장소 ----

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

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const PROCESS_TOPIC = "cs/os/process";
const THREAD_TOPIC = "cs/os/thread";
const PROCESS_SUMMARY = `${PROCESS_TOPIC}/2-summary.md`;
const THREAD_SUMMARY = `${THREAD_TOPIC}/2-summary.md`;
const HISTORY_TOPIC = "history/01-war";

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], {
        subject: false,
        children: [
          treeNode("cs/os", ["README.md"], {
            subject: false,
            children: [treeNode(PROCESS_TOPIC, CHAPTER_FILES, { subject: true }), treeNode(THREAD_TOPIC, CHAPTER_FILES, { subject: true })],
          }),
          treeNode("cs/gc-tuning", ["gc-tuning.md"], { subject: true }),
        ],
      }),
      treeNode("history", ["README.md"], { subject: false, children: [treeNode(HISTORY_TOPIC, ["war.md"], { subject: true })] }),
      treeNode("languages", [], { subject: false, children: [treeNode("languages/basics", CHAPTER_FILES, { subject: true })] }),
    ],
  }),
};

interface Section { id: string; title: string; parent_title: string | null; level: number; markdown: string }

/** 프로세스 정리 글의 절 — 머리말(intro) · `###` 없는 `##` · `###` 둘을 둔 `##` · 코드 블록 · 표 · 다른 주제로 가는 링크 */
const PROCESS_SECTIONS: Section[] = [
  { id: "intro", title: "프로세스 정리", parent_title: null, level: 1,
    markdown: "# 프로세스 정리\n\n머리말낱말: 이 글은 프로세스를 다룬다.\n\n" },
  { id: "a1b2c3d4", title: "해결하는 문제", parent_title: null, level: 2,
    markdown: "## 해결하는 문제\n\n문제낱말: 여러 프로그램을 한 CPU 에서 돌린다.\n\n" },
  { id: "b2c3d4e5", title: "프로세스의 상태", parent_title: null, level: 2,
    markdown: "## 프로세스의 상태\n\n상태머리낱말: 프로세스는 상태를 오간다.\n\n" },
  { id: "c3d4e5f6", title: "준비 상태", parent_title: "프로세스의 상태", level: 3,
    markdown: "### 준비 상태\n\n준비낱말: CPU 를 기다린다.\n\n```c\nint ready_queue_length = 0;\n## 코드 안의 머리\n```\n\n" },
  { id: "d4e5f6a7", title: "실행 상태", parent_title: "프로세스의 상태", level: 3,
    markdown: "### 실행 상태\n\n실행낱말: CPU 를 쓴다.\n\n| 상태 | 뜻 |\n|---|---|\n| running | 실행 중 |\n\n" },
  { id: "e5f6a7b8", title: "관련 주제", parent_title: null, level: 2,
    markdown: "## 관련 주제\n\n관련낱말: [스레드 주제](../thread/)\n" },
];
/** 각 절의 본문에만 있는 낱말 — 차례대로 */
const BODY_WORDS = ["머리말낱말", "문제낱말", "상태머리낱말", "준비낱말", "실행낱말", "관련낱말"];

const THREAD_SECTIONS: Section[] = [
  { id: "intro", title: "스레드 정리", parent_title: null, level: 1, markdown: "# 스레드 정리\n\n스레드머리말낱말\n\n" },
  { id: "f6a7b8c9", title: "스레드란", parent_title: null, level: 2, markdown: "## 스레드란\n\n스레드낱말: 실행의 흐름이다.\n" },
];

const SECTIONS_BY_PATH: Record<string, Section[]> = { [PROCESS_SUMMARY]: PROCESS_SECTIONS, [THREAD_SUMMARY]: THREAD_SECTIONS };
const whole = (sections: Section[]) => sections.map((section) => section.markdown).join("");

const MARKDOWN_BY_PATH: Record<string, string> = {
  "cs/README.md": "cs 폴더의 README 글",
  "cs/os/README.md": "운영체제 폴더의 README 글",
  [PROCESS_SUMMARY]: whole(PROCESS_SECTIONS),
  [THREAD_SUMMARY]: whole(THREAD_SECTIONS),
  "cs/gc-tuning/gc-tuning.md": "## 단일 기록\n\n단일 기록 글: GC 튜닝",
  "history/README.md": "history 폴더의 README 글",
  [`${HISTORY_TOPIC}/war.md`]: "## 전쟁\n\nhistory 의 편 글",
  "languages/basics/1-question.md": "언어 질문 글",
  "languages/basics/2-summary.md": "## 언어\n\n언어 정리 글",
  "languages/basics/3-answer.md": "언어 정답 글",
};

function documentOf(docPath: string): DocData | undefined {
  const markdown = MARKDOWN_BY_PATH[docPath];
  if (markdown === undefined) return undefined;
  const segments = docPath.split("/");
  return {
    path: docPath, topic: segments[0], subject: segments[segments.length - 2] ?? segments[0],
    doc_kind: KIND_BY_FILE_NAME[segments[segments.length - 1]] ?? "post", form: "chapter", markdown,
  };
}

// ---- `GET /api/doc/sections` 의 답 ----

type SectionsOutcome = { status: number; body: unknown };
/** 받는 꼴(정상) · 옛 backend(Spring 의 기본 404 몸) · 닿지 못함 · 꼴이 틀린 답 — 테스트마다 갈아 끼운다 */
let sectionsOutcome: (path: string) => SectionsOutcome;
/** 서버(backendGet · fetch)와 브라우저(front 의 중계) 어디서든 `/api/doc/sections` 를 부른 경로 */
let sectionsRequests: string[];

const normalSections = (path: string): SectionsOutcome => {
  const sections = SECTIONS_BY_PATH[path];
  if (sections === undefined) return { status: 404, body: { success: false, error: { code: "not_found" } } };
  return { status: 200, body: { success: true, data: { path, at: "a".repeat(40), sections } } };
};
const OLD_BACKEND_404: SectionsOutcome = {
  status: 404, body: { timestamp: "2026-12-07T11:00:00.000+00:00", status: 404, error: "Not Found", path: "/api/doc/sections" },
};
const UNREACHABLE_503: SectionsOutcome = { status: 503, body: { success: false, error: { code: "backend_unreachable" } } };
const sectionsData = (data: unknown): SectionsOutcome => ({ status: 200, body: { success: true, data } });

/** backendGet 의 규칙 그대로 — 봉투가 아니면 invalid_envelope · 거절이면 그 코드 · 성공이면 data */
function asBackendGet(outcome: SectionsOutcome): unknown {
  const body = outcome.body as { success?: unknown; data?: unknown; error?: { code?: string } };
  if (typeof body?.success !== "boolean") throw new BackendError("invalid_envelope", outcome.status);
  if (!body.success) throw new BackendError(body.error?.code ?? "unknown", outcome.status);
  return body.data;
}

async function fakeBackendGet(path: string): Promise<unknown> {
  if (path === "/api/tree") return TREE;
  const url = new URL(path, "http://backend.test");
  const docPath = url.searchParams.get("path") ?? "";
  if (url.pathname === "/api/doc/sections") {
    sectionsRequests.push(docPath);
    return asBackendGet(sectionsOutcome(docPath));
  }
  if (url.pathname !== "/api/doc") throw new BackendError("not_found", 404);
  const document = documentOf(docPath);
  if (document === undefined) throw new BackendError("not_found", 404);
  return document;
}

// ---- 브라우저가 부르는 front 의 `/api/…` ----

const LOCAL_ANSWER = "절을 보고 한 답";
const CLAUDE_ANSWER = "Claude 가 절을 보고 한 답";
let owner: boolean;
let calls: BackendCall[];

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function quizQuestionsResponse(topic: string): Response {
  return backendResponse(200, { success: true, data: {
    topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문: 문맥 교환은 언제 일어나는가?", hash: "e".repeat(64), status: null }],
  } });
}

/** 미리보기 창이 `<경로>.md` 로 묻는 주제 링크 — 그 주제의 정리 글을 답한다(front 의 `/api/doc` 중계와 같은 꼴) */
function paneDocResponse(path: string): Response {
  const topicPath = path.replace(/\.md$/, "");
  const document = documentOf(path) ?? documentOf(`${topicPath}/2-summary.md`);
  return document ? backendResponse(200, { success: true, data: document }) : backendRejection(404, "not_found");
}

beforeEach(() => {
  sectionsOutcome = normalSections;
  sectionsRequests = [];
  owner = false;
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  ({ calls } = fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc/sections": {
        const path = call.url.searchParams.get("path") ?? "";
        sectionsRequests.push(path);
        const outcome = sectionsOutcome(path);
        return backendResponse(outcome.status, outcome.body);
      }
      case "/api/doc": return paneDocResponse(call.url.searchParams.get("path") ?? "");
      case "/api/quiz/questions": return quizQuestionsResponse(call.url.searchParams.get("topic") ?? "");
      case "/api/owner": return backendResponse(200, { success: true, data: { owner } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": return sse([["token", { text: LOCAL_ANSWER }], ["done", {}]]);
      case "/api/chat/escalate": return backendResponse(200, { success: true, data: { answer: CLAUDE_ANSWER, truncated: false } });
      default: return backendRejection(404, "unexpected_path");
    }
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

async function pageOf(path: string) {
  return WikiPage({ params: Promise.resolve({ slug: path.split("/") }) });
}
async function renderWikiPage(path: string) {
  return render(await pageOf(path));
}

// ---- 화면을 읽는 도우미 ----

const summaryRegion = () => screen.getByRole("region", { name: "정리" });
const chatRegion = () => screen.getByRole("region", { name: "문서에게 질문" });
const sectionElement = (id: string) => document.getElementById(`s-${id}`);
const renderedSectionIds = () => Array.from(document.querySelectorAll<HTMLElement>("section[id^='s-']")).map((element) => element.id);
const tableOfContents = () => within(summaryRegion()).getByRole("navigation", { name: "목차" });
const askButtonName = (title: string) => `이 절에 질문: ${title}`;
const askButton = (title: string) => screen.getByRole("button", { name: askButtonName(title) });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

/** 절로 그린 화면이 설 때까지 — 절 하나가 보이면 */
async function renderSectionedPage(path = PROCESS_TOPIC) {
  const view = await renderWikiPage(path);
  await waitFor(() => expect(sectionElement((SECTIONS_BY_PATH[`${path}/2-summary.md`] ?? PROCESS_SECTIONS)[1].id)).not.toBeNull(), WAIT);
  return view;
}

/** 목차가 펼쳐져 있게 — 처음 상태는 보지 않는다 */
async function openTableOfContents(user: ReturnType<typeof userEvent.setup>) {
  const toggle = within(tableOfContents()).getByRole("button", { name: /목차/ });
  if (toggle.getAttribute("aria-expanded") !== "true") await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/** 채팅 칸에 질문을 보내고 답을 기다린다 — 보낸 `POST /api/chat` 의 본문(JSON) */
async function askInChat(user: ReturnType<typeof userEvent.setup>, question: string) {
  const before = chatPosts("/api/chat").length;
  await user.type(within(chatRegion()).getByRole("textbox"), question);
  await user.click(within(chatRegion()).getByRole("button", { name: "보내기" }));
  await waitFor(() => expect(chatPosts("/api/chat")).toHaveLength(before + 1), WAIT);
  await within(chatRegion()).findAllByText(LOCAL_ANSWER, undefined, WAIT);
  return chatPosts("/api/chat")[before];
}
const chatPosts = (pathname: string) =>
  calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map((call) => JSON.parse(call.body) as Record<string, unknown>);

/** 절로 그리지 않은 화면 — 정리 글은 한 덩어리로 다 있고 목차 · 단추 · 절의 section 이 없다 */
async function expectWholeSummaryWithoutSections() {
  await settle();
  const summary = summaryRegion();
  for (const word of BODY_WORDS) expect(summary.textContent).toContain(word);
  expect(within(summary).getByRole("heading", { name: "프로세스의 상태" })).toBeVisible();
  expect(within(summary).queryByRole("navigation", { name: "목차" })).toBeNull();
  expect(screen.queryAllByRole("button", { name: /이 절에 질문/ })).toEqual([]);
  expect(renderedSectionIds()).toEqual([]);
}

// ---- 테스트 ----

describe("주제 화면 — 정리 글을 절마다 그린다", () => {
  it("퀴즈 주제면 서버가 정리 글의 절을 받는다 — path 는 정리 글", async () => {
    await renderSectionedPage();
    expect(sectionsRequests).toEqual([PROCESS_SUMMARY]);
  });

  it("절마다 section 하나(id 는 s-<절의 id>)이고 그 차례가 응답의 차례다", async () => {
    await renderSectionedPage();
    expect(renderedSectionIds()).toEqual(PROCESS_SECTIONS.map((section) => `s-${section.id}`));
  });

  it("intro 가 아닌 절은 그 제목을 이름으로 한 region 이다", async () => {
    await renderSectionedPage();
    for (const section of PROCESS_SECTIONS.filter((each) => each.id !== "intro")) {
      expect(screen.getByRole("region", { name: section.title })).toBe(sectionElement(section.id));
    }
  });

  it("절의 section 은 다른 절의 section 안에 들지 않는다(### 절도 부모 ## 절과 나란히)", async () => {
    await renderSectionedPage();
    for (const section of PROCESS_SECTIONS) {
      expect(sectionElement(section.id)!.parentElement!.closest("section[id^='s-']"), section.id).toBeNull();
    }
  });

  it("각 절의 본문 낱말이 제 절 안에 있고, 정리 영역의 글에 원문의 차례대로 있다", async () => {
    await renderSectionedPage();
    PROCESS_SECTIONS.forEach((section, index) => {
      expect(sectionElement(section.id)!.textContent, section.id).toContain(BODY_WORDS[index]);
    });
    const text = summaryRegion().textContent ?? "";
    const positions = BODY_WORDS.map((word) => text.indexOf(word));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
  });

  it("절의 머리 줄이 그 절 안의 제목(heading)으로 그려진다", async () => {
    await renderSectionedPage();
    expect(within(sectionElement("b2c3d4e5")!).getByRole("heading", { level: 2, name: "프로세스의 상태" })).toBeVisible();
    expect(within(sectionElement("c3d4e5f6")!).getByRole("heading", { level: 3, name: "준비 상태" })).toBeVisible();
  });

  it("코드 블록은 지금처럼 강조된 코드로 그려지고, 울타리 안의 ## 줄은 제목이 아니다", async () => {
    await renderSectionedPage();
    const ready = sectionElement("c3d4e5f6")!;
    const code = ready.querySelector("pre code");
    expect(code).not.toBeNull();
    expect(code!.className).toContain("language-c");
    expect(code!.textContent).toContain("int ready_queue_length = 0;");
    expect(code!.textContent).toContain("## 코드 안의 머리");
    expect(within(ready).queryByRole("heading", { name: "코드 안의 머리" })).toBeNull();
  });

  it("표는 지금처럼 표로 그려진다", async () => {
    await renderSectionedPage();
    const running = sectionElement("d4e5f6a7")!;
    const table = within(running).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "상태" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "running" })).toBeInTheDocument();
  });
});

describe("주제 화면 — 목차", () => {
  it("정리 영역 안, 첫 절보다 앞에 이름이 '목차'인 navigation 이 있다", async () => {
    await renderSectionedPage();
    const toc = tableOfContents();
    expect(toc.compareDocumentPosition(sectionElement("a1b2c3d4")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("intro 가 아닌 절마다 #s-<id> 로 가는 링크가 절의 차례대로 있다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    const links = within(tableOfContents()).getAllByRole("link");
    const expected = PROCESS_SECTIONS.filter((section) => section.id !== "intro");
    expect(links.map((link) => link.textContent)).toEqual(expected.map((section) => section.title));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(expected.map((section) => `#s-${section.id}`));
  });

  it("intro 는 목차에 없다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    const hrefs = within(tableOfContents()).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("#s-intro");
  });

  it("level 3 절의 링크는 부모 level 2 절의 항목 아래 들여 쓴 목록에 있다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    const toc = tableOfContents();
    for (const title of ["준비 상태", "실행 상태"]) {
      const childItem = within(toc).getByRole("link", { name: title }).closest("li")!;
      const parentItem = childItem.parentElement!.closest("li");
      expect(parentItem, title).not.toBeNull();
      expect(within(parentItem!).getAllByRole("link")[0]).toHaveTextContent("프로세스의 상태");
    }
  });

  it("level 2 절의 링크는 다른 항목 아래에 들지 않는다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    for (const title of ["해결하는 문제", "프로세스의 상태", "관련 주제"]) {
      const item = within(tableOfContents()).getByRole("link", { name: title }).closest("li")!;
      expect(item.parentElement!.closest("li"), title).toBeNull();
    }
  });

  it("목차는 접고 펼 수 있다 — 단추의 aria-expanded 가 바뀌고 접으면 링크가 접근성 트리에 없다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    const toggle = within(tableOfContents()).getByRole("button", { name: /목차/ });
    expect(within(tableOfContents()).getAllByRole("link").length).toBeGreaterThan(0);
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(tableOfContents()).queryAllByRole("link")).toEqual([]);
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(tableOfContents()).getAllByRole("link").length).toBeGreaterThan(0);
  });
});

describe("주제 화면 — '이 절에 질문'과 채팅의 대상 절", () => {
  it("intro 가 아닌 절마다 그 절 안에 '이 절에 질문: <제목>' 단추가 있다", async () => {
    await renderSectionedPage();
    for (const section of PROCESS_SECTIONS.filter((each) => each.id !== "intro")) {
      expect(within(sectionElement(section.id)!).getByRole("button", { name: askButtonName(section.title) })).toBeVisible();
    }
  });

  it("누르면 채팅 칸 머리에 '대상: <절 제목>'과 '대상 풀기' 단추가 생긴다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    expect(chatRegion().textContent).not.toContain("대상:");
    expect(within(chatRegion()).queryByRole("button", { name: "대상 풀기" })).toBeNull();
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatRegion().textContent).toContain("대상: 준비 상태"), WAIT);
    expect(within(chatRegion()).getByRole("button", { name: "대상 풀기" })).toBeVisible();
  });

  it("누른 뒤 초점이 채팅의 입력 칸에 있다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("실행 상태"));
    await waitFor(() => expect(within(chatRegion()).getByRole("textbox")).toHaveFocus(), WAIT);
  });

  it("그 뒤 보내는 질문의 본문에 section_id 가 그 절의 id 다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    const body = await askInChat(user, "준비 상태는 언제 끝나나?");
    expect(body).toEqual({ doc_path: PROCESS_SUMMARY, question: "준비 상태는 언제 끝나나?", section_id: "c3d4e5f6" });
  });

  it("Claude 로 넘기는 요청의 본문에도 section_id 가 그 절의 id 다", async () => {
    owner = true;
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    await askInChat(user, "준비 상태는 언제 끝나나?");
    await user.click(await within(chatRegion()).findByRole("button", { name: "더 정확한 답변 (Claude)" }, WAIT));
    await within(chatRegion()).findByText(CLAUDE_ANSWER, undefined, WAIT);
    expect(chatPosts("/api/chat/escalate")).toEqual([
      { doc_path: PROCESS_SUMMARY, question: "준비 상태는 언제 끝나나?", section_id: "c3d4e5f6" },
    ]);
  });

  it("다른 절의 단추를 누르면 대상이 그 절로 바뀐다(머리 · 요청 모두)", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatRegion().textContent).toContain("대상: 준비 상태"), WAIT);
    await user.click(askButton("해결하는 문제"));
    await waitFor(() => expect(chatRegion().textContent).toContain("대상: 해결하는 문제"), WAIT);
    expect(chatRegion().textContent).not.toContain("대상: 준비 상태");
    const body = await askInChat(user, "왜 여러 프로그램인가?");
    expect(body.section_id).toBe("a1b2c3d4");
  });

  it("'대상 풀기'를 누르면 머리의 대상이 사라지고 본문에 section_id 칸이 없다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    await user.click(await within(chatRegion()).findByRole("button", { name: "대상 풀기" }, WAIT));
    await waitFor(() => expect(chatRegion().textContent).not.toContain("대상:"), WAIT);
    expect(within(chatRegion()).queryByRole("button", { name: "대상 풀기" })).toBeNull();
    const body = await askInChat(user, "글 전체에 대해");
    expect(body).toEqual({ doc_path: PROCESS_SUMMARY, question: "글 전체에 대해" });
    expect(Object.keys(body)).not.toContain("section_id");
  });

  it("대상이 없으면 본문은 지금과 같다 — doc_path · question 뿐이고 section_id 칸이 없다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    const body = await askInChat(user, "프로세스란?");
    expect(body).toEqual({ doc_path: PROCESS_SUMMARY, question: "프로세스란?" });
    expect(Object.keys(body)).not.toContain("section_id");
  });

  it("다른 주제로 옮기면(다른 정리 글) 앞 주제의 대상 절이 남지 않는다", async () => {
    const user = userEvent.setup();
    const view = await renderSectionedPage(PROCESS_TOPIC);
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatRegion().textContent).toContain("대상: 준비 상태"), WAIT);
    view.rerender(await pageOf(THREAD_TOPIC));
    await waitFor(() => expect(sectionElement("f6a7b8c9")).not.toBeNull(), WAIT);
    await settle();
    expect(chatRegion().textContent).not.toContain("대상:");
    const body = await askInChat(user, "스레드란?");
    expect(body).toEqual({ doc_path: THREAD_SUMMARY, question: "스레드란?" });
  });
});

describe("주제 화면 — 절을 받지 못하면 지금처럼 한 덩어리", () => {
  it.each<[string, SectionsOutcome]>([
    ["옛 backend(경로가 없어 Spring 의 기본 404)", OLD_BACKEND_404],
    ["backend 에 닿지 못함(503)", UNREACHABLE_503],
    ["거절(404 not_found)", { status: 404, body: { success: false, error: { code: "not_found" } } }],
    ["빈 목록", sectionsData({ path: PROCESS_SUMMARY, at: "a".repeat(40), sections: [] })],
  ])("%s 이면 글을 한 덩어리로 그리고 목차 · 단추가 없다", async (_label, outcome) => {
    sectionsOutcome = () => outcome;
    await renderWikiPage(PROCESS_TOPIC);
    await expectWholeSummaryWithoutSections();
    expect(screen.getByRole("region", { name: "퀴즈" })).toBeInTheDocument();
    expect(within(chatRegion()).getByRole("button", { name: "보내기" })).toBeVisible();
  });

  it("옛 backend 에서도 채팅의 본문은 지금과 같다(section_id 칸이 없다)", async () => {
    sectionsOutcome = () => OLD_BACKEND_404;
    const user = userEvent.setup();
    await renderWikiPage(PROCESS_TOPIC);
    await expectWholeSummaryWithoutSections();
    const body = await askInChat(user, "프로세스란?");
    expect(body).toEqual({ doc_path: PROCESS_SUMMARY, question: "프로세스란?" });
  });
});

describe("주제 화면 — 절의 꼴을 검사한다", () => {
  const withItem = (index: number, change: Record<string, unknown>) =>
    sectionsData({ path: PROCESS_SUMMARY, at: "a".repeat(40), sections: PROCESS_SECTIONS.map((section, position) => position === index ? { ...section, ...change } : section) });

  it.each<[string, SectionsOutcome]>([
    ["sections 가 배열이 아님", sectionsData({ path: PROCESS_SUMMARY, at: "a".repeat(40), sections: "절" })],
    ["sections 칸이 없음", sectionsData({ path: PROCESS_SUMMARY, at: "a".repeat(40) })],
    ["data 가 null", sectionsData(null)],
    ["한 절의 id 가 숫자", withItem(2, { id: 1234 })],
    ["한 절의 id 가 없음", withItem(2, { id: undefined })],
    ["한 절의 markdown 이 null", withItem(3, { markdown: null })],
    ["한 절의 markdown 이 객체", withItem(3, { markdown: { text: "글" } })],
    ["한 절의 level 이 0", withItem(4, { level: 0 })],
    ["한 절의 level 이 4", withItem(4, { level: 4 })],
    ["한 절의 level 이 글자 '2'", withItem(1, { level: "2" })],
  ])("%s 이면 받지 못한 것으로 보고 한 덩어리로 그린다", async (_label, outcome) => {
    sectionsOutcome = () => outcome;
    await renderWikiPage(PROCESS_TOPIC);
    await expectWholeSummaryWithoutSections();
  });

  it("제목에 HTML 이 들어도 글자로 그린다 — 목차 · 단추 · 채팅의 머리 어디에도 요소가 생기지 않는다", async () => {
    const htmlTitle = "<img src=\"x\" onerror=\"alert(1)\">실행 상태";
    sectionsOutcome = (path) => path === PROCESS_SUMMARY
      ? sectionsData({ path, at: "a".repeat(40), sections: PROCESS_SECTIONS.map((section) => section.id === "d4e5f6a7"
        ? { ...section, title: htmlTitle, markdown: `### ${htmlTitle}\n\n실행낱말: CPU 를 쓴다.\n\n` } : section) })
      : normalSections(path);
    const user = userEvent.setup();
    await renderSectionedPage();
    await openTableOfContents(user);
    expect(within(tableOfContents()).getByRole("link", { name: htmlTitle })).toHaveAttribute("href", "#s-d4e5f6a7");
    await user.click(askButton(htmlTitle));
    await waitFor(() => expect(chatRegion().textContent).toContain(`대상: ${htmlTitle}`), WAIT);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("주제 화면 — 정리 가리기와 B 창은 지금과 같다", () => {
  it("'정리 가리고 풀기'는 목차 · 절 · 단추까지 정리 글 전체를 가리고, 다시 누르면 돌아온다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    const fold = screen.getByRole("button", { name: "정리 가리고 풀기" });
    await user.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("navigation", { name: "목차" })).toBeNull();
    expect(screen.queryByRole("region", { name: "프로세스의 상태" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /이 절에 질문/ })).toEqual([]);
    await user.click(fold);
    expect(tableOfContents()).toBeVisible();
    expect(askButton("프로세스의 상태")).toBeVisible();
  });

  it("절 안의 주제 링크는 지금처럼 B 창을 열고 — 그동안 정리 접기는 누를 수 없고 원래 칸은 숨는다 — B 창의 글은 절을 부르지 않는다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(within(sectionElement("e5f6a7b8")!).getByRole("link", { name: "스레드 주제" }));
    expect(await screen.findByRole("button", { name: "닫기 (ESC)" }, WAIT)).toBeInTheDocument();
    await screen.findByRole("tablist", { name: "질문과 채팅" }, WAIT);
    expect(screen.getByRole("button", { name: "정리 가리고 풀기" })).toBeDisabled();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(screen.queryByRole("region", { name: "문서에게 질문" })).toBeNull();
    expect(calls.some((call) => call.url.pathname === "/api/doc" && call.url.searchParams.get("path") === "cs/os/thread.md")).toBe(true);
    await settle();
    expect(sectionsRequests).toEqual([PROCESS_SUMMARY]);
    await user.click(screen.getByRole("button", { name: "닫기 (ESC)" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "문서에게 질문" })).toBeInTheDocument(), WAIT);
    expect(askButton("준비 상태")).toBeVisible();
  });
});

describe("범위 밖의 화면은 절을 부르지 않는다", () => {
  it.each([
    ["단일 글의 분할 리더(cs 아래의 단일 기록)", "cs/gc-tuning", "단일 기록 글: GC 튜닝"],
    ["history 의 편(단일 글)", HISTORY_TOPIC, "history 의 편 글"],
    ["cs 가 아닌 묶음 주제", "languages/basics", "언어 정리 글"],
    ["폴더의 README", "cs/os", "운영체제 폴더의 README 글"],
  ])("%s 는 /api/doc/sections 를 부르지 않고 목차 · 단추가 없다", async (_label, path, text) => {
    await renderWikiPage(path);
    await settle();
    expect(document.body.textContent).toContain(text);
    expect(sectionsRequests).toEqual([]);
    expect(screen.queryByRole("navigation", { name: "목차" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /이 절에 질문/ })).toEqual([]);
  });
});

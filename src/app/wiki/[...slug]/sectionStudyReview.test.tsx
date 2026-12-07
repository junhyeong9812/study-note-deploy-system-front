// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { BackendError, backendGet, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { SUMMARY_KEY } from "@/features/quiz/lib/summaryFold";
import WikiPage from "@/app/wiki/[...slug]/page";

/*
 * 절 단위 학습 프로세스 — 조각 1(S1)의 리뷰 반영(쪽 전체를 그려 본다 — 준비는 `sectionStudy.test.tsx` 의 관례 그대로).
 * 목차의 처음(접힘 · 서버의 HTML 부터 · 절의 수) · 누른 자리를 잃지 않음(초점의 preventScroll · 알림과 "질문 칸으로 가기") ·
 * 초점(답을 받는 중 · 대상 풀기 · 같은 절 · 입력 칸에 글 · B 창) · 주소의 조각(#s-…) · 원문을 두 번 싣지 않음 · 실습 자리의 key ·
 * 첫 `##` 앞의 `###` 의 목차.
 */

vi.setConfig({ testTimeout: 20_000 });

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-sectionreview" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
const TOPIC = "cs/os/process";
const OTHER_TOPIC = "cs/os/thread";
const SUMMARY_PATH = `${TOPIC}/2-summary.md`;
const OTHER_SUMMARY_PATH = `${OTHER_TOPIC}/2-summary.md`;
const KIND_BY_FILE_NAME: Record<string, string> = { "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme" };

function treeNode(path: string, fileNames: string[], subject: boolean, children: TreeNode[] = []): TreeNode {
  const segments = path.split("/");
  return {
    name: path === "" ? "" : segments[segments.length - 1], path, prev: path === "" ? null : segments.slice(0, -1).join("/"),
    is_subject: subject, children,
    docs: fileNames.map((fileName) => ({ path: `${path}/${fileName}`, doc_kind: KIND_BY_FILE_NAME[fileName] ?? "post", form: "chapter" })),
  };
}
const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], false, [treeNode("cs", ["README.md"], false, [
    treeNode("cs/os", ["README.md"], false, [treeNode(TOPIC, CHAPTER_FILES, true), treeNode(OTHER_TOPIC, CHAPTER_FILES, true)]),
  ])]),
};

interface Section { id: string; title: string; parent_title: string | null; level: number; markdown: string }
const SECTIONS: Section[] = [
  { id: "intro", title: "프로세스 정리", parent_title: null, level: 1, markdown: "# 프로세스 정리\n\n머리말낱말\n\n" },
  { id: "a1b2c3d4", title: "해결하는 문제", parent_title: null, level: 2, markdown: "## 해결하는 문제\n\n문제낱말\n\n" },
  { id: "b2c3d4e5", title: "프로세스의 상태", parent_title: null, level: 2, markdown: "## 프로세스의 상태\n\n상태낱말\n\n" },
  { id: "c3d4e5f6", title: "준비 상태", parent_title: "프로세스의 상태", level: 3, markdown: "### 준비 상태\n\n준비낱말\n\n" },
  { id: "e5f6a7b8", title: "관련 주제", parent_title: null, level: 2, markdown: "## 관련 주제\n\n[스레드 주제](../thread/)\n" },
];
/** 첫 `##` 앞에 `###` 둘이 이어 오는 글 */
const LEADING_SUBSECTION: Section[] = [
  { id: "intro", title: "스레드 정리", parent_title: null, level: 1, markdown: "# 스레드 정리\n\n" },
  { id: "f1f1f1f1", title: "앞선 세부", parent_title: null, level: 3, markdown: "### 앞선 세부\n\n앞선낱말\n\n" },
  { id: "f4f4f4f4", title: "앞선 세부 둘", parent_title: null, level: 3, markdown: "### 앞선 세부 둘\n\n앞선둘낱말\n\n" },
  { id: "f2f2f2f2", title: "본론", parent_title: null, level: 2, markdown: "## 본론\n\n본론낱말\n\n" },
  { id: "f3f3f3f3", title: "본론 세부", parent_title: "본론", level: 3, markdown: "### 본론 세부\n\n세부낱말\n" },
];
const whole = (sections: Section[]) => sections.map((section) => section.markdown).join("");

let sectionsByPath: Record<string, Section[] | "old-backend">;
let chatGate: Promise<void> | null;

async function fakeBackendGet(path: string): Promise<unknown> {
  if (path === "/api/tree") return TREE;
  const url = new URL(path, "http://backend.test");
  const docPath = url.searchParams.get("path") ?? "";
  if (url.pathname === "/api/doc/sections") {
    const sections = sectionsByPath[docPath];
    if (sections === undefined) throw new BackendError("not_found", 404);
    if (sections === "old-backend") throw new BackendError("invalid_envelope", 404);
    return { path: docPath, at: "a".repeat(40), sections };
  }
  const markdownByPath: Record<string, string> = { [SUMMARY_PATH]: whole(SECTIONS), [OTHER_SUMMARY_PATH]: whole(LEADING_SUBSECTION) };
  const markdown = markdownByPath[docPath];
  if (url.pathname !== "/api/doc" || markdown === undefined) throw new BackendError("not_found", 404);
  return { path: docPath, topic: "cs", subject: "os", doc_kind: "summary", form: "chapter", markdown } satisfies DocData;
}

function sse(text: string): Response {
  return new Response(`event:token\ndata:${JSON.stringify({ text })}\n\nevent:done\ndata:{}\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } });
}

beforeEach(() => {
  sectionsByPath = { [SUMMARY_PATH]: SECTIONS, [OTHER_SUMMARY_PATH]: LEADING_SUBSECTION };
  chatGate = null;
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  fakeFrontRoutes(async (call: BackendCall) => {
    switch (call.url.pathname) {
      case "/api/doc": {
        const path = (call.url.searchParams.get("path") ?? "").replace(/\.md$/, "/2-summary.md");
        return backendResponse(200, { success: true, data: await fakeBackendGet(`/api/doc?path=${encodeURIComponent(path)}`) });
      }
      case "/api/quiz/questions": return backendResponse(200, { success: true, data: {
        topic: TOPIC, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: "none",
        questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
      } });
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": {
        if (chatGate) await chatGate;
        return sse("답");
      }
      default: return backendRejection(404, "unexpected_path");
    }
  });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  scrollIntoView.mockClear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const pageOf = (path: string) => WikiPage({ params: Promise.resolve({ slug: path.split("/") }) });
const summaryRegion = () => screen.getByRole("region", { name: "정리" });
const chatRegion = () => screen.getByRole("region", { name: "문서에게 질문" });
const chatInput = () => within(chatRegion()).getByRole("textbox");
const askButton = (title: string) => screen.getByRole("button", { name: `이 절에 질문: ${title}` });
const contentsToggle = () => within(screen.getByRole("navigation", { name: "목차" })).getByRole("button", { name: /목차/ });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

async function renderSectionedPage(path = TOPIC) {
  const view = render(await pageOf(path));
  await waitFor(() => expect(document.querySelector("section[id^='s-']:not(#s-intro)")).not.toBeNull(), WAIT);
  await settle();
  return view;
}

/** 쪽의 요소 나무에서 props 에 `key` 가 든 요소를 찾는다 — CsTopicView 의 props */
function findElement(node: unknown, accept: (element: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (!isValidElement(node)) return null;
  const element = node as ReactElement<Record<string, unknown>>;
  if (accept(element)) return element;
  for (const value of Object.values(element.props ?? {})) {
    const found = findElement(value, accept);
    if (found) return found;
  }
  return null;
}
const csTopicProps = async (path = TOPIC) =>
  findElement(await pageOf(path), (element) => "chatDocPath" in (element.props ?? {}) && "quiz" in (element.props ?? {}))!.props;

describe("목차 — 처음은 접혀 있고 단추에 절의 수가 있다", () => {
  it("처음은 접힘(aria-expanded=false) · 링크가 접근성 트리에 없다 · 단추의 이름이 '목차 (4)'", async () => {
    await renderSectionedPage();
    expect(contentsToggle()).toHaveAttribute("aria-expanded", "false");
    expect(contentsToggle()).toHaveAccessibleName("목차 (4)");
    expect(within(screen.getByRole("navigation", { name: "목차" })).queryAllByRole("link")).toEqual([]);
  });

  it("서버의 HTML 부터 접혀 있다(마운트 뒤에 바꾸는 것이 아니다)", async () => {
    const serverModule = "react-dom/server";   // 저장소의 관례 — 타입 선언 없이 서버 렌더러를 부른다
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const html = renderToString(await pageOf(TOPIC));
    const toggle = html.match(/<button[^>]*aria-expanded="(true|false)"[^>]*>(?:(?!<\/button>).)*목차/)?.[1];
    expect(toggle).toBe("false");
    expect(html).toMatch(/<ul[^>]*hidden=""[^>]*>(?:(?!<\/ul>).)*href="#s-a1b2c3d4"/);
  });

  it("첫 ## 앞에 이어 오는 ### 들은 모두 맨 위의 항목이고(서로의 아래에 들지 않는다), 뒤의 ### 는 앞 ## 아래에 들여 쓴다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage(OTHER_TOPIC);
    await user.click(contentsToggle());
    const toc = screen.getByRole("navigation", { name: "목차" });
    for (const title of ["앞선 세부", "앞선 세부 둘"]) {
      expect(within(toc).getByRole("link", { name: title }).closest("li")!.parentElement!.closest("li"), title).toBeNull();
    }
    const nestedParent = within(toc).getByRole("link", { name: "본론 세부" }).closest("li")!.parentElement!.closest("li");
    expect(nestedParent).not.toBeNull();
    expect(within(nestedParent!).getAllByRole("link")[0]).toHaveTextContent("본론");
  });
});

describe("'이 절에 질문' — 읽던 자리를 잃지 않는다", () => {
  it("입력 칸의 초점은 preventScroll 로 주고 화면을 스크롤하지 않는다", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const user = userEvent.setup();
    await renderSectionedPage();
    scrollIntoView.mockClear();
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
    const inputFocusCalls = focus.mock.calls.filter((_call, index) => focus.mock.contexts[index] === chatInput());
    expect(inputFocusCalls.length).toBeGreaterThan(0);
    for (const [options] of inputFocusCalls) expect(options).toEqual({ preventScroll: true });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("누른 절의 단추 곁에 알림과 '질문 칸으로 가기'가 다음 누름까지 있다 · 대상 풀기로 사라진다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    expect(screen.queryByRole("status")).toBeNull();
    await user.click(askButton("준비 상태"));
    const ready = document.getElementById("s-c3d4e5f6")!;
    const notice = within(ready).getByRole("status");
    expect(notice).toHaveTextContent("질문의 대상으로 정했습니다");
    expect(within(notice).getByRole("link", { name: "질문 칸으로 가기" })).toBeVisible();
    await user.click(askButton("해결하는 문제"));
    expect(within(ready).queryByRole("status")).toBeNull();
    expect(within(document.getElementById("s-a1b2c3d4")!).getByRole("status")).toBeInTheDocument();
    await user.click(within(chatRegion()).getByRole("button", { name: "대상 풀기" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("'질문 칸으로 가기'는 질문 칸으로 스크롤하고 입력 칸에 초점을 준다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    scrollIntoView.mockClear();
    await user.click(screen.getByRole("link", { name: "질문 칸으로 가기" }));
    expect(scrollIntoView.mock.contexts).toContain(chatRegion());
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
  });
});

describe("'이 절에 질문' — 초점", () => {
  it("같은 절을 다시 눌러도 입력 칸에 초점", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
    await user.click(askButton("준비 상태"));   // 단추가 초점을 가져간다
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
  });

  it("입력 칸에 글이 있어도 초점이 가고 글은 그대로다", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.type(chatInput(), "쓰던 질문");
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
    expect(chatInput()).toHaveValue("쓰던 질문");
  });

  it("'대상 풀기'를 누르면 초점이 body 가 아니라 입력 칸", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(askButton("준비 상태"));
    await user.click(within(chatRegion()).getByRole("button", { name: "대상 풀기" }));
    expect(chatInput()).toHaveFocus();
  });

  it("답을 받는 중에 누르면 대상만 바뀌고, 답이 끝난 뒤 입력 칸에 초점", async () => {
    let release!: () => void;
    chatGate = new Promise((resolve) => { release = resolve; });
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.type(chatInput(), "질문");
    await user.click(within(chatRegion()).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(chatInput()).toBeDisabled(), WAIT);
    await user.click(askButton("준비 상태"));
    expect(chatRegion().textContent).toContain("대상: 준비 상태");
    expect(chatInput()).not.toHaveFocus();
    await act(async () => { release(); });
    await waitFor(() => expect(chatInput()).toBeEnabled(), WAIT);
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
  });

  it("B 창을 연 채 누르면 창이 닫히고 초점은 입력 칸(창을 연 링크가 아니다)", async () => {
    const user = userEvent.setup();
    await renderSectionedPage();
    await user.click(within(document.getElementById("s-e5f6a7b8")!).getByRole("link", { name: "스레드 주제" }));
    await screen.findByRole("button", { name: "닫기 (ESC)" }, WAIT);
    await user.click(askButton("준비 상태"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "닫기 (ESC)" })).toBeNull(), WAIT);
    await waitFor(() => expect(chatInput()).toHaveFocus(), WAIT);
    await settle();
    expect(chatInput()).toHaveFocus();
  });
});

describe("주소의 조각 #s-… — 정리를 가려 둔 채 열어도 그 절로", () => {
  it("마운트할 때 조각의 절이 있으면 저장된 접힘을 무시하고 펼친 뒤 그 절로 스크롤 — 저장된 값은 그대로", async () => {
    window.localStorage.setItem(SUMMARY_KEY, "0");
    window.history.replaceState(null, "", "/wiki/cs/os/process#s-c3d4e5f6");
    await renderSectionedPage();
    expect(screen.getByRole("button", { name: "정리 가리고 풀기" })).toHaveAttribute("aria-expanded", "true");
    expect(summaryRegion()).toBeVisible();
    await waitFor(() => expect(scrollIntoView.mock.contexts).toContain(document.getElementById("s-c3d4e5f6")), WAIT);
    expect(window.localStorage.getItem(SUMMARY_KEY)).toBe("0");
  });

  it("조각이 바뀌면(hashchange) 펼치고 그 절로", async () => {
    window.localStorage.setItem(SUMMARY_KEY, "0");
    await renderSectionedPage();
    expect(screen.getByRole("button", { name: "정리 가리고 풀기" })).toHaveAttribute("aria-expanded", "false");
    act(() => {
      window.history.replaceState(null, "", "/wiki/cs/os/process#s-a1b2c3d4");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "정리 가리고 풀기" })).toHaveAttribute("aria-expanded", "true"), WAIT);
    await waitFor(() => expect(scrollIntoView.mock.contexts).toContain(document.getElementById("s-a1b2c3d4")), WAIT);
    expect(window.localStorage.getItem(SUMMARY_KEY)).toBe("0");
  });

  it("없는 절의 조각이면 저장된 접힘 그대로", async () => {
    window.localStorage.setItem(SUMMARY_KEY, "0");
    window.history.replaceState(null, "", "/wiki/cs/os/process#s-ffffffff");
    await renderSectionedPage();
    expect(screen.getByRole("button", { name: "정리 가리고 풀기" })).toHaveAttribute("aria-expanded", "false");
  });
});

describe("쪽이 싣는 것", () => {
  it("절을 받았으면 정리 글의 원문을 CsTopicView 에 싣지 않는다(경로는 싣는다)", async () => {
    const props = await csTopicProps();
    expect(props.summary).toEqual({ path: SUMMARY_PATH, markdown: "" });
    expect((props.sections as Section[]).map((section) => section.id)).toEqual(SECTIONS.map((section) => section.id));
  });

  it("절을 받지 못했으면 원문을 싣는다(지금처럼 한 덩어리)", async () => {
    sectionsByPath[SUMMARY_PATH] = "old-backend";
    const props = await csTopicProps();
    expect(props.summary).toEqual({ path: SUMMARY_PATH, markdown: whole(SECTIONS) });
    expect(props.sections).toBeNull();
  });

  // key 경고는 개발 서버(서버 → 클라이언트로 넘기는 요소)에서 났다 — jsdom 에서 쪽을 그리면 재현되지 않아 요소의 key 를 직접 본다
  it("실습 자리의 요소에 key 가 있다(주제 쪽마다 뜨던 React 의 key 경고)", async () => {
    const props = await csTopicProps();
    expect((props.practice as ReactElement).key).toBe("practice");
  });
});

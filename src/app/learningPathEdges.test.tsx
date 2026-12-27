// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import {
  callsTo, envelope, learningPathReply, learningPathsData, rejection, stubSiteFetch, type SiteCall, type SiteReply,
} from "@/shared/api/fakeLearningBackend.testing";
import { reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import HomePage from "./page";
import LearnPage from "./learn/page";
import LearnPathPage from "./learn/[...path]/page";
import WikiPage from "./wiki/[...slug]/page";

/*
 * ⑩ S4 조각 1(T2) 리뷰 반영 — 학습 경로 화면의 가장자리.
 * - 기한: 홈의 카드 · cs 주제의 경로 줄은 경로 조회를 1,500ms 까지만 기다린다 — 넘으면 카드 · 줄 없이 화면이 서고 로그는 warning 한 줄.
 * - 문구: progress loaded 면 맨 위 링크 · 홈 카드는 늘 "이어서 공부: <이름>"(resume 이 null 이어도 차례의 주제), "처음부터 시작"은 none 일 때만.
 *   홈 카드는 loaded 일 때만.
 * - 쿠키: backend 에는 study_visitor 하나만(꼴 `^[A-Za-z0-9_-]{1,128}$` 일 때만) · cs 경로 줄의 호출에는 쿠키가 없다.
 * - 꼴이 틀린 답 · 조회 실패: 홈 카드 · cs 줄은 없고, `/learn` · `/learn/<경로>` 는 서고 role=status "학습 경로를 불러오지 못했습니다."
 * - cs 경로 줄의 404 not_found(옛 컬렉션)는 warning 을 남기지 않는다.
 * - 진행 막대: aria-valuemin 0 · 전체가 0 이면 aria-valuenow 0 · 폭 0%.
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers(), visitorValue: undefined as string | undefined }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf: storeOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return {
    headers: async () => nextRequest.headers,
    // visitorValue 가 있으면 cookies() 가 풀어 준 값(디코딩된 값)을 그대로 흉내 낸다
    cookies: async () => (nextRequest.visitorValue === undefined
      ? storeOf(nextRequest.headers)
      : { get: (name: string) => (name === "study_visitor" ? { name, value: nextRequest.visitorValue } : undefined) }),
  };
});
const { logMock } = vi.hoisted(() => ({ logMock: vi.fn() }));
vi.mock("@/shared/lib/logger", () => ({ log: logMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const README_TEXT = "첫 화면의 README 글";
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
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [folder("cs", [
      folder("cs/network", ["01-osi", "02-ip", "03-tcp", "04-udp", "05-dns"].map((name) => chapterTopic(`cs/network/${name}`))),
      folder("cs/foundations", [chapterTopic("cs/foundations/old-topic")]),
    ])],
  },
};

function documentReply(url: URL): Response {
  const docPath = url.searchParams.get("path") ?? "";
  if (docPath === "README.md") {
    const readme: DocData = { path: "README.md", topic: "", subject: "", doc_kind: "readme", form: "post", markdown: README_TEXT };
    return envelope(readme);
  }
  if (!docPath.endsWith("/2-summary.md")) return rejection(404, "not_found");
  const document: DocData = { path: docPath, topic: "cs", subject: "s", doc_kind: "summary", form: "chapter", markdown: `정리 글: ${docPath}` };
  return envelope(document);
}

function quizQuestions(url: URL): Response {
  return backendResponse(200, { success: true, data: {
    topic: url.searchParams.get("topic"), content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [],
    progress: "none", questions: [{ number: 1, group: null, text: "1. 퀴즈 질문", hash: "e".repeat(64), status: null }],
  } });
}

let pathsReply: SiteReply;
let pathReply: SiteReply;
/** 이 경로 이름의 서버 호출은 답하지 않는다 — 진짜 fetch 처럼 signal 이 끝나면 거절한다 */
let slowPathnames: string[] = [];
let calls: SiteCall[];

beforeEach(() => {
  pathsReply = () => envelope(learningPathsData());
  pathReply = learningPathReply();
  slowPathnames = [];
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenEdges01" });
  nextRequest.visitorValue = undefined;
  logMock.mockReset();
  const site = stubSiteFetch({
    "/api/tree": () => envelope(TREE),
    "/api/doc": documentReply,
    "/api/quiz/review": () => reviewResponse({ progress: "none", items: [] }),
    "/api/quiz/questions": quizQuestions,
    "/api/learning/paths": (url) => pathsReply(url),
    "/api/learning/path": (url) => pathReply(url),
    "/api/chat/history": () => envelope({ messages: [] }),
    "/api/owner": () => envelope({ owner: false }),
  });
  calls = site.calls;
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const pathname = new URL(String(input), "http://front.test").pathname;
    if (!slowPathnames.includes(pathname)) return site.fetchMock(input, init);
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

async function renderLearnPage() {
  const page = LearnPage as unknown as (props: unknown) => Promise<ReactElement>;
  render(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
}
function learnPathPage(segments: string[]): Promise<ReactElement> {
  const page = LearnPathPage as unknown as (props: unknown) => Promise<ReactElement>;
  return page({ params: Promise.resolve({ path: segments }), searchParams: Promise.resolve({}) });
}
async function renderTopic(path: string) {
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) }));
  await within(screen.getByRole("region", { name: "퀴즈" })).findByRole("textbox", { name: "답" });
  await settle();
}
/** 그 시간 안에 끝나지 않으면 실패 */
function within_ms<T>(milliseconds: number, work: Promise<T>): Promise<T> {
  const timeout = new Promise<never>((_resolve, reject) =>
    setTimeout(() => reject(new Error(`${milliseconds}ms 안에 끝나지 않았다`)), milliseconds));
  return Promise.race([work, timeout]);
}
const learningLogLevels = () => logMock.mock.calls.filter((call) => String(call[1]).includes("/api/learning/")).map((call) => call[2]);

describe("기한 — 홈 · cs 주제 화면은 경로 조회를 1,500ms 까지만 기다린다", () => {
  it("경로 조회가 늦어도 홈은 기한 안에 서고 카드가 없다 — 로그는 warning 한 줄", async () => {
    slowPathnames = ["/api/learning/paths"];
    const startedAt = Date.now();
    render(await within_ms(3_000, HomePage()));
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1_300);
    await settle();
    expect(screen.queryByRole("link", { name: "학습 경로 전체 보기" })).toBeNull();
    expect(screen.getByText(README_TEXT)).toBeVisible();
    expect(learningLogLevels()).toEqual(["warning"]);
  }, 10_000);

  it("경로 조회가 늦어도 cs 주제 화면은 기한 안에 서고 경로 줄이 없다", async () => {
    slowPathnames = ["/api/learning/path"];
    const page = await within_ms(3_000, WikiPage({ params: Promise.resolve({ slug: ["cs", "network", "03-tcp"] }) }));
    render(page);
    await settle();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(screen.getByRole("region", { name: "정리" })).toHaveTextContent("정리 글: cs/network/03-tcp/2-summary.md");
    expect(learningLogLevels()).toEqual(["warning"]);
  }, 10_000);
});

describe("문구 — progress 가 loaded 면 늘 '이어서 공부'", () => {
  it("/learn: 기록이 있는데 resume 이 null 이면 차례의 주제로 '이어서 공부: <이름>'", async () => {
    pathsReply = () => envelope(learningPathsData({ resume: null, progress: "loaded" }));
    await renderLearnPage();
    expect(screen.getByRole("link", { name: "이어서 공부: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
    expect(screen.queryByRole("link", { name: /^처음부터 시작/ })).toBeNull();
  });

  it("홈: 기록이 있는데 resume 이 null 이면 '이어서 공부: <차례의 주제>'", async () => {
    pathsReply = () => envelope(learningPathsData({ resume: null, progress: "loaded" }));
    render(await HomePage());
    expect(screen.getByRole("link", { name: "이어서 공부: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
  });

  it("홈: 쿠키는 있지만 기록이 없으면(progress none) '이어서 공부'가 아니라 첫 주제로 '공부 시작하기'", async () => {
    pathsReply = () => envelope(learningPathsData({ resume: null, progress: "none" }));
    render(await HomePage());
    await settle();
    expect(screen.getByRole("link", { name: "공부 시작하기: 04-cache" })).toHaveAttribute("href", "/wiki/cs/architecture/04-cache");
    expect(screen.queryByRole("link", { name: /^이어서 공부/ })).toBeNull();
  });

  it("(a) /learn: 기록을 읽지 못하면(unavailable) 맨 위의 링크가 없다", async () => {
    pathsReply = () => envelope(learningPathsData({ progress: "unavailable" }));
    await renderLearnPage();
    expect(screen.queryByRole("link", { name: /^(이어서 공부|처음부터 시작):/ })).toBeNull();
  });

  it("(b) 홈: 기록을 읽지 못하면(unavailable) 카드가 없다", async () => {
    pathsReply = () => envelope(learningPathsData({ progress: "unavailable" }));
    render(await HomePage());
    await settle();
    expect(screen.queryByRole("link", { name: "학습 경로 전체 보기" })).toBeNull();
  });
});

describe("쿠키 — backend 에는 study_visitor 하나만", () => {
  it("다른 쿠키(chat_session)가 함께 와도 backend 의 cookie 머리글은 study_visitor 하나다", async () => {
    nextRequest.headers = new Headers({ cookie: "chat_session=123e4567-e89b-12d3-a456-426614174000; study_visitor=Good_Token-01" });
    await renderLearnPage();
    const pathCalls = callsTo(calls, "/api/learning/paths");
    expect(pathCalls).toHaveLength(1);
    expect(pathCalls[0].headers.get("cookie")).toBe("study_visitor=Good_Token-01");
  });

  it("꼴이 틀린 값(풀면 'tok; chat_session=x')은 싣지 않고 쿠키 없이 부른다", async () => {
    nextRequest.visitorValue = "tok; chat_session=x";
    await renderLearnPage();
    const pathCalls = callsTo(calls, "/api/learning/paths");
    expect(pathCalls).toHaveLength(1);
    expect(pathCalls[0].headers.get("cookie")).toBeNull();
  });

  it("cs 경로 줄의 호출에는 cookie 머리글이 없다", async () => {
    await renderTopic("cs/network/03-tcp");
    expect(screen.getByRole("navigation", { name: "학습 경로" })).toBeInTheDocument();
    const pathCalls = callsTo(calls, "/api/learning/path");
    expect(pathCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of pathCalls) expect(call.headers.get("cookie")).toBeNull();
  });
});

describe("꼴이 틀린 답 · 조회 실패", () => {
  it("groups 의 원소에 paths 배열이 없으면 /learn 은 서고 안내만 · 홈 카드는 없다", async () => {
    pathsReply = () => envelope({ ...learningPathsData(), groups: [{ id: "part-1", title: "Part 1", parallel: false }] });
    await renderLearnPage();
    expect(screen.getByRole("heading", { level: 1, name: "로드맵" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("학습 경로를 불러오지 못했습니다.");
    cleanup();
    render(await HomePage());
    await settle();
    expect(screen.queryByRole("link", { name: "학습 경로 전체 보기" })).toBeNull();
  });

  it("topics 의 원소가 객체가 아니면 /learn/<경로> 는 서고 안내만 · cs 경로 줄은 없다", async () => {
    pathReply = () => envelope({ id: "cs/network", name: "network", progress: "loaded", content_sha: "d", next_topic: null, topics: [1, "two"] });
    render(await learnPathPage(["cs", "network"]));
    expect(screen.getByRole("status")).toHaveTextContent("학습 경로를 불러오지 못했습니다.");
    cleanup();
    await renderTopic("cs/network/03-tcp");
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
  });

  it("(c) /learn/<경로> 에서 backend 가 422 면 notFound()", async () => {
    pathReply = () => rejection(422, "invalid_request");
    await expect(learnPathPage(["cs", "Bad Id"])).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("(d) /learn · /learn/<경로> 의 조회가 실패(503)해도 쪽은 서고 안내가 보인다", async () => {
    pathsReply = () => rejection(503, "content_unavailable");
    pathReply = () => rejection(503, "content_unavailable");
    await renderLearnPage();
    expect(screen.getByRole("status")).toHaveTextContent("학습 경로를 불러오지 못했습니다.");
    cleanup();
    render(await learnPathPage(["cs", "network"]));
    expect(screen.getByRole("status")).toHaveTextContent("학습 경로를 불러오지 못했습니다.");
  });
});

describe("조용한 404 — 옛 컬렉션의 주제", () => {
  it("cs 경로 줄의 조회가 404 not_found 면 warning 을 남기지 않는다", async () => {
    await renderTopic("cs/foundations/old-topic");
    expect(callsTo(calls, "/api/learning/path")).toHaveLength(1);
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
    expect(learningLogLevels().filter((level) => level === "warning" || level === "error")).toEqual([]);
  });
});

describe("진행 막대", () => {
  it("(e) 전체가 0 인 경로의 막대는 aria-valuenow 0 · 폭 0% · (f) aria-valuemin 0", async () => {
    const data = learningPathsData();
    data.groups[1].paths[0] = { id: "cs/empty", name: "empty", topics_total: 0, topics_completed: 0, topics_started: 0, next_topic: null };
    pathsReply = () => envelope(data);
    await renderLearnPage();
    const progressbar = screen.getByRole("progressbar", { name: "empty 진행" });
    expect(progressbar).toHaveAttribute("aria-valuenow", "0");
    expect(progressbar).toHaveAttribute("aria-valuemin", "0");
    expect((progressbar.firstElementChild as HTMLElement).style.width).toBe("0%");
  });
});

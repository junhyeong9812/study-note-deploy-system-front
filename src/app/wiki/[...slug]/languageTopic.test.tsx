// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TreeData, TreeNode } from "@/shared/api/backend";
import { TEST_FRONT_ORIGIN, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { AnswerBody } from "@/features/quiz/lib/quizFlow";
import WikiPage from "./page";

/*
 * 언어 주제의 화면(명세 2026-12-23 languages-in-path 2절 1 · 5, 설계 1.3 · 4.3 · 6절 언1 · 언4 · 언6).
 * - 답을 내기 전에는 정답이 화면에도 없고, 서버와 브라우저의 어떤 요청도 정답 글(`3-answer`)을 달라고 하지 않는다. 답을 낸 뒤에는 그 질문의 정답만 보인다.
 * - 질문 글이 없는 주제(`언어-특성` · `python/basics`)는 퀴즈 없이 "다 읽음"으로 끝낸다. 퀴즈가 있는 언어 주제에는 "다 읽음"이 없다.
 * - backend 가 거절하는 주소(경로 탈출 · 숨김 폴더 · 실습 폴더)에는 퀴즈가 서지 않는다.
 * - 훈련 주제의 경로 id 는 언어 묶음으로 옮겨져도 `playground/<갈래>` 그대로다.
 * 가짜 backend 는 정답 글을 달라고 하면 정답 표지가 든 글을 준다 — 요청이 새면 화면에도 드러난다.
 */

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const VARIABLES_TOPIC = "languages/java/syntax/01-variables";
const TRAITS_TOPIC = "languages/java/언어-특성";
const BASICS_TOPIC = "languages/python/basics";
const FLEX_TOPIC = "playground/css/01-flex";
const ANSWER_MARK = "정답표지";
const READ_BUTTON_NAME = "다 읽음";

// ---- 트리 ----
const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

function subject(path: string, fileNames: string[]): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: fileNames.map((fileName) => ({ path: `${path}/${fileName}`, doc_kind: KIND_BY_FILE_NAME[fileName], form: "chapter" })),
  };
}

function folder(path: string, children: TreeNode[]): TreeNode {
  const segments = path.split("/");
  return { name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: false, docs: [], children };
}

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [
      folder("cs", [folder("cs/os", [subject("cs/os/process", CHAPTER_FILES)])]),
      folder("languages", [
        folder("languages/java", [
          folder("languages/java/syntax", [subject(VARIABLES_TOPIC, CHAPTER_FILES)]),
          subject(TRAITS_TOPIC, ["README.md"]),
        ]),
        folder("languages/python", [subject(BASICS_TOPIC, ["README.md"])]),
      ]),
      folder("playground", [folder("playground/css", [subject(FLEX_TOPIC, CHAPTER_FILES)])]),
    ],
  },
};

// ---- 글 · 퀴즈 · 경로 ----
const MARKDOWN_BY_FILE_NAME: Record<string, string> = {
  "README.md": "# 읽을 글\n\n[변수 글로](../syntax/01-variables/2-summary.md)",
  "2-summary.md": "# 정리한 글\n\n정리 글의 본문",
  "1-question.md": "질문 글의 원문",
  "3-answer.md": `${ANSWER_MARK} 글의 원문`,
};

function docReply(call: BackendCall): Response {
  const docPath = call.url.searchParams.get("path") ?? "";
  const segments = docPath.split("/");
  // backend 의 경로 검사 — `..` · 점으로 시작하는 마디는 422
  if (segments.some((segment) => segment.startsWith("."))) return backendRejection(422, "invalid_path");
  const fileName = segments[segments.length - 1];
  const inTree = [VARIABLES_TOPIC, TRAITS_TOPIC, BASICS_TOPIC, FLEX_TOPIC].includes(segments.slice(0, -1).join("/"));
  const markdown = inTree ? MARKDOWN_BY_FILE_NAME[fileName] : undefined;
  if (markdown === undefined) return backendRejection(404, "not_found");
  return backendResponse(200, { success: true, data: {
    path: docPath, topic: segments[0], subject: segments[segments.length - 2], doc_kind: KIND_BY_FILE_NAME[fileName], form: "chapter", markdown,
  } });
}

const QUESTION_NUMBERS = [1, 2];
const questionsReply = (topic: string) => backendResponse(200, { success: true, data: {
  topic, content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null, unavailable_numbers: [], progress: "none",
  questions: QUESTION_NUMBERS.map((number) => ({ number, group: null, text: `${number}. 물음 ${number}`, hash: String(number).repeat(64), status: null })),
} });

function answerReply(call: BackendCall): Response {
  const body = JSON.parse(call.body) as AnswerBody;
  return backendResponse(200, { success: true, data: {
    saved: true, not_saved_reason: null,
    attempt: { attempt_id: body.attempt_id, topic: body.topic, question_number: body.question_number,
      submitted_at: "2026-12-23T03:00:00Z", grade: null, graded_at: null },
    correct_answer: { number: body.question_number, title: `${body.question_number}. 제목`, text: `${ANSWER_MARK}${body.question_number}` },
    correct_answer_unavailable: false,
  } });
}

const pathTopic = (topic: string, kind: "quiz" | "reading") => ({
  topic, name: topic.split("/").slice(2).join("/"), kind, state: "not_started", questions_total: kind === "quiz" ? 2 : 0, questions_answered: 0, questions_correct: 0,
});
const learningPath = (id: string, name: string, topics: unknown[]) => ({ id, name, progress: "none", content_sha: "d".repeat(40), next_topic: null, topics });
const LEARNING_PATHS: Record<string, unknown> = {
  "languages/java": learningPath("languages/java", "Java 문법", [pathTopic(TRAITS_TOPIC, "reading"), pathTopic(VARIABLES_TOPIC, "quiz")]),
  "languages/python": learningPath("languages/python", "Python 문법", [pathTopic(BASICS_TOPIC, "reading")]),
  "playground/css": learningPath("playground/css", "CSS 훈련", [pathTopic(FLEX_TOPIC, "quiz")]),
};

/** backend 의 설정에 언어 묶음이 있는가 — 없으면(지금의 운영) 언어 경로는 404 */
let languagePathsConfigured: boolean;
let calls: BackendCall[];

beforeEach(() => {
  languagePathsConfigured = true;
  ({ calls } = fakeFrontRoutes((call) => {
    switch (`${call.method} ${call.url.pathname}`) {
      case "GET /api/tree": return backendResponse(200, { success: true, data: TREE });
      case "GET /api/doc": return docReply(call);
      case "GET /api/quiz/questions": return questionsReply(call.url.searchParams.get("topic") ?? "");
      case "POST /api/quiz/answers": return answerReply(call);
      case "GET /api/learning/path": {
        const pathId = call.url.searchParams.get("id") ?? "";
        const data = pathId.startsWith("languages/") && !languagePathsConfigured ? undefined : LEARNING_PATHS[pathId];
        return data === undefined ? backendRejection(404, "not_found") : backendResponse(200, { success: true, data });
      }
      case "POST /api/learning/reading": {
        const body = JSON.parse(call.body) as { topic: string; read: boolean };
        return backendResponse(200, { success: true, data: { ...body, marked_at: "2026-12-23T12:00:00+09:00" } });
      }
      case "GET /api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      default: return backendRejection(404, "not_found");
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

/** 주소의 조각 그대로(Next 는 한글을 인코딩한 채로 준다) */
const wikiPage = (slug: string[]) => WikiPage({ params: Promise.resolve({ slug }) });
async function renderTopic(topic: string) {
  render(await wikiPage(topic.split("/").map(encodeURIComponent)));
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const pageText = () => document.body.textContent ?? "";
const callsOf = (method: string, pathname: string) => calls.filter((call) => call.method === method && call.url.pathname === pathname);
const quizCalls = () => calls.filter((call) => call.url.pathname.startsWith("/api/quiz/"));
/** 서버 · 브라우저가 보낸 요청(주소 · 본문) 가운데 정답 글을 가리키는 것 */
const requestsForAnswerDoc = () => calls
  .map((call) => `${call.method} ${decodeURIComponent(call.url.href)} ${call.body}`)
  .filter((request) => request.includes("3-answer"));

describe("언어 주제 — 정답은 답을 낸 뒤에, 그 질문의 것만", () => {
  it("답을 내기 전에는 정답이 화면에 없고 어떤 요청도 정답 글을 달라고 하지 않는다", async () => {
    await renderTopic(VARIABLES_TOPIC);
    await screen.findByRole("textbox", { name: "답" });
    await settle();
    expect(pageText()).toContain("정리 글의 본문");
    expect(pageText()).toContain("물음 1");
    expect(document.documentElement.innerHTML).not.toContain(ANSWER_MARK);
    expect(callsOf("GET", "/api/doc").map((call) => call.url.searchParams.get("path"))).toEqual([`${VARIABLES_TOPIC}/2-summary.md`]);
    expect(requestsForAnswerDoc()).toEqual([]);
    expect(callsOf("POST", "/api/quiz/answers")).toHaveLength(0);
  });

  it("답을 내면 그 질문의 정답만 보이고, 다음 질문으로 가면 다시 정답이 없다 — 그동안에도 정답 글은 가져오지 않는다", async () => {
    const user = userEvent.setup();
    await renderTopic(VARIABLES_TOPIC);
    await user.type(await screen.findByRole("textbox", { name: "답" }), "내가 쓴 답");
    await user.click(screen.getByRole("button", { name: "답 내기" }));
    const correctAnswer = await screen.findByRole("region", { name: "정답" });
    expect(correctAnswer).toHaveTextContent(`${ANSWER_MARK}1`);
    expect(pageText()).not.toContain(`${ANSWER_MARK}2`);
    const submitted = callsOf("POST", "/api/quiz/answers").map((call) => JSON.parse(call.body) as AnswerBody);
    expect(submitted.map((body) => [body.topic, body.question_number, body.answer])).toEqual([[VARIABLES_TOPIC, 1, "내가 쓴 답"]]);

    await user.click(screen.getByRole("button", { name: "다음 질문" }));
    await screen.findByText(/물음 2/);
    expect(document.documentElement.innerHTML).not.toContain(ANSWER_MARK);
    expect(requestsForAnswerDoc()).toEqual([]);
  });

  it("퀴즈가 있는 언어 주제에는 '다 읽음'이 없다 — 경로 줄은 있다", async () => {
    await renderTopic(VARIABLES_TOPIC);
    expect(await screen.findByRole("navigation", { name: "학습 경로" })).toHaveTextContent("Java 문법 경로의 2 번째 (전체 2)");
    await screen.findByRole("textbox", { name: "답" });
    await settle();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
  });
});

describe("질문 글이 없는 언어 주제 — 퀴즈 없이 '다 읽음'으로 끝낸다", () => {
  it.each([[TRAITS_TOPIC, "languages/java"], [BASICS_TOPIC, "languages/python"]])("%s — 글을 그리고, 누르면 그 주제를 읽음으로 저장한다", async (topic, pathId) => {
    await renderTopic(topic);
    expect(screen.getByRole("heading", { name: "읽을 글" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    const button = screen.getByRole("button", { name: READ_BUTTON_NAME });
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute("aria-pressed", "false");
    await userEvent.setup().click(button);
    await waitFor(() => expect(callsOf("POST", "/api/learning/reading")).toHaveLength(1));
    expect(JSON.parse(callsOf("POST", "/api/learning/reading")[0].body)).toEqual({ topic, read: true });
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveAttribute("aria-pressed", "true");
    const browserPathIds = callsOf("GET", "/api/learning/path").filter((call) => call.url.origin === TEST_FRONT_ORIGIN).map((call) => call.url.searchParams.get("id"));
    expect(browserPathIds).toContain(pathId);
    expect(quizCalls()).toEqual([]);
  });

  it("읽음으로 하면 다음 차례인 문법 주제로 가는 링크가 선다", async () => {
    await renderTopic(TRAITS_TOPIC);
    const button = screen.getByRole("button", { name: READ_BUTTON_NAME });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.setup().click(button);
    expect(await screen.findByRole("link", { name: /^다음 편: syntax\/01-variables/ })).toHaveAttribute("href", `/wiki/${VARIABLES_TOPIC}`);
  });

  it("분할 창으로 연 문법 글에는 그 주제의 퀴즈가 서고, 왼쪽의 질문 없는 글은 퀴즈의 고를 거리가 아니다", async () => {
    await renderTopic(TRAITS_TOPIC);
    await userEvent.setup().click(screen.getByRole("link", { name: "변수 글로" }));
    const choices = await screen.findByRole("group", { name: "퀴즈를 풀 글" });
    expect(within(choices).getAllByRole("button").map((choice) => choice.textContent)).toEqual(["01-variables"]);
    await screen.findByRole("textbox", { name: "답" });
    expect(quizCalls().map((call) => call.url.searchParams.get("topic"))).toEqual([VARIABLES_TOPIC]);
    expect(requestsForAnswerDoc()).toEqual([]);
    expect(document.documentElement.innerHTML).not.toContain(ANSWER_MARK);
  });
});

describe("backend 의 설정에 언어 묶음이 아직 없을 때(언어 경로가 404)", () => {
  it("언어 주제는 경로 줄 없이 정리 글과 퀴즈가 선다", async () => {
    languagePathsConfigured = false;
    await renderTopic(VARIABLES_TOPIC);
    await screen.findByRole("textbox", { name: "답" });
    await settle();
    expect(pageText()).toContain("정리 글의 본문");
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
  });

  it("질문 글이 없는 주제는 글만 서고 '다 읽음'은 없다", async () => {
    languagePathsConfigured = false;
    await renderTopic(TRAITS_TOPIC);
    await settle();
    expect(screen.getByRole("heading", { name: "읽을 글" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: READ_BUTTON_NAME })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "학습 경로" })).toBeNull();
  });
});

describe("backend 가 거절하는 주소에는 퀴즈가 서지 않는다", () => {
  it.each([
    ["경로 탈출", ["languages", "..", "cs", "os", "process"]],
    ["인코딩된 점", ["languages", "%2e%2e", "cs", "os", "process"]],
    ["언어 안에서 되돌아오는 탈출", ["languages", "python", "%2E%2E", "java", "syntax", "01-variables"]],
    ["숨김 폴더", ["languages", ".git", "01-variables"]],
    ["실습 폴더", ["languages", "java", "syntax", "01-variables", "practice"]],
  ])("%s 는 없는 쪽이고 퀴즈를 부르지 않는다", async (_label, slug) => {
    await expect(wikiPage(slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(quizCalls()).toEqual([]);
    expect(requestsForAnswerDoc()).toEqual([]);
  });
});

describe("언어 묶음으로 옮겨진 훈련 주제", () => {
  it("경로의 id 는 playground/css 그대로다 — 경로 줄이 그 id 로 묻고 그 경로로 잇는다", async () => {
    await renderTopic(FLEX_TOPIC);
    const line = await screen.findByRole("navigation", { name: "학습 경로" });
    expect(line).toHaveTextContent("CSS 훈련 경로의 1 번째 (전체 1)");
    expect(within(line).getByRole("link", { name: "경로 보기" })).toHaveAttribute("href", "/learn/playground/css");
    await screen.findByRole("textbox", { name: "답" });
    const askedPathIds = callsOf("GET", "/api/learning/path").map((call) => call.url.searchParams.get("id"));
    expect(new Set(askedPathIds)).toEqual(new Set(["playground/css"]));
  });
});

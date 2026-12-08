// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { BackendError, backendGet, type BackendGetOptions, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import WikiPage from "./page";

/*
 * 절 단위 학습 — 조각 3a(S3a): 주제 화면(`/wiki/<주제>`)에 학습 콘텐츠가 있을 때만 "단계로 공부하기" 링크(→ `/study/<주제>`).
 * 정본: 명세(study-note) "조각 3a 의 계약"의 front 첫 줄. "있는가"를 아는 법은 계약에 없어 테스트 워커가 정했다(TESTING-study-predict.md):
 *   쪽(서버)이 퀴즈 주제(cs · playground)일 때만 `backendGet("/api/study/topic?topic=<주제>", requestId, { timeoutMs ≤ 1,500 })` 로 묻고
 *   `data.available === true` 일 때만 링크를 그린다. 거절 · 닿지 못함 · 기한 초과 · 꼴이 틀린 답이면 링크 없이 지금 화면 그대로.
 * 준비는 `sectionStudy.test.tsx` 의 관례(가짜 backendGet · 가짜 fetch).
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-studylink001" };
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

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md"];
const PROCESS_TOPIC = "cs/os/process";
const PLAYGROUND_TOPIC = "playground/redis/01-strings";

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], {
        subject: false,
        children: [
          treeNode("cs/os", ["README.md"], { subject: false, children: [treeNode(PROCESS_TOPIC, CHAPTER_FILES, { subject: true })] }),
          treeNode("cs/gc-tuning", ["gc-tuning.md"], { subject: true }),
        ],
      }),
      treeNode("playground", ["README.md"], {
        subject: false,
        children: [treeNode("playground/redis", ["README.md"], { subject: false, children: [treeNode(PLAYGROUND_TOPIC, CHAPTER_FILES, { subject: true })] })],
      }),
      treeNode("history", ["README.md"], { subject: false, children: [treeNode("history/01-war", ["war.md"], { subject: true })] }),
      treeNode("languages", [], { subject: false, children: [treeNode("languages/basics", CHAPTER_FILES, { subject: true })] }),
    ],
  }),
};

function documentOf(docPath: string): DocData {
  const segments = docPath.split("/");
  return {
    path: docPath, topic: segments[0], subject: segments[segments.length - 2] ?? segments[0],
    doc_kind: KIND_BY_FILE_NAME[segments[segments.length - 1]] ?? "post", form: "chapter", markdown: `## 글\n\n${docPath} 의 글`,
  };
}

/** `/api/study/topic` 의 답 — 테스트마다 갈아 끼운다(성공이면 data · 거절이면 던진다) */
let studyTopicOutcome: (topic: string) => unknown;
interface StudyCall { topic: string | null; options: BackendGetOptions | undefined }
let studyCalls: StudyCall[];

const available = (topic: string) => ({ topic, available: true, unavailable_reason: null, sections: [], thinking_prompts: [] });
const unavailable = (topic: string) => ({ topic, available: false, unavailable_reason: "no_content", sections: [], thinking_prompts: [] });

async function fakeBackendGet(path: string, _requestId: string, options?: BackendGetOptions): Promise<unknown> {
  if (path === "/api/tree") return TREE;
  const url = new URL(path, "http://backend.test");
  if (url.pathname === "/api/study/topic") {
    const topic = url.searchParams.get("topic");
    studyCalls.push({ topic, options });
    return studyTopicOutcome(topic ?? "");
  }
  if (url.pathname === "/api/doc/sections") throw new BackendError("not_found", 404);
  if (url.pathname === "/api/doc") return documentOf(url.searchParams.get("path") ?? "");
  throw new BackendError("not_found", 404);
}

beforeEach(() => {
  studyTopicOutcome = available;
  studyCalls = [];
  vi.mocked(backendGet).mockImplementation(fakeBackendGet as typeof backendGet);
  fakeFrontRoutes(async (call) => {
    switch (call.url.pathname) {
      case "/api/quiz/questions": return backendResponse(200, { success: true, data: {
        topic: call.url.searchParams.get("topic"), content_sha: "d".repeat(40), quiz_available: true, unavailable_reason: null,
        unavailable_numbers: [], progress: "none", questions: [],
      } });
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/study/topic": {
        // 브라우저에서 물어도 같은 답(구현이 어느 쪽에서 묻든)
        const topic = call.url.searchParams.get("topic") ?? "";
        studyCalls.push({ topic, options: undefined });
        try {
          return backendResponse(200, { success: true, data: studyTopicOutcome(topic) });
        } catch (error) {
          return error instanceof BackendError ? backendRejection(error.status, error.code) : backendRejection(503, "backend_unreachable");
        }
      }
      default: return backendRejection(404, "unexpected_path");
    }
  });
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
  render(await WikiPage({ params: Promise.resolve({ slug: path.split("/") }) }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}
const studyLink = () => screen.queryByRole("link", { name: "단계로 공부하기" });

describe("주제 화면 — 학습 콘텐츠가 있을 때만 '단계로 공부하기' 링크", () => {
  it("cs 퀴즈 주제에 학습 콘텐츠가 있으면(available=true) /study/<주제> 로 가는 링크가 있다", async () => {
    await renderWikiPage(PROCESS_TOPIC);
    expect(studyLink(), "'단계로 공부하기' 링크가 없다").not.toBeNull();
    expect(studyLink()!.getAttribute("href")).toBe(`/study/${PROCESS_TOPIC}`);
    expect(studyCalls.map((call) => call.topic)).toEqual([PROCESS_TOPIC]);
  });

  it("playground 퀴즈 주제도 같다", async () => {
    await renderWikiPage(PLAYGROUND_TOPIC);
    expect(studyLink(), "'단계로 공부하기' 링크가 없다").not.toBeNull();
    expect(studyLink()!.getAttribute("href")).toBe(`/study/${PLAYGROUND_TOPIC}`);
  });

  it("학습 콘텐츠가 없으면(available=false) 링크가 없고 화면은 그대로다(퀴즈 · 질문 칸)", async () => {
    studyTopicOutcome = unavailable;
    await renderWikiPage(PROCESS_TOPIC);
    expect(studyLink()).toBeNull();
    expect(screen.getByRole("region", { name: "퀴즈" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "문서에게 질문" })).toBeInTheDocument();
  });

  it.each<[string, () => never]>([
    ["닿지 못함(503)", () => { throw new BackendError("backend_unreachable", 503); }],
    ["거절(404 not_found)", () => { throw new BackendError("not_found", 404); }],
    ["옛 backend(봉투가 아님)", () => { throw new BackendError("invalid_envelope", 404); }],
    ["알 수 없는 실패", () => { throw new Error("boom"); }],
  ])("묻다가 %s 이면 링크 없이 화면이 선다", async (_label, outcome) => {
    studyTopicOutcome = outcome;
    await renderWikiPage(PROCESS_TOPIC);
    expect(studyLink()).toBeNull();
    expect(screen.getByRole("region", { name: "퀴즈" })).toBeInTheDocument();
  });

  it.each<[string, unknown]>([
    ["available 이 글자 'true'", { available: "true" }],
    ["available 칸이 없음", { topic: PROCESS_TOPIC }],
    ["data 가 null", null],
  ])("꼴이 틀린 답(%s)이면 링크가 없다", async (_label, data) => {
    studyTopicOutcome = () => data;
    await renderWikiPage(PROCESS_TOPIC);
    expect(studyLink()).toBeNull();
  });

  it("묻는 길은 짧은 기한(1,500ms 이하)이다 — 늦어도 주제 화면을 붙잡지 않는다", async () => {
    await renderWikiPage(PROCESS_TOPIC);
    const serverCall = studyCalls.find((call) => call.options !== undefined);
    expect(serverCall, "서버가 backendGet 으로 묻지 않았다").toBeDefined();
    expect(serverCall!.options!.timeoutMs).toBeDefined();
    expect(serverCall!.options!.timeoutMs!).toBeLessThanOrEqual(1_500);
  });

  it.each([
    ["단일 글(cs 아래의 단일 기록)", "cs/gc-tuning"],
    ["history 의 편", "history/01-war"],
    ["cs 가 아닌 묶음 주제", "languages/basics"],
    ["폴더의 README", "cs/os"],
  ])("퀴즈 주제가 아닌 화면(%s)은 학습 상태를 묻지 않고 링크가 없다", async (_label, path) => {
    await renderWikiPage(path);
    expect(studyCalls).toEqual([]);
    expect(studyLink()).toBeNull();
  });
});

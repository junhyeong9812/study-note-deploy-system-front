// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { NextRequest } from "next/server";
import { cleanup, render, screen, within } from "@testing-library/react";
import { BackendError } from "@/shared/api/backend";
import {
  MARKDOWN_AT, SHA_NEW, SHA_OLD, SHA_RENAMED, SUMMARY_PATH, TREE_OBJECT_ID, callsTo, fakeHistoryBackend, summaryHistory,
} from "@/features/history/lib/historyFixtures.testing";

/*
 * ⑧ H3 — 옛 판 보기: `/wiki/<지금 글의 경로에서 .md 를 뗀 것>?at=<커밋 40자>`(서버가 그린다).
 * 고정하는 계약:
 * - `at` 은 소문자 16진 40자 하나만. 그 밖(빈 값 · 대문자 · 짧은 SHA · 41자 · `HEAD~1` · 가지 이름 · 둘 이상)은 404 — backend 로 넘기지 않는다.
 * - 경로는 지금 트리에 있는 글(정답 글 — 트리의 doc_kind answer — 제외)이어야 한다. 주제 · 폴더의 경로나 숨김 폴더 · 정답 글이면 404.
 * - `at` 은 그 글의 이력(`/api/history/doc` — 중계와 **같은 캐시**)에 있는 판이어야 한다 — 이력에 없는 40자(트리 · 블롭의 ID · 다른 글의 커밋)는 404.
 *   그 판의 글은 그 판의 경로(이름이 바뀌었으면 옛 이름)로 `backendGet("/api/doc?path=<그 판의 경로>&at=<sha>")`. 그 판에 글이 없으면 404.
 * - 화면: 띠 `complementary "옛 판"` — "옛 판을 보고 있습니다" · 그 판의 시각(`YYYY-MM-DD HH:mm`, 서울) · 커밋 제목 · 링크 "지금 판으로"(`/wiki/<글>`).
 *   본문은 그 판의 글. 퀴즈 · 채팅은 없다(옛 판에서 푼 것이 지금 판의 기록을 덮지 않는다 — 퀴즈를 그리지도 부르지도 않는다).
 * - 이력을 받지 못하면(503) 쪽은 서고 "지금은 옛 판을 열 수 없습니다." — 옛 판의 글을 부르지 않는다.
 * - `generateMetadata`: `at` 이 있으면 `robots: { index: false, follow: false }` · `alternates.canonical` = `/wiki/<글>`. 없으면 noindex 가 없다.
 * - 옛 판을 읽은 답의 `doc_kind` 가 `answer` 면 404(옛 이름이 무엇이든 — 판정은 backend 의 표). 판의 파일 이름이 `3-answer.md` · `analyze.md` 면
 *   backend 를 부르기 전에 404(한 겹 더). 쥔 답이어도 다시 판정한다.
 * - 옛 판의 글(커밋으로 고정)은 쥔다 — 같은 옛 판을 다시 열어도 backend 의 `/api/doc?…&at=` 는 한 번.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-oldrevision1" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/wiki/cs/os/process/2-summary",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

type PageProps = { params: Promise<{ slug: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
type WikiPageFunction = (props: PageProps) => Promise<ReactElement>;
type MetadataFunction = (props: PageProps) => Promise<{ robots?: unknown; alternates?: { canonical?: unknown } }>;

let backend: ReturnType<typeof fakeHistoryBackend>;
let browserCalls: URL[] = [];

async function loadModules() {
  vi.resetModules();
  const page = await import("./page");
  const route = await import("@/app/api/history/doc/route");
  const backendModule = await import("@/shared/api/backend");
  vi.mocked(backendModule.backendGet).mockImplementation(backend.backendGet as typeof backendModule.backendGet);
  return { page, route };
}

function props(path: string, query: Record<string, string | string[]>): PageProps {
  return { params: Promise.resolve({ slug: path.split("/") }), searchParams: Promise.resolve(query) };
}

async function renderPage(path: string, query: Record<string, string | string[]>) {
  const { page } = await loadModules();
  const element = await (page.default as unknown as WikiPageFunction)(props(path, query));
  return render(element);
}

const docAtCalls = () => callsTo(backend.calls, "/api/doc").filter((url) => url.searchParams.has("at"));
const historyCalls = () => callsTo(backend.calls, "/api/history/doc");

beforeEach(() => {
  backend = fakeHistoryBackend();
  browserCalls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    browserCalls.push(new URL(String(input), "http://front.test"));
    return { ok: true, json: async () => ({ success: true, data: { messages: [] } }) };
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("옛 판 보기 — 여는 길", () => {
  // 기한 15초 — 파일의 첫 테스트라 쪽 모듈을 처음 들이는 시간이 실린다
  it("이력에 있는 판을 그 판의 글로 그리고, 띠에 시각(서울) · 제목 · '지금 판으로'를 보인다", async () => {
    await renderPage("cs/os/process/2-summary", { at: SHA_OLD });
    expect(docAtCalls().map((url) => [url.searchParams.get("path"), url.searchParams.get("at")])).toEqual([[SUMMARY_PATH, SHA_OLD]]);
    expect(screen.getByText("옛 판의 정리 글: 처음 쓴 것")).toBeVisible();
    expect(document.body.textContent).not.toContain("지금 판의 정리 글");
    const banner = screen.getByRole("complementary", { name: "옛 판" });
    expect(banner).toHaveTextContent("옛 판을 보고 있습니다");
    expect(banner).toHaveTextContent("2026-11-20 09:05");
    expect(banner).toHaveTextContent("프로세스 정리 처음 씀");
    expect(within(banner).getByRole("link", { name: "지금 판으로" })).toHaveAttribute("href", "/wiki/cs/os/process/2-summary");
  }, 15_000);

  it("이름이 바뀌기 전의 판은 그 판의 옛 경로로 읽는다", async () => {
    await renderPage("cs/os/process/2-summary", { at: SHA_RENAMED });
    expect(docAtCalls().map((url) => [url.searchParams.get("path"), url.searchParams.get("at")])).toEqual([["cs/os/proc/2-summary.md", SHA_RENAMED]]);
    expect(screen.getByText("옛 이름 판의 정리 글")).toBeVisible();
  });

  it("옛 판에는 퀴즈 · 채팅이 없다 — /api/quiz/ 도 채팅 이력도 부르지 않는다", async () => {
    await renderPage("cs/os/process/2-summary", { at: SHA_NEW });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("region", { name: "퀴즈" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: "보내기", hidden: true })).toEqual([]);
    expect(browserCalls.filter((url) => url.pathname.startsWith("/api/quiz/") || url.pathname === "/api/chat/history")).toEqual([]);
  });

  it("at 이 없으면 지금 판 그대로 — at 을 붙여 부르지 않고 띠가 없다", async () => {
    await renderPage("cs/os/process/2-summary", {});
    expect(docAtCalls()).toEqual([]);
    expect(screen.getByText("지금 판의 정리 글: 실행 중인 프로그램이 프로세스다.")).toBeVisible();
    expect(screen.queryByRole("complementary", { name: "옛 판" })).toBeNull();
  });
});

describe("옛 판 보기 — at 의 검증(backend 로 넘기기 전에)", () => {
  it.each([
    ["빈 값", ""],
    ["대문자", "A".repeat(40)],
    ["짧은 SHA", "abc1234"],
    ["39자", "a".repeat(39)],
    ["41자", "a".repeat(41)],
    ["HEAD~1", "HEAD~1"],
    ["가지 이름", "main"],
    ["뒤에 빈칸", `${SHA_OLD} `],
    ["^{tree} 꼴", `${SHA_OLD}^{tree}`],
    ["둘 이상", [SHA_OLD, SHA_NEW]],
  ])("%s → 404 · 옛 판의 글도 이력도 부르지 않는다", async (_label, at) => {
    await expect(renderPage("cs/os/process/2-summary", { at })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls()).toEqual([]);
    expect(historyCalls()).toEqual([]);
  });

  it("그 글의 이력에 없는 40자(트리 · 블롭의 ID · 다른 글의 커밋) → 404 · 옛 판의 글을 부르지 않는다", async () => {
    await expect(renderPage("cs/os/process/2-summary", { at: TREE_OBJECT_ID })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls()).toEqual([]);
  });

  it.each([
    ["정답 글", "cs/os/process/3-answer"],
    ["숨김 폴더", "docs/secret"],
    ["숨김 폴더를 점 마디로", "cs/../docs/secret"],
    ["트리에 없는 글", "cs/os/process/never"],
    ["주제의 경로", "cs/os/process"],
    ["폴더의 경로", "cs/os"],
  ])("%s 의 옛 판 → 404 · 이력도 옛 판의 글도 부르지 않는다", async (_label, path) => {
    backend.docHistory[`${path}.md`] = summaryHistory({ path: `${path}.md` });
    await expect(renderPage(path, { at: SHA_OLD })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls()).toEqual([]);
    expect(historyCalls()).toEqual([]);
  });

  it("이력에는 있는데 그 판에 그 글이 없으면 404", async () => {
    const missingSha = "5".repeat(40);
    backend.docHistory[SUMMARY_PATH] = summaryHistory({ revisions: [...summaryHistory().revisions, { sha: missingSha, at: "2026-10-01T00:00:00Z", title: "없던 때", path: SUMMARY_PATH }] });
    await expect(renderPage("cs/os/process/2-summary", { at: missingSha })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("이력을 받지 못하면(503) 쪽은 서고 '지금은 옛 판을 열 수 없습니다.' — 옛 판의 글을 부르지 않는다", async () => {
    backend.docHistory[SUMMARY_PATH] = new BackendError("content_unavailable", 503);
    await renderPage("cs/os/process/2-summary", { at: SHA_OLD });
    expect(screen.getByText("지금은 옛 판을 열 수 없습니다.")).toBeVisible();
    expect(docAtCalls()).toEqual([]);
  });
});

describe("옛 판 보기 — 옛 판이 정답 글이면 열지 않는다(판정은 backend 의 답의 doc_kind — 리뷰 반영 §1)", () => {
  const SHA_ANALYZE = "6".repeat(40);
  const SHA_WHATEVER = "7".repeat(40);
  const SHA_NOTES = "8".repeat(40);
  const SHA_ANSWER_NAME = "9".repeat(40);
  function withOldNames() {
    backend.docHistory[SUMMARY_PATH] = summaryHistory({
      revisions: [
        ...summaryHistory().revisions,
        { sha: SHA_ANALYZE, at: "2026-10-03T09:00:00+09:00", title: "옛 이름 analyze", path: "old/tcp/analyze.md" },
        { sha: SHA_WHATEVER, at: "2026-10-02T09:00:00+09:00", title: "옛 이름 whatever", path: "old/tcp/whatever.md" },
        { sha: SHA_NOTES, at: "2026-10-01T09:00:00+09:00", title: "옛 이름 notes", path: "old/tcp/notes.md" },
        { sha: SHA_ANSWER_NAME, at: "2026-09-30T09:00:00+09:00", title: "옛 이름 3-answer", path: "old/tcp/3-answer.md" },
      ],
    });
    Object.assign(MARKDOWN_AT, {
      [`old/tcp/analyze.md@${SHA_ANALYZE}`]: "정답 판의 본문 MARK-ANALYZE",
      [`old/tcp/whatever.md@${SHA_WHATEVER}`]: "정답 판의 본문 MARK-WHATEVER",
      [`old/tcp/notes.md@${SHA_NOTES}`]: "정리였던 옛 판의 본문",
      [`old/tcp/3-answer.md@${SHA_ANSWER_NAME}`]: "정답 판의 본문 MARK-3ANSWER",
    });
    backend.docKindAt[`old/tcp/analyze.md@${SHA_ANALYZE}`] = "answer";
    backend.docKindAt[`old/tcp/whatever.md@${SHA_WHATEVER}`] = "answer";
    backend.docKindAt[`old/tcp/notes.md@${SHA_NOTES}`] = "summary";
    backend.docKindAt[`old/tcp/3-answer.md@${SHA_ANSWER_NAME}`] = "answer";
  }

  it.each([
    ["옛 이름이 analyze.md", SHA_ANALYZE],
    ["옛 이름이 무엇이든(whatever.md) 답이 answer", SHA_WHATEVER],
  ])("%s → 404 · 본문이 그려지지 않는다", async (_label, sha) => {
    withOldNames();
    await expect(renderPage("cs/os/process/2-summary", { at: sha })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(document.body.innerHTML).not.toContain("MARK-");
  });

  it("답의 doc_kind 가 answer 가 아닌 옛 이름의 판은 그대로 열린다", async () => {
    withOldNames();
    await renderPage("cs/os/process/2-summary", { at: SHA_NOTES });
    expect(screen.getByText("정리였던 옛 판의 본문")).toBeVisible();
    expect(docAtCalls().map((url) => url.searchParams.get("path"))).toEqual(["old/tcp/notes.md"]);
  });

  it("판의 파일 이름이 3-answer.md 면 backend 를 부르기 전에 404 — 옛 판의 글을 부르지 않는다", async () => {
    withOldNames();
    await expect(renderPage("cs/os/process/2-summary", { at: SHA_ANSWER_NAME })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls()).toEqual([]);
  });

  it("판의 옛 이름이 변천사 편의 학습용 글(history/…/1-Question.md — 대소문자 무시)이면 backend 를 부르기 전에 404 — 답이 질문 글이어도", async () => {
    const SHA_HISTORY_QUESTION = "a".repeat(40);
    const oldName = "history/rust/01-소유권/1-Question.md";
    backend.docHistory[SUMMARY_PATH] = summaryHistory({
      revisions: [...summaryHistory().revisions, { sha: SHA_HISTORY_QUESTION, at: "2026-09-29T09:00:00+09:00", title: "옛 이름 질문 글", path: oldName }],
    });
    MARKDOWN_AT[`${oldName}@${SHA_HISTORY_QUESTION}`] = "질문 판의 본문 MARK-HISTORY-QUESTION";
    backend.docKindAt[`${oldName}@${SHA_HISTORY_QUESTION}`] = "question";
    await expect(renderPage("cs/os/process/2-summary", { at: SHA_HISTORY_QUESTION })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls()).toEqual([]);
  });

  it("정답으로 판정된 답은 쥠에 남아도 다시 404", async () => {
    withOldNames();
    const { page } = await loadModules();
    const wikiPage = page.default as unknown as WikiPageFunction;
    await expect(wikiPage(props("cs/os/process/2-summary", { at: SHA_ANALYZE }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(wikiPage(props("cs/os/process/2-summary", { at: SHA_ANALYZE }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(docAtCalls().length).toBeLessThanOrEqual(2);
  });
});

describe("옛 판 보기 — 검색에 잡히지 않게", () => {
  it("at 이 있으면 noindex · nofollow 이고 canonical 은 지금 판", async () => {
    const { page } = await loadModules();
    const generateMetadata = (page as Record<string, unknown>).generateMetadata as MetadataFunction | undefined;
    expect(generateMetadata, "generateMetadata 가 없다").toBeTypeOf("function");
    const metadata = await generateMetadata!(props("cs/os/process/2-summary", { at: SHA_OLD }));
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates?.canonical).toBe("/wiki/cs/os/process/2-summary");
  });

  it("at 이 없으면 noindex 가 없다", async () => {
    const { page } = await loadModules();
    const generateMetadata = (page as Record<string, unknown>).generateMetadata as MetadataFunction | undefined;
    expect(generateMetadata, "generateMetadata 가 없다").toBeTypeOf("function");
    const metadata = await generateMetadata!(props("cs/os/process/2-summary", {}));
    expect(JSON.stringify(metadata.robots ?? {})).not.toContain("false");
  });
});

describe("옛 판 보기 — 캐시", () => {
  it("같은 옛 판을 두 번 열어도 옛 판의 글과 이력은 backend 에 한 번", async () => {
    const { page } = await loadModules();
    const wikiPage = page.default as unknown as WikiPageFunction;
    render(await wikiPage(props("cs/os/process/2-summary", { at: SHA_OLD })));
    cleanup();
    render(await wikiPage(props("cs/os/process/2-summary", { at: SHA_OLD })));
    expect(docAtCalls()).toHaveLength(1);
    expect(historyCalls()).toHaveLength(1);
  });

  it("중계(변경 이력 펴기)가 받은 이력을 옛 판 보기가 그대로 쓴다 — 같은 캐시", async () => {
    const { page, route } = await loadModules();
    const response = await route.GET(new NextRequest(`http://front.test/api/history/doc?path=${encodeURIComponent(SUMMARY_PATH)}`));
    expect(response.status).toBe(200);
    render(await (page.default as unknown as WikiPageFunction)(props("cs/os/process/2-summary", { at: SHA_OLD })));
    expect(historyCalls()).toHaveLength(1);
  });
});

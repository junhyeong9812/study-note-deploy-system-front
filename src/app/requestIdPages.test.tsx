// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backendGet, type TreeData } from "@/shared/api/backend";
import HomePage from "./page";
import TreePage from "./tree/page";
import SearchPage from "./search/page";
import WikiPage from "./wiki/[...slug]/page";
import RecentPage from "./recent/page";

/*
 * ⑬ T2 — 서버 컴포넌트의 쪽(`/` · `/wiki/…` · `/wiki/…?at=`(옛 판) · `/tree` · `/search` · `/recent`)이 backend 를 부를 때 들어온 추적의 ID 를 싣는다(통신 규약 §1.4 #1).
 * 들어온 값은 `next/headers` 의 `X-Request-Id`(nginx 가 정한 값). 한 쪽이 backend 를 여러 번 부르면(트리 + 문서 · 최근 변경 + 트리 · 트리 + 이력 + 옛 판의 글) **모두 같은 값**.
 * 꼴이 틀린 값은 싣지 않고 새 값(`req-<16진 12자>`) — 그 쪽의 모든 호출에 같은 새 값.
 * 쪽은 backend 를 `backendGet(path, requestId)` 로 부른다(지금의 길) — 테스트는 그 둘째 인자를 본다.
 */

const nextHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => nextHeaders.current }));
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn() };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: {
    name: "", path: "", prev: null, is_subject: false, docs: [],
    children: [{
      name: "cs", path: "cs", prev: "", is_subject: false, children: [],
      docs: [{ path: "cs/README.md", doc_kind: "readme", form: "post" }, { path: "cs/note.md", doc_kind: "post", form: "post" }],
    }],
  },
};

let requestIds: string[] = [];
let paths: string[] = [];
// 옛 판은 (판, 경로)로 쥔다 — 테스트마다 다른 판을 열어야 backend 를 다시 부른다(이력은 complete:false 라 쥐지 않는다)
let oldRevisionCount = 0;
let oldRevisionSha = "";
function nextOldRevisionSha(): string {
  oldRevisionCount += 1;
  oldRevisionSha = oldRevisionCount.toString(16).padStart(40, "0");
  return oldRevisionSha;
}

beforeEach(() => {
  requestIds = [];
  paths = [];
  vi.mocked(backendGet).mockImplementation((async (path: string, requestId: string) => {
    paths.push(path);
    requestIds.push(requestId);
    if (path === "/api/tree") return TREE;
    if (path.startsWith("/api/search")) return { rewrite_used: false, dense_used: false, results: [], request_id: requestId };
    if (path === "/api/history/recent") return { commit_sha: TREE.commit_sha, complete: true, history: { shallow: false, problem: null }, commits: [] };
    if (path.startsWith("/api/history/doc")) {
      return {
        path: "cs/note.md", complete: false, history: { shallow: true, problem: null }, more_revisions: 0,
        revisions: [{ sha: oldRevisionSha, at: "2026-11-20T09:05:00+09:00", title: "옛 판", path: "cs/note.md" }],
      };
    }
    const docPath = new URL(path, "http://backend.test").searchParams.get("path") ?? "";
    return { path: docPath, topic: "cs", subject: "cs", doc_kind: "readme", form: "post", markdown: "글" };
  }) as typeof backendGet);
});
afterEach(() => { nextHeaders.current = new Headers(); });

const PAGES: [string, () => Promise<unknown>, number][] = [
  ["/ (트리 + README)", () => HomePage(), 2],
  ["/wiki/cs (트리 + README)", () => WikiPage({ params: Promise.resolve({ slug: ["cs"] }) }), 2],
  ["/wiki/cs/note (트리 + 문서 직접 보기)", () => WikiPage({ params: Promise.resolve({ slug: ["cs", "note"] }) }), 2],
  ["/wiki/cs/note?at= (옛 판 — 트리 + 이력 + 그 판의 글)", () => WikiPage({ params: Promise.resolve({ slug: ["cs", "note"] }), searchParams: Promise.resolve({ at: nextOldRevisionSha() }) }), 3],
  ["/tree", () => TreePage(), 1],
  ["/recent (최근 변경 + 트리)", () => RecentPage(), 2],
  ["/search?q=", () => SearchPage({ searchParams: Promise.resolve({ q: "프로세스" }) }), 1],
];

describe("서버 컴포넌트의 쪽 — 들어온 추적의 ID 를 backend 로", () => {
  it.each(PAGES)("%s — backend 의 모든 호출에 들어온 값", async (_label, renderPage, expectedCalls) => {
    nextHeaders.current = new Headers({ "x-request-id": "trace-from-nginx_01" });
    await renderPage();
    expect(requestIds.length).toBeGreaterThanOrEqual(expectedCalls);
    expect(new Set(requestIds)).toEqual(new Set(["trace-from-nginx_01"]));
  });

  it.each(PAGES)("%s — 들어온 값이 없으면 새 값 하나를 그 쪽의 모든 호출에", async (_label, renderPage, expectedCalls) => {
    await renderPage();
    expect(requestIds.length).toBeGreaterThanOrEqual(expectedCalls);
    expect(new Set(requestIds).size).toBe(1);
    expect(requestIds[0]).toMatch(/^req-[0-9a-f]{12}$/);
  });

  it.each([["쌍점", "bad:value"], ["65자", "A".repeat(65)], ["CR/LF 흉내", "a\\r\\nX-Injected: 1"]])(
    "꼴이 틀린 값(%s)은 싣지 않고 새 값",
    async (_label, value) => {
      nextHeaders.current = new Headers({ "x-request-id": value });
      await WikiPage({ params: Promise.resolve({ slug: ["cs"] }) });
      expect(new Set(requestIds).size).toBe(1);
      expect(requestIds[0]).toMatch(/^req-[0-9a-f]{12}$/);
      expect(requestIds).not.toContain(value);
    },
  );

  it("요청마다 다른 새 값 — 앞 요청의 값을 쥐어 두지 않는다", async () => {
    await TreePage();
    await TreePage();
    expect(requestIds).toHaveLength(2);
    expect(requestIds[0]).not.toBe(requestIds[1]);
  });
});

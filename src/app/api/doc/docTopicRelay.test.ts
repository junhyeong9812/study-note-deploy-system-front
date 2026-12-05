import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { DocData, TreeDocRef, TreeNode } from "@/shared/api/backend";
import { backendRejection, backendResponse, fakeBackend, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { GET } from "./route";

/*
 * 미리보기 창이 주제 · 폴더 링크를 연다(명세 2026-12-06 wiki-pane-topic-link 2절).
 * 창은 `/wiki/<경로>` 링크를 `<경로>.md` 로 중계(`GET /api/doc?path=`)에 묻는다. backend 가 그 글이 없다(404 `not_found`)고 하면
 * 중계는 backend 의 트리에서 `<경로>` 의 노드를 찾아 대표 글 하나(페이지가 보이는 것과 같은 차례)를 다시 가져와 답한다.
 * 정답 글은 이 길로 나가지 않는다. 중계의 안쪽 나눔은 보지 않는다 — 가짜 backend(fetch) 앞에서 `GET` 의 답과 backend 가 받은 요청만 본다.
 */
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

// ---- 가짜 글 저장소: 트리와 글 ----

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme", "index.md": "index",
};

function docRef(path: string): TreeDocRef {
  const fileName = path.split("/").pop() ?? "";
  const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
  return { path, doc_kind: docKind, form: ["question", "summary", "answer"].includes(docKind) ? "chapter" : "post" };
}

function treeNode(path: string, isSubject: boolean, fileNames: string[], children: TreeNode[] = []): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: path === "" ? null : segments.slice(0, -1).join("/"),
    is_subject: isSubject, children, docs: fileNames.map((fileName) => docRef(path === "" ? fileName : `${path}/${fileName}`)),
  };
}

const TREE: TreeNode = treeNode("", false, ["README.md"], [
  treeNode("cs", false, ["README.md"], [
    treeNode("cs/distributed", false, ["README.md"], [
      treeNode("cs/distributed/15-saga", true, ["1-question.md", "2-summary.md", "3-answer.md"]),
      treeNode("cs/distributed/16-outbox", true, ["1-question.md", "2-summary.md", "3-answer.md"]),
      treeNode("cs/distributed/17-answer-only", true, ["3-answer.md"]),
    ]),
  ]),
  treeNode("notes", false, ["README.md"], [
    treeNode("notes/single-post", true, ["README.md", "journal.md"]),
    treeNode("notes/many-posts", true, ["README.md", "day-1.md", "day-2.md"]),
    treeNode("notes/readme-only", true, ["README.md"]),
    treeNode("notes/chapter", true, ["1-question.md", "2-summary.md", "3-answer.md", "README.md"]),
    treeNode("notes/no-readme-folder", false, [], [
      treeNode("notes/no-readme-folder/inner", true, ["journal.md"]),
    ]),
  ]),
]);

/** 트리에 있는 글은 모두 backend 가 내준다(가짜) — 글의 내용은 경로를 담은 한 줄 */
function allDocRefs(node: TreeNode): TreeDocRef[] {
  return [...node.docs, ...node.children.flatMap(allDocRefs)];
}
const STORED_DOCS = new Map<string, DocData>(allDocRefs(TREE).map((ref) => [ref.path, {
  path: ref.path, topic: ref.path.split("/").slice(0, -1).join("/"), subject: "", doc_kind: ref.doc_kind, form: ref.form,
  markdown: `# 내용: ${ref.path}`,
}]));

const docEnvelope = (doc: DocData) => ({ success: true, data: doc });
const treeEnvelope = () => ({ success: true, data: { commit_sha: "c".repeat(40), tree: TREE } });

type Respond = (call: BackendCall) => Response | Promise<Response>;

/** 가짜 backend — `/api/doc` 는 저장된 글이면 200, 없으면 404 not_found / `/api/tree` 는 트리. 칸마다 갈아 끼울 수 있다 */
function storeBackend(overrides: { doc?: (path: string) => Response | Promise<Response> | undefined; tree?: Respond } = {}) {
  return fakeBackend((call) => {
    if (call.url.pathname === "/api/tree") return overrides.tree ? overrides.tree(call) : backendResponse(200, treeEnvelope());
    if (call.url.pathname === "/api/doc") {
      const path = call.url.searchParams.get("path") ?? "";
      const overridden = overrides.doc?.(path);
      if (overridden !== undefined) return overridden;
      const stored = STORED_DOCS.get(path);
      return stored ? backendResponse(200, docEnvelope(stored)) : backendRejection(404, "not_found");
    }
    return backendRejection(404, "unexpected_path");
  });
}

const docCalls = (calls: BackendCall[]) => calls.filter((call) => call.url.pathname === "/api/doc");
const treeCalls = (calls: BackendCall[]) => calls.filter((call) => call.url.pathname === "/api/tree");
const requestedDocPaths = (calls: BackendCall[]) => docCalls(calls).map((call) => call.url.searchParams.get("path"));

async function relay(path: string, headers: Record<string, string> = {}) {
  const response = await GET(new NextRequest(`http://front.test/api/doc?path=${encodeURIComponent(path)}`, { headers }));
  return { status: response.status, body: await response.json() };
}

const NOT_FOUND_BODY = { success: false, error: { code: "not_found" } };

describe("문서 중계 — 주제 · 폴더 링크는 대표 글을 연다", () => {
  it("없는 <경로>.md 이고 <경로> 가 cs 주제면 정리 글을 답한다", async () => {
    const { calls } = storeBackend();
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(200);
    expect(body).toEqual(docEnvelope(STORED_DOCS.get("cs/distributed/15-saga/2-summary.md")!));
    expect(body.data.path).toBe("cs/distributed/15-saga/2-summary.md");
    expect(requestedDocPaths(calls)).toEqual(["cs/distributed/15-saga.md", "cs/distributed/15-saga/2-summary.md"]);
    expect(treeCalls(calls)).toHaveLength(1);
  });

  it("없는 <경로>.md 이고 <경로> 가 폴더면 그 폴더의 README 를 답한다", async () => {
    storeBackend();
    const { status, body } = await relay("cs/distributed.md");
    expect(status).toBe(200);
    expect(body).toEqual(docEnvelope(STORED_DOCS.get("cs/distributed/README.md")!));
  });

  it("없는 <경로>.md 이고 <경로> 가 글 하나인 주제면 그 글을 답한다(README 가 함께 있어도)", async () => {
    storeBackend();
    const { status, body } = await relay("notes/single-post.md");
    expect(status).toBe(200);
    expect(body.data.path).toBe("notes/single-post/journal.md");
    expect(body.data.markdown).toBe("# 내용: notes/single-post/journal.md");
  });

  it("없는 <경로>.md 이고 <경로> 가 글이 여럿인 주제면 README 를 답한다", async () => {
    storeBackend();
    const { status, body } = await relay("notes/many-posts.md");
    expect(status).toBe(200);
    expect(body.data.path).toBe("notes/many-posts/README.md");
  });

  it("없는 <경로>.md 이고 <경로> 가 내용 글 없이 README 만 있는 주제면 README 를 답한다", async () => {
    storeBackend();
    const { status, body } = await relay("notes/readme-only.md");
    expect(status).toBe(200);
    expect(body.data.path).toBe("notes/readme-only/README.md");
  });

  it("없는 <경로>.md 이고 <경로> 가 cs 밖의 묶음 주제면 정리 글을 답한다(README 가 있어도)", async () => {
    storeBackend();
    const { status, body } = await relay("notes/chapter.md");
    expect(status).toBe(200);
    expect(body.data.path).toBe("notes/chapter/2-summary.md");
  });

  it("README 가 없는 폴더는 고를 글이 없어 처음의 not_found 다", async () => {
    storeBackend();
    const { status, body } = await relay("notes/no-readme-folder.md");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
  });

  it("트리에 없는 경로는 처음의 not_found 다", async () => {
    const { calls } = storeBackend();
    const { status, body } = await relay("cs/distributed/99-nowhere.md");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
    expect(requestedDocPaths(calls)).toEqual(["cs/distributed/99-nowhere.md"]);
  });
});

describe("문서 중계 — 정답 글은 이 길로 나가지 않는다", () => {
  it("정답 글만 있는 주제는 not_found 다 — 정답 글을 backend 에 묻지도 않는다", async () => {
    const { calls } = storeBackend();
    const { status, body } = await relay("cs/distributed/17-answer-only.md");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
    expect(requestedDocPaths(calls)).not.toContain("cs/distributed/17-answer-only/3-answer.md");
  });

  it("다시 가져온 글의 doc_kind 가 answer 면 not_found 다 — 그 글의 내용을 싣지 않는다", async () => {
    const leaked: DocData = {
      ...STORED_DOCS.get("cs/distributed/15-saga/2-summary.md")!, doc_kind: "answer", markdown: "정답의 내용 — 새면 안 된다",
    };
    storeBackend({ doc: (path) => path === "cs/distributed/15-saga/2-summary.md" ? backendResponse(200, docEnvelope(leaked)) : undefined });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
    expect(JSON.stringify(body)).not.toContain("정답의 내용");
  });
});

describe("문서 중계 — 있는 글의 요청은 지금과 같다", () => {
  it("있는 글이면 트리를 부르지 않는다 — backend 를 한 번만 부르고 답을 그대로 넘긴다", async () => {
    const { calls } = storeBackend();
    const { status, body } = await relay("cs/distributed/15-saga/2-summary.md");
    expect(status).toBe(200);
    expect(body).toEqual(docEnvelope(STORED_DOCS.get("cs/distributed/15-saga/2-summary.md")!));
    expect(calls).toHaveLength(1);
    expect(treeCalls(calls)).toHaveLength(0);
  });

  it(".md 로 끝나지 않는 path 는 다시 찾지 않는다 — backend 의 not_found 를 그대로 넘긴다", async () => {
    const { calls } = storeBackend();
    const { status, body } = await relay("cs/distributed/15-saga");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
    expect(calls).toHaveLength(1);
  });
});

describe("문서 중계 — not_found 가 아닌 오류는 그대로다", () => {
  it.each([
    [403, "forbidden_path"],
    [422, "invalid_path"],
    [500, "internal_error"],
    [503, "storage_unavailable"],
  ])("backend 가 %i %s 로 답하면 트리를 부르지 않고 그 답을 그대로 넘긴다", async (statusCode, code) => {
    const { calls } = storeBackend({ doc: () => backendRejection(statusCode, code) });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(statusCode);
    expect(body).toEqual({ success: false, error: { code } });
    expect(calls).toHaveLength(1);
  });

  it("backend 에 닿지 못하면 503 backend_unreachable 이고 트리를 부르지 않는다", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed: connect ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchMock);
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(503);
    expect(body).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("문서 중계 — 트리가 실패하면 처음의 not_found 다", () => {
  it.each<[string, Respond]>([
    ["트리에 닿지 못함", () => { throw new TypeError("fetch failed: connect ECONNREFUSED"); }],
    ["트리가 500", () => backendRejection(500, "internal_error")],
    ["트리가 503", () => backendRejection(503, "storage_unavailable")],
    ["트리의 본문이 깨진 JSON", () => new Response("{ not json", { status: 200, headers: { "content-type": "application/json" } })],
  ])("%s 이면 404 not_found 를 답한다(500 으로 바꾸지 않는다)", async (_label, tree) => {
    const { calls } = storeBackend({ tree });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(404);
    expect(body).toEqual(NOT_FOUND_BODY);
    expect(requestedDocPaths(calls)).toEqual(["cs/distributed/15-saga.md"]);
  });
});

describe("문서 중계 — 대표 글을 다시 가져오다 실패하면 그 실패를 그대로 답한다", () => {
  it("대표 글의 backend 가 500 이면 그 답 그대로다", async () => {
    storeBackend({ doc: (path) => path === "cs/distributed/15-saga/2-summary.md" ? backendRejection(500, "internal_error") : undefined });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(500);
    expect(body).toEqual({ success: false, error: { code: "internal_error" } });
  });

  it("대표 글을 가져오다 backend 에 닿지 못하면 503 backend_unreachable 이다", async () => {
    storeBackend({
      doc: (path) => {
        if (path === "cs/distributed/15-saga/2-summary.md") throw new TypeError("fetch failed: connect ECONNREFUSED");
        return undefined;
      },
    });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(503);
    expect(body).toEqual({ success: false, error: { code: "backend_unreachable" } });
  });
});

describe("문서 중계 — 다시 찾는 길의 모든 backend 호출에 머리글이 실린다", () => {
  it("글 · 트리 · 대표 글의 호출 모두에 들어온 X-Request-Id 와 호출자 머리글(front)이 실린다", async () => {
    const { calls } = storeBackend();
    await relay("cs/distributed/15-saga.md", { "x-request-id": "trace-topic-link-1" });
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.headers.get("x-request-id")).toBe("trace-topic-link-1");
      expect(call.headers.get("x-caller-service")).toBe("front");
    }
  });
});

describe("문서 중계 — not_found 가 아닌 404 는 다시 찾지 않는다", () => {
  it("backend 가 404 인데 코드가 not_found 가 아니면 트리를 부르지 않고 그 답을 그대로 넘긴다", async () => {
    const { calls } = storeBackend({ doc: () => backendRejection(404, "visitor_unknown") });
    const { status, body } = await relay("cs/distributed/15-saga.md");
    expect(status).toBe(404);
    expect(body).toEqual({ success: false, error: { code: "visitor_unknown" } });
    expect(treeCalls(calls)).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });
});

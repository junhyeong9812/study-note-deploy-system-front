/** 테스트 전용 — 글 이력(⑧ H2 · H3)의 가짜 backend. 응답의 꼴은 backend `HistoryController`(H1 — a3437e9)의 것 그대로:
 * - `GET /api/history/recent` → `{commit_sha, complete, history{shallow, problem}, commits[{sha, at, title, docs[{path, kind, from?}], more_docs}]}`
 * - `GET /api/history/doc?path=` → `{path, complete, history, revisions[{sha, at, title, path}], more_revisions}` · 422 invalid_request · 404 not_found · 503 content_unavailable
 * - `GET /api/doc?path=&at=` → `{path, topic, subject, doc_kind, form, markdown, at}` · 그 판에 없으면 404 not_found
 * `at` 은 git 의 `%cI`(커밋 시각, 오프셋이 붙은 ISO 8601). backend 의 봉투는 `backendGet` 이 벗긴다 — 이 가짜는 `backendGet` 의 자리에 선다. */
import { BackendError, type DocData, type TreeData, type TreeNode } from "@/shared/api/backend";

export const KIND_BY_FILE_NAME: Record<string, string> = {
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

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md"];

/** 사이트의 트리 — 숨김 폴더(docs · templates)는 backend 가 이미 뺀다(트리에 없다) */
export const HISTORY_TREE: TreeData = {
  commit_sha: "c".repeat(40),
  tree: treeNode("", [], {
    subject: false,
    children: [
      treeNode("cs", ["README.md"], {
        subject: false,
        children: [
          treeNode("cs/os", ["README.md"], { subject: false, children: [treeNode("cs/os/process", CHAPTER_FILES, { subject: true })] }),
          treeNode("cs/gc-tuning", ["gc-tuning.md"], { subject: true }),
        ],
      }),
      treeNode("languages", [], { subject: false, children: [treeNode("languages/basics", CHAPTER_FILES, { subject: true })] }),
    ],
  }),
};

export const SUMMARY_PATH = "cs/os/process/2-summary.md";
export const ANSWER_PATH = "cs/os/process/3-answer.md";

export const SHA_NEW = "1".repeat(40);
export const SHA_OLD = "2".repeat(40);
export const SHA_RENAMED = "3".repeat(40);
/** 그 글의 이력에 없는 40자 16진 — 트리 · 블롭의 ID 이거나 다른 글의 커밋 */
export const TREE_OBJECT_ID = "4".repeat(40);

export interface Revision { sha: string; at: string; title: string; path: string }
export interface DocHistoryData {
  path: string; complete: boolean; history: { shallow: boolean | null; problem: string | null };
  revisions: Revision[]; more_revisions: number;
}

/** 정리 글의 이력 — 가장 새 판이 앞. 가장 옛 판은 이름이 달랐다(이름 바뀜을 따라간 판) */
export function summaryHistory(overrides: Partial<DocHistoryData> = {}): DocHistoryData {
  return {
    path: SUMMARY_PATH, complete: true, history: { shallow: false, problem: null },
    revisions: [
      { sha: SHA_NEW, at: "2026-11-24T15:30:00Z", title: "프로세스 정리에 문맥 교환을 더함", path: SUMMARY_PATH },
      { sha: SHA_OLD, at: "2026-11-20T09:05:00+09:00", title: "프로세스 정리 처음 씀", path: SUMMARY_PATH },
      { sha: SHA_RENAMED, at: "2026-11-01T12:00:00+09:00", title: "옛 이름의 정리", path: "cs/os/proc/2-summary.md" },
    ],
    more_revisions: 0,
    ...overrides,
  };
}

/** 판마다의 정리 글 — (경로, 판) → 글. 없으면 그 판에 그 글이 없던 것(404) */
export const MARKDOWN_AT: Record<string, string> = {
  [`${SUMMARY_PATH}@${SHA_NEW}`]: "새 판의 정리 글: 문맥 교환까지",
  [`${SUMMARY_PATH}@${SHA_OLD}`]: "옛 판의 정리 글: 처음 쓴 것",
  [`cs/os/proc/2-summary.md@${SHA_RENAMED}`]: "옛 이름 판의 정리 글",
};

/** 지금 판의 글 */
export const MARKDOWN_NOW: Record<string, string> = {
  [SUMMARY_PATH]: "지금 판의 정리 글: 실행 중인 프로그램이 프로세스다.",
  [ANSWER_PATH]: "지금 판의 정답 글",
  "cs/os/process/1-question.md": "지금 판의 질문 글",
  "cs/gc-tuning/gc-tuning.md": "지금 판의 GC 글",
  "cs/README.md": "cs README", "cs/os/README.md": "os README",
};

export interface FakeHistoryBackend {
  /** `backendGet` 이 받은 경로 그대로(차례대로) */
  calls: string[];
  /** 글 하나의 이력의 답 — 경로마다. 함수면 부를 때마다 계산(Promise 도 된다), BackendError 면 던진다 */
  docHistory: Record<string, DocHistoryData | BackendError | (() => unknown)>;
  recent: unknown;
  treeFails: boolean;
  /** 옛 판을 읽은 답의 doc_kind — `<경로>@<sha>` 마다(없으면 파일 이름으로 — backend 의 DocClassifier 표의 일부) */
  docKindAt: Record<string, string>;
}

export function fakeHistoryBackend(): FakeHistoryBackend & { backendGet: (path: string) => Promise<unknown> } {
  const state: FakeHistoryBackend = { calls: [], docHistory: { [SUMMARY_PATH]: summaryHistory() }, recent: null, treeFails: false, docKindAt: {} };
  const backendGet = async (path: string): Promise<unknown> => {
    state.calls.push(path);
    const url = new URL(path, "http://backend.test");
    if (url.pathname === "/api/tree") {
      if (state.treeFails) throw new BackendError("backend_unreachable", 503);
      return HISTORY_TREE;
    }
    if (url.pathname === "/api/history/recent") {
      const recent = state.recent;
      if (recent instanceof BackendError) throw recent;
      if (typeof recent === "function") return (recent as () => unknown)();
      return recent;
    }
    if (url.pathname === "/api/history/doc") {
      const docPath = url.searchParams.get("path") ?? "";
      const answer = state.docHistory[docPath];
      if (answer === undefined) throw new BackendError("not_found", 404);
      if (answer instanceof BackendError) throw answer;
      if (typeof answer === "function") return (answer as () => unknown)();
      return structuredClone(answer);
    }
    if (url.pathname === "/api/doc") {
      const docPath = url.searchParams.get("path") ?? "";
      const at = url.searchParams.get("at");
      const markdown = at === null ? MARKDOWN_NOW[docPath] : MARKDOWN_AT[`${docPath}@${at}`];
      if (markdown === undefined) throw new BackendError("not_found", 404);
      const segments = docPath.split("/");
      const document: DocData & { at: string | null } = {
        path: docPath, topic: segments[0], subject: segments[segments.length - 2] ?? segments[0],
        doc_kind: (at !== null ? state.docKindAt[`${docPath}@${at}`] : undefined) ?? KIND_BY_FILE_NAME[segments[segments.length - 1]] ?? "post",
        form: "chapter", markdown, at,
      };
      return document;
    }
    throw new BackendError("not_found", 404);
  };
  return Object.assign(state, { backendGet });
}

/** `calls` 가운데 그 경로(질의 앞)로 간 것 */
export function callsTo(calls: string[], pathname: string): URL[] {
  return calls.map((call) => new URL(call, "http://backend.test")).filter((url) => url.pathname === pathname);
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

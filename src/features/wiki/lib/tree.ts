import type { TreeDocRef, TreeNode } from "@/shared/api/backend";

/** 경로("cs/systems/lsm-tree")로 트리에서 노드 탐색 */
export function findNode(root: TreeNode, path: string): TreeNode | null {
  if (path === "" || path === root.path) return root;
  const segments = path.split("/");
  let current: TreeNode | undefined = root;
  for (let depth = 0; depth < segments.length; depth++) {
    current = current?.children.find((child) => child.name === segments[depth]);
    if (!current) return null;
  }
  return current;
}

const KIND_ORDER: Record<string, number> = { question: 1, summary: 2, answer: 3 };
/** 챕터 3형 — 주제 페이지는 이 3탭을 고정 노출(없으면 "작성 전") */
export const CHAPTER_KINDS = ["question", "summary", "answer"] as const as unknown as string[];
export const KIND_LABEL: Record<string, string> = {
  question: "1 · 질문", summary: "2 · 정리", answer: "3 · 정답",
  index: "목차", readme: "README", post: "기록",
};

export function chapterTabs(node: TreeNode) {
  return node.docs
    .filter((doc) => KIND_ORDER[doc.doc_kind])
    .sort((a, b) => KIND_ORDER[a.doc_kind] - KIND_ORDER[b.doc_kind]);
}

export function otherDocs(node: TreeNode) {
  return node.docs.filter((doc) => !KIND_ORDER[doc.doc_kind]);
}

/** 정답 문서의 파일 이름(backend `DocClassifier` 의 answer) — 트리가 없는 브라우저 쪽이 정답 글을 가리는 데 쓴다 */
export const ANSWER_FILE_NAME = "3-answer.md";

export function isAnswerDocPath(docPath: string): boolean {
  return docPath.split("/").pop() === ANSWER_FILE_NAME;
}

/** 사이트에서 열 수 있는 글 — 지금 트리에 있고(숨김 폴더 · 지운 글은 트리에 없다) 정답이 아닌 문서. 아니면 null */
export function openableDoc(root: TreeNode, docPath: string): TreeDocRef | null {
  const folderPath = docPath.split("/").slice(0, -1).join("/");
  const folder = findNode(root, folderPath);
  const doc = folder?.docs.find((candidate) => candidate.path === docPath) ?? null;
  return doc !== null && doc.doc_kind !== "answer" ? doc : null;
}

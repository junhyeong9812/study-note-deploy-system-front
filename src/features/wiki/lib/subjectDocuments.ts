import type { TreeDocRef, TreeNode } from "@/shared/api/backend";
import { isCsTopic } from "@/features/quiz/lib/csTopic";
import { CHAPTER_KINDS } from "@/features/wiki/lib/tree";

/** 주제 화면(묶음 · 여러 기록 · 폴백)을 그리려고 서버가 backend 에서 가져올 문서.
 * cs 주제는 정리 문서만 — 질문 문서(퀴즈가 낸다)와 정답 문서(답을 낸 뒤에만 보인다)는 가져오지 않는다. */
export function documentsToLoad(node: TreeNode): TreeDocRef[] {
  if (isCsTopic(node)) return node.docs.filter((doc) => doc.doc_kind === "summary");
  const isChapter = node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind));
  const contentDocs = node.docs.filter((doc) => doc.doc_kind !== "readme" && doc.doc_kind !== "index");
  //  다중 목록은 node.docs 참조 + README intro만 쓰므로 content post 내용은 안 가져온다.
  return node.docs.filter((doc) =>
    CHAPTER_KINDS.includes(doc.doc_kind) || doc.doc_kind === "readme" ||
    (!isChapter && contentDocs.length <= 1));   // 폴백(빈/단일 실패)만 전량(소량)
}

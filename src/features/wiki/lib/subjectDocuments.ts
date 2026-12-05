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

/** 주제 · 폴더의 대표 글 하나 — 미리보기 창이 `/wiki/<노드>` 링크로 열 글(페이지가 보이는 것과 같은 차례). 없으면 null.
 * 폴더 → README · cs 주제 → 정리 글 · 묶음 주제 → 정리 글, 없으면 질문 글(페이지의 첫 탭) ·
 * 그 밖의 주제 → 내용 글이 하나면 그 글, 아니면 README, 그것도 없고 글이 하나뿐이면 그 글. 정답 글은 고르지 않는다. */
export function representativeDocument(node: TreeNode): TreeDocRef | null {
  const ofKind = (docKind: string) => node.docs.find((doc) => doc.doc_kind === docKind);
  let chosen: TreeDocRef | undefined;
  if (!node.is_subject) {
    chosen = node.docs.find((doc) => doc.path.endsWith("README.md"));
  } else if (isCsTopic(node)) {
    chosen = ofKind("summary");   // 질문은 퀴즈가 낸다 — 페이지도 정리 글만 보인다
  } else if (node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind))) {
    chosen = ofKind("summary") ?? ofKind("question");
  } else {
    const contentDocs = node.docs.filter((doc) => doc.doc_kind !== "readme" && doc.doc_kind !== "index");
    chosen = contentDocs.length === 1 ? contentDocs[0] : ofKind("readme") ?? (node.docs.length === 1 ? node.docs[0] : undefined);
  }
  return chosen !== undefined && chosen.doc_kind !== "answer" ? chosen : null;
}

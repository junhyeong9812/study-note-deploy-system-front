import type { TreeDocRef, TreeNode } from "@/shared/api/backend";

/** 주제 화면(묶음 · 여러 기록 · 폴백)을 그리려고 서버가 backend 에서 가져올 문서.
 * cs 주제는 정리 문서만 — 질문 문서(퀴즈가 낸다)와 정답 문서(답을 낸 뒤에만 보인다)는 가져오지 않는다. */
export function documentsToLoad(node: TreeNode): TreeDocRef[] {
  void node;
  throw new Error("구현 전 — 04b");
}

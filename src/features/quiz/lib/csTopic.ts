import type { TreeNode } from "@/shared/api/backend";

/** cs 주제 — 경로가 `cs/` 로 시작하고 질문 · 정리 · 정답 문서 묶음(chapter)인 주제. 이 주제의 화면은 새 배치(정리 글 · 퀴즈 · 질문 칸)다. */
export function isCsTopic(node: TreeNode): boolean {
  void node;
  throw new Error("구현 전 — 04b");
}

/** 퀴즈의 주제 값(backend `GET /api/quiz/questions?topic=`) — cs 주제면 그 노드의 경로, 아니면 null */
export function quizTopicOf(node: TreeNode): string | null {
  void node;
  throw new Error("구현 전 — 04b");
}

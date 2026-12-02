import type { TreeNode } from "@/shared/api/backend";
import { CHAPTER_KINDS } from "@/features/wiki/lib/tree";

/** 퀴즈가 받는 주제의 첫 폴더 — backend 의 주제 경로 판정(`QuizService.isTopicPath`)과 같은 둘 */
const QUIZ_TOP_FOLDERS = ["cs/", "playground/"];

/** 퀴즈 주제(이름은 처음의 "cs 주제"를 그대로 둔다) — 경로가 `cs/` 또는 `playground/` 로 시작하고 질문 · 정리 · 정답 문서 묶음(chapter)인 주제.
 *  이 주제의 화면은 새 배치(정리 글 · 퀴즈 · 질문 칸)다. */
export function isCsTopic(node: TreeNode): boolean {
  return node.is_subject && QUIZ_TOP_FOLDERS.some((folder) => node.path.startsWith(folder)) &&
    node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind));
}

/** 퀴즈의 주제 값(backend `GET /api/quiz/questions?topic=`) — 퀴즈 주제([isCsTopic])면 그 노드의 경로, 아니면 null */
export function quizTopicOf(node: TreeNode): string | null {
  return isCsTopic(node) ? node.path : null;
}

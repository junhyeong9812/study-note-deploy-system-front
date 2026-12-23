import type { TreeNode } from "@/shared/api/backend";
import { CHAPTER_KINDS } from "@/features/wiki/lib/tree";

/** 퀴즈가 받는 주제의 첫 폴더 — backend 의 주제 경로 판정(`QuizService.isTopicPath`)에서 `history` 를 뺀 셋(변천사 편의 퀴즈는 단계 학습에서 낸다) */
const QUIZ_TOP_FOLDERS = ["cs/", "playground/", "languages/"];

/** 퀴즈 주제(이름은 처음의 "cs 주제"를 그대로 둔다) — 경로가 `cs/` · `playground/` · `languages/` 로 시작하고 질문 · 정리 · 정답 문서 묶음(chapter)인 주제.
 *  이 주제의 화면은 새 배치(정리 글 · 퀴즈 · 질문 칸)다. */
export function isCsTopic(node: TreeNode): boolean {
  return node.is_subject && QUIZ_TOP_FOLDERS.some((folder) => node.path.startsWith(folder)) &&
    node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind));
}

/** 퀴즈의 주제 값(backend `GET /api/quiz/questions?topic=`) — 퀴즈 주제([isCsTopic])면 그 노드의 경로, 아니면 null */
export function quizTopicOf(node: TreeNode): string | null {
  return isCsTopic(node) ? node.path : null;
}

/** 퀴즈의 주제 값을 글의 경로만으로 — 경로가 `cs/` · `playground/` · `languages/` 로 시작하고 질문 · 정리 글(`1-question.md` · `2-summary.md`)이면 부모 폴더의 경로, 아니면 null.
 *  트리 없이 고르는 분할 창이 쓴다 — 퀴즈가 실제로 있는지는 backend 의 답(`quiz_available`)이 정한다. */
export function quizTopicOfDocPath(docPath: string): string | null {
  const slash = docPath.lastIndexOf("/");
  const fileName = docPath.slice(slash + 1);
  if (slash < 0 || (fileName !== "1-question.md" && fileName !== "2-summary.md")) return null;
  if (!QUIZ_TOP_FOLDERS.some((folder) => docPath.startsWith(folder))) return null;
  return docPath.slice(0, slash);
}

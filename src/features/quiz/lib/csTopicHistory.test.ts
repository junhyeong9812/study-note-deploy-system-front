import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { isCsTopic, quizTopicOf, quizTopicOfDocPath } from "./csTopic";

/*
 * 변천사(`history/`) 갱신 task 02 — front 4(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 위키의 퀴즈 창(세 탭 · 분할 창의 퀴즈)은 `history` 에 열지 않는다 — 퀴즈 주제의 판정은 `cs/` · `playground/` 그대로.
 * backend 의 주제 경로 판정이 `history/S/S` 를 받게 되어도(backend 1) front 의 위키 퀴즈 판정은 넓히지 않는다.
 */

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

function treeNode(path: string, fileNames: string[]): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: true, children: [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

const HISTORY_POST = "history/rust/01-소유권";

describe("history 의 편은 위키의 퀴즈 주제가 아니다", () => {
  it.each<[string, string[]]>([
    ["질문 · 정답 · post(되돌린 backend 의 트리)", ["1-question.md", "3-answer.md", "post.md"]],
    ["질문 · 정리 · 정답(cs 의 꼴)", ["1-question.md", "2-summary.md", "3-answer.md"]],
    ["post 하나", ["post.md"]],
  ])("편의 docs 가 %s 여도 isCsTopic 은 false · quizTopicOf 는 null", (_label, fileNames) => {
    const node = treeNode(HISTORY_POST, fileNames);
    expect(isCsTopic(node)).toBe(false);
    expect(quizTopicOf(node)).toBeNull();
  });

  it.each(["1-question.md", "2-summary.md", "post.md", "3-answer.md"])("분할 창의 판정: history 편의 %s 은 퀴즈의 주제가 없다(null)", (fileName) => {
    expect(quizTopicOfDocPath(`${HISTORY_POST}/${fileName}`)).toBeNull();
  });

  it("cs · playground 의 판정은 지금 그대로 — 질문 · 정리 글이면 부모 폴더가 주제", () => {
    expect(quizTopicOfDocPath("cs/os/process/2-summary.md")).toBe("cs/os/process");
    expect(quizTopicOfDocPath("playground/redis/01-strings/1-question.md")).toBe("playground/redis/01-strings");
    expect(quizTopicOf(treeNode("cs/os/process", ["1-question.md", "2-summary.md", "3-answer.md"]))).toBe("cs/os/process");
  });
});

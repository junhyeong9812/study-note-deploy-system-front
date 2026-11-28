import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { isCsTopic, quizTopicOf } from "./csTopic";

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

/** backend `/api/tree` 의 노드 꼴 — 파일 이름에서 문서 종류를 정한다(DocClassifier 와 같은 규칙) */
function treeNode(path: string, fileNames: string[], isSubject = true): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"),
    is_subject: isSubject, children: [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md"];

describe("isCsTopic — cs 주제의 판별", () => {
  it("cs/ 아래의 질문 · 정리 · 정답 묶음 주제는 cs 주제다(두 단 · 세 단)", () => {
    expect(isCsTopic(treeNode("cs/os/01-kernel-and-user-mode", CHAPTER_FILES))).toBe(true);
    expect(isCsTopic(treeNode("cs/architecture/domain-modeling/00-overview", CHAPTER_FILES))).toBe(true);
  });

  it("cs 로 시작하지만 cs/ 가 아닌 폴더의 묶음은 cs 주제가 아니다", () => {
    expect(isCsTopic(treeNode("csharp/linq", CHAPTER_FILES))).toBe(false);
    expect(isCsTopic(treeNode("cs-extra/os/process", CHAPTER_FILES))).toBe(false);
  });

  it("cs 아래의 폴더는 cs 주제가 아니다", () => {
    expect(isCsTopic(treeNode("cs/os", ["README.md"], false))).toBe(false);
    expect(isCsTopic(treeNode("cs/os", CHAPTER_FILES, false))).toBe(false);
  });

  it("cs 아래의 단일 문서 주제는 cs 주제가 아니다", () => {
    expect(isCsTopic(treeNode("cs/notes/gc-tuning", ["gc-tuning.md"]))).toBe(false);
    expect(isCsTopic(treeNode("cs/notes/intro", ["README.md"]))).toBe(false);
  });

  it("다른 폴더의 묶음 주제는 cs 주제가 아니다", () => {
    expect(isCsTopic(treeNode("languages/kotlin/basics", CHAPTER_FILES))).toBe(false);
    expect(isCsTopic(treeNode("practice/cs/os", CHAPTER_FILES))).toBe(false);
  });
});

describe("quizTopicOf — 퀴즈의 주제 값", () => {
  it("cs 주제의 주제 값은 노드의 경로 그대로다(backend 의 `cs/os/process` 꼴 — 앞뒤 빗금 없음)", () => {
    expect(quizTopicOf(treeNode("cs/os/01-kernel-and-user-mode", CHAPTER_FILES))).toBe("cs/os/01-kernel-and-user-mode");
    expect(quizTopicOf(treeNode("cs/architecture/domain-modeling/00-overview", CHAPTER_FILES)))
      .toBe("cs/architecture/domain-modeling/00-overview");
  });

  it("cs 주제가 아니면 주제 값이 없다", () => {
    expect(quizTopicOf(treeNode("csharp/linq", CHAPTER_FILES))).toBeNull();
    expect(quizTopicOf(treeNode("cs/os", ["README.md"], false))).toBeNull();
    expect(quizTopicOf(treeNode("cs/notes/gc-tuning", ["gc-tuning.md"]))).toBeNull();
    expect(quizTopicOf(treeNode("languages/kotlin/basics", CHAPTER_FILES))).toBeNull();
  });
});

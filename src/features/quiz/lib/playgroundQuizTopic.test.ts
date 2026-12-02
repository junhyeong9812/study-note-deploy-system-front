import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { documentsToLoad } from "@/features/wiki/lib/subjectDocuments";
import { quizTopicOf } from "./csTopic";

/**
 * 퀴즈 진입의 판정 — `playground/` 아래의 주제도 `cs/` 주제와 같은 조건(주제 · 질문 · 정리 · 정답 묶음)으로 퀴즈의 주제가 된다.
 * 주제 화면은 그 판정을 따라 정리 문서만 가져온다(질문은 퀴즈가 내고, 정답은 답을 낸 뒤에만 보인다).
 */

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
const BISECT_TOPIC = "playground/python/python-data-structures/07-bisect";
const NUMBER_THEORY_TOPIC = "playground/cse/05-number-theory";

describe("quizTopicOf — playground 주제의 퀴즈 진입", () => {
  it("playground 아래의 질문 · 정리 · 정답 묶음 주제는 퀴즈의 주제다(조각 넷 · 셋) — 주제 값은 노드의 경로 그대로", () => {
    expect(quizTopicOf(treeNode(BISECT_TOPIC, CHAPTER_FILES))).toBe(BISECT_TOPIC);
    expect(quizTopicOf(treeNode(NUMBER_THEORY_TOPIC, CHAPTER_FILES))).toBe(NUMBER_THEORY_TOPIC);
  });

  it("cs 주제는 지금처럼 퀴즈의 주제다", () => {
    expect(quizTopicOf(treeNode("cs/os/01-kernel-and-user-mode", CHAPTER_FILES))).toBe("cs/os/01-kernel-and-user-mode");
  });

  it("playground 아래의 폴더는 퀴즈의 주제가 아니다", () => {
    expect(quizTopicOf(treeNode("playground/python", ["README.md"], false))).toBeNull();
    expect(quizTopicOf(treeNode("playground/cse", CHAPTER_FILES, false))).toBeNull();
  });

  it("playground 아래의 단일 문서 주제는 퀴즈의 주제가 아니다(cs 와 같은 조건)", () => {
    expect(quizTopicOf(treeNode("playground/notes/intro", ["README.md"]))).toBeNull();
    expect(quizTopicOf(treeNode("playground/notes/gc", ["gc.md"]))).toBeNull();
  });

  it("playground 로 시작하지만 playground/ 가 아닌 폴더 · 대문자 · 다른 폴더의 묶음은 퀴즈의 주제가 아니다", () => {
    expect(quizTopicOf(treeNode("playgroundx/cse/05-number-theory", CHAPTER_FILES))).toBeNull();
    expect(quizTopicOf(treeNode("playground-extra/cse/05-number-theory", CHAPTER_FILES))).toBeNull();
    expect(quizTopicOf(treeNode("Playground/cse/05-number-theory", CHAPTER_FILES))).toBeNull();
    expect(quizTopicOf(treeNode("languages/kotlin/basics", CHAPTER_FILES))).toBeNull();
    expect(quizTopicOf(treeNode("practice/playground/x", CHAPTER_FILES))).toBeNull();
  });
});

describe("documentsToLoad — playground 주제 화면이 가져올 문서", () => {
  it("playground 주제는 cs 주제처럼 정리 문서만 가져온다 — 질문 · 정답 문서는 가져오지 않는다", () => {
    expect(documentsToLoad(treeNode(BISECT_TOPIC, CHAPTER_FILES)).map((doc) => doc.path)).toEqual([`${BISECT_TOPIC}/2-summary.md`]);
    expect(documentsToLoad(treeNode(NUMBER_THEORY_TOPIC, CHAPTER_FILES)).map((doc) => doc.path))
      .toEqual([`${NUMBER_THEORY_TOPIC}/2-summary.md`]);
  });

  it("playgroundx 의 묶음은 퀴즈의 주제가 아니므로 지금처럼 질문 · 정리 · 정답을 가져온다", () => {
    expect(documentsToLoad(treeNode("playgroundx/cse/05", ["1-question.md", "2-summary.md", "3-answer.md"])).map((doc) => doc.path).sort())
      .toEqual(["playgroundx/cse/05/1-question.md", "playgroundx/cse/05/2-summary.md", "playgroundx/cse/05/3-answer.md"]);
  });
});

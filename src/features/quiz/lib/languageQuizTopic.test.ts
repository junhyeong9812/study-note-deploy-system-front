import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { documentsToLoad, representativeDocument } from "@/features/wiki/lib/subjectDocuments";
import { quizTopicOf, quizTopicOfDocPath } from "./csTopic";

/*
 * 언어 주제(`languages/<언어>/<갈래>/<주제>`)의 퀴즈 판정 — 받음과 거절의 표(명세 2026-12-23 languages-in-path 2절 1 · 설계 1.2).
 * 질문 글이 없는 주제(`언어-특성` 넷 · `python/basics` — README 하나)는 퀴즈가 아니라 읽을 글이다.
 * 경로의 글자(`..` · 숨김 폴더)를 막는 것은 backend 다 — 화면이 그 거절을 따르는지는 `wiki/[...slug]/languageTopic.test.tsx` 가 본다.
 */

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

/** backend `/api/tree` 의 노드 꼴 — 파일 이름에서 문서 종류를 정한다 */
function treeNode(path: string, fileNames: string[], isSubject = true): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: isSubject, children: [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

const CHAPTER_FILES = ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md"];
const LANGUAGE_TOPICS = ["languages/java/syntax/39-collections-map", "languages/web-api/01-dom", "languages/css/syntax/01-selectors"];
const TOPICS_WITHOUT_QUESTIONS = [
  "languages/go/언어-특성", "languages/java/언어-특성", "languages/kotlin/언어-특성", "languages/rust/언어-특성", "languages/python/basics",
];

describe("언어 주제의 퀴즈 판정 — 받음", () => {
  it.each(LANGUAGE_TOPICS)("%s 는 퀴즈의 주제이고 주제 값은 노드의 경로 그대로다", (topic) => {
    expect(quizTopicOf(treeNode(topic, CHAPTER_FILES))).toBe(topic);
  });

  it.each(LANGUAGE_TOPICS)("%s 의 화면이 가져올 글과 대표 글은 정리 글 하나다 — 질문 · 정답 글이 아니다", (topic) => {
    const node = treeNode(topic, CHAPTER_FILES);
    expect(documentsToLoad(node).map((doc) => doc.path)).toEqual([`${topic}/2-summary.md`]);
    expect(representativeDocument(node)?.path).toBe(`${topic}/2-summary.md`);
  });

  it("정리 글이 없는 언어 주제도 질문 · 정답 글을 대신 가져오거나 대표 글로 고르지 않는다", () => {
    const node = treeNode("languages/java/syntax/99-draft", ["1-question.md", "3-answer.md"]);
    expect(documentsToLoad(node)).toEqual([]);
    expect(representativeDocument(node)).toBeNull();
  });
});

describe("언어 주제의 퀴즈 판정 — 거절", () => {
  it.each(TOPICS_WITHOUT_QUESTIONS)("질문 글이 없는 %s 는 퀴즈의 주제가 아니고, 그 글(README)이 화면의 글이다", (topic) => {
    const node = treeNode(topic, ["README.md"]);
    expect(quizTopicOf(node)).toBeNull();
    expect(quizTopicOfDocPath(`${topic}/README.md`)).toBeNull();
    expect(documentsToLoad(node).map((doc) => doc.path)).toEqual([`${topic}/README.md`]);
  });

  it.each([
    ["languages 로 시작하지만 다른 폴더", "languagesx/java/syntax/01-variables"],
    ["대문자 폴더", "Languages/java/syntax/01-variables"],
    ["다른 폴더 아래의 languages", "docs/languages/java/01-variables"],
    ["참고 폴더", "reference/languages/java/01-variables"],
  ])("%s(%s)는 노드로도 글의 경로로도 퀴즈가 아니다", (_label, topic) => {
    expect(quizTopicOf(treeNode(topic, CHAPTER_FILES))).toBeNull();
    expect(quizTopicOfDocPath(`${topic}/2-summary.md`)).toBeNull();
  });

  it("주제가 아닌 폴더(languages · 언어 · 갈래)는 퀴즈의 주제가 아니다", () => {
    for (const folder of ["languages", "languages/java", "languages/java/syntax"]) {
      expect(quizTopicOf(treeNode(folder, CHAPTER_FILES, false)), folder).toBeNull();
    }
  });
});

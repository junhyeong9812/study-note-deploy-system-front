import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { documentsToLoad, representativeDocument } from "./subjectDocuments";

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme",
};

function subjectNode(path: string, fileNames: string[]): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"),
    is_subject: true, children: [],
    docs: fileNames.map((fileName) => {
      const docKind = KIND_BY_FILE_NAME[fileName] ?? "post";
      return { path: `${path}/${fileName}`, doc_kind: docKind, form: docKind === "post" ? "post" : "chapter" };
    }),
  };
}

function loadedPaths(node: TreeNode): string[] {
  return documentsToLoad(node).map((doc) => doc.path).sort();
}

describe("documentsToLoad — 주제 화면이 가져올 문서", () => {
  it("cs 주제는 정리 문서만 가져온다 — 질문 · 정답 문서는 가져오지 않는다", () => {
    expect(loadedPaths(subjectNode("cs/os/process", ["1-question.md", "2-summary.md", "3-answer.md", "metadata.md"])))
      .toEqual(["cs/os/process/2-summary.md"]);
  });

  it("cs 주제에 정리 문서가 없어도 질문 · 정답 문서를 대신 가져오지 않는다", () => {
    expect(loadedPaths(subjectNode("cs/os/draft", ["1-question.md", "3-answer.md"]))).toEqual([]);
  });

  it("cs 가 아닌 묶음은 지금처럼 질문 · 정리 · 정답과 README 를 가져온다(그 밖의 기록은 아니다)", () => {
    expect(loadedPaths(subjectNode("languages/kotlin/basics",
      ["1-question.md", "2-summary.md", "3-answer.md", "README.md", "metadata.md"])))
      .toEqual([
        "languages/kotlin/basics/1-question.md", "languages/kotlin/basics/2-summary.md",
        "languages/kotlin/basics/3-answer.md", "languages/kotlin/basics/README.md",
      ]);
  });

  it("csharp 의 묶음은 cs 주제가 아니므로 정답 문서까지 셋을 가져온다", () => {
    expect(loadedPaths(subjectNode("csharp/linq", ["1-question.md", "2-summary.md", "3-answer.md"])))
      .toEqual(["csharp/linq/1-question.md", "csharp/linq/2-summary.md", "csharp/linq/3-answer.md"]);
  });

  it("기록이 여럿인 주제는 지금처럼 README 만 가져온다(기록은 목록으로만)", () => {
    expect(loadedPaths(subjectNode("cs/notes", ["README.md", "gc-tuning.md", "jit.md"])))
      .toEqual(["cs/notes/README.md"]);
  });

  it("글이 하나뿐인 주제(단일 문서를 못 읽었을 때의 폴백)는 지금처럼 문서 전부를 가져온다", () => {
    expect(loadedPaths(subjectNode("issue/gc-pause", ["gc-pause.md", "README.md"])))
      .toEqual(["issue/gc-pause/README.md", "issue/gc-pause/gc-pause.md"]);
  });
});

/** 대표 글 테스트의 노드 — 글마다 (파일 이름, doc_kind) 를 바로 준다 */
function nodeWithDocs(path: string, isSubject: boolean, docs: [string, string][]): TreeNode {
  const segments = path.split("/");
  return {
    name: segments[segments.length - 1], path, prev: segments.slice(0, -1).join("/"), is_subject: isSubject, children: [],
    docs: docs.map(([fileName, docKind]) => ({ path: `${path}/${fileName}`, doc_kind: docKind, form: "post" })),
  };
}

const representativePath = (node: TreeNode) => representativeDocument(node)?.path ?? null;

describe("representativeDocument — 주제 · 폴더의 대표 글", () => {
  it("목차 글(index) 하나뿐인 주제는 그 글이다", () => {
    expect(representativePath(nodeWithDocs("opensource/keycloak/concepts", true, [["index.md", "index"]])))
      .toBe("opensource/keycloak/concepts/index.md");
  });

  it("README 없이 글이 여럿인 주제는 고를 글이 없다", () => {
    expect(representativePath(nodeWithDocs("notes/days", true, [["index.md", "index"], ["day-1.md", "post"], ["day-2.md", "post"]])))
      .toBeNull();
  });

  it("내용 글이 없고 README 와 목차 글이 있는 주제는 README 다", () => {
    expect(representativePath(nodeWithDocs("notes/intro", true, [["README.md", "readme"], ["index.md", "index"]])))
      .toBe("notes/intro/README.md");
  });

  it("cs 밖의 묶음 주제에 정리 글이 없으면 질문 글이다(정답 글이 아니다)", () => {
    expect(representativePath(nodeWithDocs("java/legacy-topic", true, [["problem.md", "question"], ["analyze.md", "answer"]])))
      .toBe("java/legacy-topic/problem.md");
  });

  it("묶음 주제에 정리 · 질문 글이 없고 정답 글만 있으면 고를 글이 없다", () => {
    expect(representativePath(nodeWithDocs("java/answer-only", true, [["analyze.md", "answer"], ["README.md", "readme"]])))
      .toBeNull();
  });

  it("cs 주제는 정리 글이 없어도 질문 글을 고르지 않는다(질문은 퀴즈가 낸다)", () => {
    expect(representativePath(nodeWithDocs("cs/os/draft", true, [["1-question.md", "question"], ["3-answer.md", "answer"]])))
      .toBeNull();
  });
});

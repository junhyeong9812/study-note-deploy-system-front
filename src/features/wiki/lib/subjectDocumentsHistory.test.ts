import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/shared/api/backend";
import { isHistoryStudyDocPath, representativeDocument, withHistoryPostOnly } from "./subjectDocuments";

/*
 * 변천사(`history/`) 갱신 task 02 — front 1(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 변천사 편은 늘 단일 글 — 대표 글(미리보기 창 · `/api/doc?path=<편>.md` 의 대표 글)도 트리가 무엇을 주든 `post.md` 다
 * (지금은 질문 글이 있으면 묶음 주제로 보아 질문 글을 고른다 — 설계 탐색 2(나)).
 */

const KIND_BY_FILE_NAME: Record<string, string> = {
  "1-question.md": "question", "2-summary.md": "summary", "3-answer.md": "answer", "README.md": "readme", "4-study.md": "study",
};

function subjectNode(path: string, fileNames: string[]): TreeNode {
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
const representativePath = (node: TreeNode) => representativeDocument(node)?.path ?? null;

describe("representativeDocument — 변천사 편의 대표 글은 post.md", () => {
  it.each<[string, string[]]>([
    ["질문 · 정답 · post(되돌린 backend 의 트리)", ["1-question.md", "3-answer.md", "post.md"]],
    ["질문 · 정리 · 정답 · post", ["1-question.md", "2-summary.md", "3-answer.md", "post.md"]],
    ["post 와 다른 글 · 메타", ["metadata.md", "notes.md", "post.md"]],
    ["post 하나", ["post.md"]],
  ])("편의 docs 가 %s 이어도 대표 글은 그 편의 post.md 다", (_label, fileNames) => {
    expect(representativePath(subjectNode(HISTORY_POST, fileNames))).toBe(`${HISTORY_POST}/post.md`);
  });

  it("cs 밖의 묶음 주제는 지금 그대로 — 정리 글이 없으면 질문 글", () => {
    expect(representativePath(subjectNode("languages/legacy", ["1-question.md", "3-answer.md"]))).toBe("languages/legacy/1-question.md");
  });
});

describe("withHistoryPostOnly — post.md 가 트리에 없는 변천사 편 · 비슷한 이름의 주제", () => {
  const docPaths = (node: TreeNode) => withHistoryPostOnly(node).docs.map((doc) => doc.path);

  it("post.md 가 없으면 질문 · 정리 · 정답 · 학습 글(4-study.md)을 거른 글만 남는다", () => {
    const node = subjectNode(HISTORY_POST, ["1-question.md", "2-summary.md", "3-answer.md", "4-study.md", "notes.md"]);
    expect(docPaths(node)).toEqual([`${HISTORY_POST}/notes.md`]);
    expect(representativePath(node)).toBe(`${HISTORY_POST}/notes.md`);
  });

  it("post.md 가 없고 학습 글의 이름이 대문자 섞인 꼴(4-Study.md · 종류가 post 로 와도)이어도 거른다", () => {
    const node = subjectNode(HISTORY_POST, ["4-Study.md", "notes.md"]);
    expect(docPaths(node)).toEqual([`${HISTORY_POST}/notes.md`]);
  });

  it("history 로 시작하지만 history/ 가 아닌 주제(history-extra/…)는 변천사 편이 아니다 — 그대로(대표 글은 정리 글)", () => {
    const node = subjectNode("history-extra/rust/01-x", ["1-question.md", "2-summary.md", "3-answer.md"]);
    expect(withHistoryPostOnly(node)).toBe(node);
    expect(representativePath(node)).toBe("history-extra/rust/01-x/2-summary.md");
  });
});

describe("isHistoryStudyDocPath — 변천사 편의 학습용 글", () => {
  it.each(["1-question.md", "3-answer.md", "4-study.md", "3-ANSWER.md", "1-Question.md"])("history/… 의 %s 는 학습용 글", (fileName) => {
    expect(isHistoryStudyDocPath(`${HISTORY_POST}/${fileName}`)).toBe(true);
  });
  it.each(["history/rust/01-소유권/post.md", "cs/os/process/3-answer.md", "history-extra/rust/01-x/3-answer.md", "history/rust/01-소유권/2-summary.md"])(
    "%s 는 아니다", (docPath) => {
      expect(isHistoryStudyDocPath(docPath)).toBe(false);
    },
  );
});

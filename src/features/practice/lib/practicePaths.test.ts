import { describe, expect, it } from "vitest";
import { practiceHrefOf, topicPathOf } from "./practicePaths";

/* 주소(TESTING-practice.md "주소") — 작업 화면은 `/practice/<문제 경로>` · 돌아가는 주제는 `…/practice/<NN-이름>` 의 앞 */

describe("실습의 주소", () => {
  it("작업 화면의 주소는 /practice/<문제 경로>", () => {
    expect(practiceHrefOf("cs/os/process/practice/01-fork")).toBe("/practice/cs/os/process/practice/01-fork");
  });

  it.each([
    ["cs/os/process/practice/01-fork", "cs/os/process"],
    ["playground/practice/03-a-b", "playground"],
  ])("%s 의 주제는 %s", (problemPath, topic) => {
    expect(topicPathOf(problemPath)).toBe(topic);
  });

  it.each([["cs/os/process"], ["practice/01-a"], [""], ["cs/practice"], ["cs/practice/01-a/extra"], ["practice/sub/practice/02-x"]])("문제 경로의 꼴이 아닌 %s 는 null", (path) => {
    expect(topicPathOf(path)).toBeNull();
  });
});

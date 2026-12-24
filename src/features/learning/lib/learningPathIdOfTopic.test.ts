import { describe, expect, it } from "vitest";
import { learningPathIdOfTopic } from "./learningPaths";

/*
 * 주제가 속한 학습 경로의 id = 앞 두 마디. 언어의 문법은 `languages/<언어>`, 훈련은 언어 묶음으로 옮겨져도 `playground/<갈래>` 그대로다
 * (명세 2026-12-23 languages-in-path 2절 2 · 설계 4.3 — 묶음은 화면의 자리일 뿐 경로의 id 를 바꾸지 않는다).
 */

describe("learningPathIdOfTopic — 앞 두 마디가 경로의 id", () => {
  it.each([
    ["languages/java/syntax/39-collections-map", "languages/java"],
    ["languages/web-api/01-dom", "languages/web-api"],
    ["languages/java/언어-특성", "languages/java"],
    ["languages/python/basics", "languages/python"],
    ["playground/css/layout/01-flex", "playground/css"],
    ["playground/javascript/01-closures", "playground/javascript"],
    ["cs/network/03-tcp", "cs/network"],
    ["history/java/java-8", "history/java"],
  ])("%s → %s", (topic, pathId) => {
    expect(learningPathIdOfTopic(topic)).toBe(pathId);
  });

  it.each([
    "languages/java", "languages", "", "languagesx/java/syntax/01-variables", "Languages/java/syntax/01-variables",
    "reference/kotlin/basics", "docs/languages/java/01-variables",
  ])("경로 밖의 '%s' 는 null", (topic) => {
    expect(learningPathIdOfTopic(topic)).toBeNull();
  });
});

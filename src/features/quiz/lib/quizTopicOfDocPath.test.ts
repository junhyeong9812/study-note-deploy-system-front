import { describe, expect, it } from "vitest";
import { quizTopicOfDocPath } from "./csTopic";

/*
 * 분할 창의 질문 탭이 고르는 글 — 실제 글의 경로만으로 퀴즈의 주제 값을 정한다(명세 2026-12-06 pane-quiz-chat-layout 0절 "글이 퀴즈 주제에 속하는가").
 * 규칙: 경로가 `cs/` · `playground/` · `languages/` 로 시작하고 파일 이름이 `1-question.md` 또는 `2-summary.md` 면 그 부모 폴더의 경로, 아니면 null.
 * 트리를 받지 않는다 — 퀴즈가 실제로 있는지는 backend 의 답(`quiz_available`)이 정한다.
 */

describe("quizTopicOfDocPath — 퀴즈가 되는 글은 부모 폴더가 주제 값이다", () => {
  it.each([
    ["cs/distributed/15-saga/2-summary.md", "cs/distributed/15-saga"],
    ["cs/os/process/1-question.md", "cs/os/process"],
    ["cs/architecture/domain-modeling/00-overview/2-summary.md", "cs/architecture/domain-modeling/00-overview"],
    ["playground/java/01-collections/2-summary.md", "playground/java/01-collections"],
    ["playground/java/01-collections/1-question.md", "playground/java/01-collections"],
    ["languages/java/syntax/39-collections-map/2-summary.md", "languages/java/syntax/39-collections-map"],
    ["languages/web-api/01-dom/1-question.md", "languages/web-api/01-dom"],
  ])("%s 의 주제 값은 %s", (docPath, topic) => {
    expect(quizTopicOfDocPath(docPath)).toBe(topic);
  });
});

describe("quizTopicOfDocPath — 퀴즈가 되지 않는 글은 null 이다", () => {
  it.each([
    ["정답 글", "cs/distributed/15-saga/3-answer.md"],
    ["메타 글", "cs/distributed/15-saga/metadata.md"],
    ["cs 의 README", "cs/README.md"],
    ["폴더의 README", "cs/os/README.md"],
    ["cs 아래의 단일 기록 글", "cs/gc-tuning/gc-tuning.md"],
    ["결정 기록 아래의 질문 이름 글", "decisions/2026/1-question.md"],
    ["다른 폴더의 정리 글", "reference/basics/2-summary.md"],
    ["cs 로 시작하지만 cs/ 가 아닌 폴더", "csx/os/process/2-summary.md"],
    ["playground 로 시작하지만 playground/ 가 아닌 폴더", "playgroundx/java/01-collections/2-summary.md"],
    ["languages 로 시작하지만 languages/ 가 아닌 폴더", "languagesx/java/01-basics/2-summary.md"],
    ["languages 아래의 정답 글", "languages/java/syntax/39-collections-map/3-answer.md"],
    ["대문자 폴더", "Cs/os/process/2-summary.md"],
    ["이름이 비슷한 파일", "cs/os/process/notes-2-summary.md"],
  ])("%s(%s)", (_label, docPath) => {
    expect(quizTopicOfDocPath(docPath)).toBeNull();
  });
});

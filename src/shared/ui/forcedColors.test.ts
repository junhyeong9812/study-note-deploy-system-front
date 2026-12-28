import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* 강제 색 모드는 바탕색을 지운다 — 채움이 뜻인 칸과 막대는 시스템 색으로 다시 칠해야 한다. 시험에는 스타일이 실리지 않아 규칙의 글을 본다(보이는 것은 브라우저에서) */
const forcedRules = (path: string) => readFileSync(path, "utf8").split("@media (forced-colors: active)")[1] ?? "";

describe("강제 색 모드", () => {
  it("번호 칸 — 끝냄은 차고, 진행 중은 아래만 차고, 시작 전은 빈다", () => {
    const rules = forcedRules("src/shared/ui/NumberCell.module.css");
    expect(rules).toContain("forced-color-adjust: none");
    expect(rules).toMatch(/\.cell \{[^}]*background: Canvas;/);
    expect(rules).toMatch(/\[data-state="done"\] \{[^}]*background: CanvasText;/);
    expect(rules).toMatch(/\.cell\[data-state="part"\] \{[^}]*linear-gradient\(to top, CanvasText 25%, Canvas 25%\)/);
    expect(rules).toMatch(/\[data-state="answered"\] \{[^}]*linear-gradient\(to top, CanvasText 4px, Canvas 4px\)/);
    expect(rules).toMatch(/\.cell\[data-now\]:not\([^)]*\), \.cell\[data-state="now"\] \{[^}]*background: Highlight;/);
    expect(rules).toMatch(/\.cell\[data-now\]:is\([^)]*\) \{ outline-color: Highlight; \}/);
    expect(rules).toMatch(/\[data-state="bad"\]::after \{ background: CanvasText; \}/);
    expect(rules).toMatch(/\[data-due\]::before \{[^}]*background: Highlight;/);
    expect(rules).toMatch(/\[data-state="now"\] \{[^}]*background: Highlight;/);
  });

  it("막대 — 날마다의 막대와 칸 막대의 채움", () => {
    const rules = forcedRules("src/features/learning/ui/LearningRecord.module.css");
    expect(rules).toMatch(/\.chartBar, \.meter > span, \.meterBar > span[^{]*\{ forced-color-adjust: none; \}/);
    expect(rules).toMatch(/\.chartBar:not\(\.chartBarEmpty\)[^{]*\.meter > \[data-state="done"\] \{ background: CanvasText; \}/);
    expect(rules).toMatch(/\.tab\[aria-selected="false"\] \{ border-bottom-color: Canvas; \}/);
  });

  it("단계 학습 — 굵은 줄은 지금 단계에만 있다", () => {
    expect(forcedRules("src/features/study/ui/StudyTopicView.module.css")).toMatch(/li:not\(\[aria-current\]\) \{ border-bottom-color: Canvas; \}/);
  });

  it("주제 화면 — 목차의 지금 절은 차고, 아래 막대의 굵은 줄은 지금 것에만 있다", () => {
    expect(forcedRules("src/features/quiz/ui/TopicContents.module.css")).toMatch(/\[data-current\] > a::before \{ forced-color-adjust: none;[^}]*background: CanvasText;/);
    expect(forcedRules("src/features/quiz/ui/TopicDock.module.css")).toMatch(/button:not\(\[aria-current\]\) \{ border-top-color: Canvas; \}/);
  });

  it("트리에서 지금 열린 글은 강제 색에서도 바탕이 찬다", () => {
    expect(forcedRules("src/features/wiki/ui/DrillSidebar.module.css")).toMatch(/a\[aria-current\] \{ forced-color-adjust: none; background: Highlight; color: HighlightText; \}/);
  });

  it("홈의 오늘 막대와 머리띠의 복습 칸", () => {
    expect(forcedRules("src/features/home/ui/HomeToday.module.css")).toMatch(/background: Highlight;/);
    expect(forcedRules("src/shared/ui/Header.module.css")).toMatch(/data-due\]::before \{ forced-color-adjust: none; background: Highlight;/);
  });
});

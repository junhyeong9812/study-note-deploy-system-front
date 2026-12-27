import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다
const stylesOf = (path: string) => readFileSync(`src/features/${path}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const ruleOf = (styles: string, selector: string) => {
  const start = styles.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return styles.slice(start, styles.indexOf("}", start));
};

describe("학습 화면의 배치 규칙", () => {
  const topic = stylesOf("quiz/ui/CsTopicView.module.css");
  const study = stylesOf("study/ui/StudyTopicView.module.css");

  it("오른쪽 열은 넓고 높은 화면에서만 붙고, 붙은 동안 편 질문 칸은 최소 높이를 지키고 접힌 질문 칸은 줄지 않는다", () => {
    const [flowing, pinned] = topic.split("@media (min-width: 1200px) and (min-height: 641px)");
    expect(ruleOf(flowing, "\n.side")).not.toMatch(/sticky|height/);
    const pinnedRules = pinned.split("@media")[0];
    expect(ruleOf(pinnedRules, '[data-summary="open"] > .side:not([hidden])')).toMatch(/position: sticky;.*height: var\(--side-height\);/);
    expect(ruleOf(pinnedRules, '[data-chat="open"] .chat')).toContain("min-height: var(--chat-min);");
    expect(ruleOf(pinnedRules, '[data-summary="open"] .chat')).toContain("flex: none;");
    // 변수를 쓰는 것만으로는 모자라다 — 값이 작아지면 입력 줄이 다시 잘린다
    const chatMinimum = ruleOf(topic, "\n.topic").match(/--chat-min:\s*([\d.]+)rem;/);
    expect(chatMinimum, "--chat-min 은 rem 값").not.toBeNull();
    expect(Number(chatMinimum?.[1])).toBeGreaterThanOrEqual(16);
  });
  it("질문 칸을 펴면 퀴즈의 풀이와 실습을 감추고, 좁은 화면에서는 질문 칸이 시트라 감추지 않는다", () => {
    expect(ruleOf(topic, '\n.topic[data-chat="open"] .quiz [data-quiz-solving], .topic[data-chat="open"] .side > [aria-label="실습"]')).toContain("display: none;");
    const narrow = topic.split("@media (max-width: 1199px) {")[1];
    expect(ruleOf(narrow, '.topic[data-chat="open"] .quiz [data-quiz-solving]')).toContain("display: flex;");
    expect(ruleOf(narrow, '.topic[data-chat="open"] .side > [aria-label="실습"]')).toContain("display: block;");
  });
  it("좁은 화면은 한 번에 하나 — 막대가 있을 때만 감춘다", () => {
    const narrow = topic.split("@media (max-width: 1199px) {")[1].split("@media")[0];
    const hiding = [...narrow.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((match) => match[2].includes("display: none")).map((match) => match[1].trim());
    expect(hiding).toHaveLength(4);
    for (const selectors of hiding) for (const selector of selectors.split(/,\s*(?=\.topic)/)) expect(selector).toMatch(/^\.topic\[data-docked\]/);
  });
  it("긴 코드를 칸 안에서 꺾는다 — 주제 화면과 단계 학습 · 복습의 맨 바깥 칸에서 물려받는다", () => {
    expect(ruleOf(topic, "\n.topic")).toContain("overflow-wrap: break-word");
    expect(ruleOf(study, "\n.page")).toContain("overflow-wrap: break-word");
  });
  it("빈 알림 줄은 자리를 차지하지 않되 감추지 않는다 — 감추면 처음 들어온 글을 읽어 주지 않을 수 있다", () => {
    const emptyStatus = ruleOf(study, ".status:empty");
    expect(emptyStatus).toContain("min-height: 0");
    expect(emptyStatus).not.toMatch(/display|visibility/);
  });
});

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
  it("고른 것 하나만 — 퀴즈를 고르면 실습을, 실습을 고르면 퀴즈를 감춘다", () => {
    const narrow = topic.split("@media (max-width: 1199px) {")[1].split("@media")[0];
    expect(narrow).toMatch(/\.topic\[data-docked\]:not\(\[data-view="practice"\]\) \.side > \[aria-label="실습"\],\s*\.topic\[data-docked\]\[data-view="practice"\] \.quiz \{ display: none; \}/);
  });
  it("막대의 높이는 막대가 있을 때만 — B 창의 채점 줄이 그만큼 떠 있지 않게", () => {
    const givers = [...topic.matchAll(/([^{}]+)\{[^{}]*--dock-height:\s*\d+px/g)].map((match) => match[1].trim());
    expect(givers).toEqual([".topic[data-docked]:not([data-pane])"]);
  });
  it("트리와 목차는 겹치지 않는 두 칸이고 저마다 스크롤한다 — 낮은 창에서도 트리에 16rem 을 먼저 준다", () => {
    const wide = stylesOf("layout/ui/LayoutShell.module.css").split("@media (min-width: 1200px) {")[1].split("@media")[0];
    expect(ruleOf(wide, ".tree:has(> .treeFoot):not([hidden])")).toMatch(/position: sticky;[^}]*[^-]height: calc\(100vh - var\(--header-h\)\);[^}]*flex-direction: column;/);
    expect(ruleOf(wide, ".tree:has(> .treeFoot) > nav")).toMatch(/position: static; flex: 1 1 0; min-height: 0;/);
    const foot = ruleOf(wide, ".treeFoot");
    expect(foot).not.toContain("sticky");
    expect(foot).toMatch(/max-height: max\(6rem, min\(55%, 100% - 16rem\)\); overflow-y: auto;/);
  });
  it("노트북의 낮은 화면에서는 답 칸과 '답 내기'가 보이게 퀴즈와 실습을 함께 줄인다 — 두 파일의 경계가 같다", () => {
    const low = "@media (min-width: 1200px) and (min-height: 641px) and (max-height: 800px) {";
    expect(ruleOf(topic.split(low)[1], '[aria-label="실습"]')).toContain("min-height: 4.5rem;");
    expect(ruleOf(stylesOf("quiz/ui/QuizPanel.module.css").split(low)[1], ".answerBox")).toContain("height: 62px; min-height: 0;");
    expect(topic.indexOf(low)).toBeGreaterThan(topic.indexOf("min-height: 8rem;"));   // 뒤에 있어야 이긴다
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

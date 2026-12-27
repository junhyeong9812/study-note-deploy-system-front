import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다. 챗 패널은 이 칸을 가득 채우기만 하므로 높이가 여기서 정해지지 않으면 입력 줄이 화면 밖으로 밀린다
const styles = readFileSync("src/features/layout/ui/LayoutShell.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const [wide, compact, phone] = styles.split(/@media \(max-width: (?:1199|719)px\)/);

/** 선택자가 정확히 `.chat` 인 규칙의 선언들 */
const chatRuleOf = (part: string) => {
  const declarations = part.match(/(?:^|[{}])\s*\.chat\s*\{([^}]*)\}/)?.[1];
  expect(declarations, ".chat 의 규칙").toBeDefined();
  return declarations!.split(";").map((declaration) => declaration.trim().replace(/\s+/g, " "));
};

describe("글 옆의 챗 칸(LayoutShell 의 .chat)", () => {
  it("넓은 화면 — 머리띠 아래에 붙고 남은 화면 높이만큼이다", () => {
    expect(chatRuleOf(wide)).toEqual(expect.arrayContaining([
      "position: sticky", "top: var(--header-h)", "align-self: start", "height: calc(100vh - var(--header-h))",
    ]));
  });

  it("좁은 화면의 드로어 — 머리띠 아래에서 화면 바닥까지다", () => {
    expect(compact).toMatch(/\.tree, \.chat \{\s*position: fixed; top: var\(--header-h\); bottom: 0;/);
    expect(chatRuleOf(compact)).toContain("height: auto");
  });

  it("폰의 시트 — 높이를 정하고, 낮은 화면에서도 머리띠를 넘지 않는다", () => {
    const sheet = chatRuleOf(phone);
    expect(sheet).toEqual(expect.arrayContaining(["top: auto", "height: 70dvh", "max-height: calc(100% - var(--header-h))"]));
  });
});

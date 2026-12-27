import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다
const styles = readFileSync("src/features/git-record/ui/GitRecordView.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const view = readFileSync("src/features/git-record/ui/GitRecordView.tsx", "utf8");

describe("깃 저장의 쪽의 배치", () => {
  it("폭과 바깥 여백은 가운데 정렬한 글의 쪽의 것을 쓰고 따로 정하지 않는다", () => {
    expect(view).toContain("<main className={narrowPage.page}>");
    expect(styles).not.toMatch(/\.page\s*\{/);
  });

  it("초점을 받는 칸과 확인 묶음은 붙는 머리띠 아래에 선다", () => {
    expect(styles).toMatch(/\.panel, \.confirmation \{ scroll-margin-top: calc\(var\(--header-h\) \+/);
  });

  it("공개를 확인하는 칸은 글자까지 누르는 자리이고 24px 보다 낮아지지 않는다", () => {
    expect(view).toContain("<label className={styles.publicConfirmation}>");
    expect(styles).toMatch(/\.publicConfirmation \{[^}]*(?<![\w-])min-height: 24px;/);
  });

  it("긴 저장소 이름은 어디서든 줄을 바꾼다", () => {
    expect(styles).toMatch(/\.repositoryName \{ overflow-wrap: anywhere; \}/);
  });

  it("공개 저장소의 경고는 네 변의 테두리로 다른 알림과 갈리고, 확인하는 칸에도 테두리가 있다", () => {
    expect(view).toContain("<p id={warningId} className={styles.publicWarning}>");
    expect(styles).toMatch(/\.publicWarning \{[^}]*(?<![\w-])border: 2px solid var\(--fail\);/);
    expect(styles).toMatch(/\.publicConfirmation \{[^}]*(?<![\w-])border: 1\.5px solid var\(--edge\);/);
  });
});

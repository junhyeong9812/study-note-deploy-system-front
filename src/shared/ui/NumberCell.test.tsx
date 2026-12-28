// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import NumberCell from "./NumberCell";

afterEach(cleanup);

describe("번호 칸 — 색을 못 보아도 번호와 상태가 읽힌다", () => {
  it.each([
    ["left", "7번 시작 전"], ["now", "7번 지금"], ["part", "7번 진행 중"], ["done", "7번 끝냄"], ["noQuiz", "7번 퀴즈 없음"],
    ["answered", "7번 답함"], ["awaiting", "7번 채점 안 함"], ["bad", "7번 틀림"],
  ] as const)("%s 의 접근 이름은 '%s' 이고 번호가 보인다", (state, name) => {
    render(<NumberCell state={state} number={7} />);
    const cell = screen.getByRole("img", { name });
    expect(cell).toHaveTextContent(/^7$/);
    expect(cell).toHaveAttribute("data-state", state);
  });

  // 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다. 상태를 더하면 그 상태의 모양을 한 줄 더한다
  it.each([
    ["part", /linear-gradient\(to top, var\(--soft\) 50%, var\(--bg\) 50%\)/, "아래 절반만 찬다"],
    ["done", /background: var\(--done\)/, "꽉 찬다"],
    ["noQuiz", /border-style: dotted/, "점 테두리"],
    ["answered", /linear-gradient\(to top, var\(--done\) 4px, var\(--bg\) 4px\)/, "아래의 굵은 줄"],
    ["awaiting", /border-style: dashed/, "끊긴 테두리"],
    ["bad", /border: 2px solid var\(--fail\)/, "굵은 테두리"],
  ])("%s 의 모양은 색을 빼도 갈린다", (state, shape, word) => {
    const rule = readFileSync("src/shared/ui/NumberCell.module.css", "utf8").split("\n").find((line) => line.startsWith(`.cell[data-state="${state}"]`));
    expect(rule, word).toMatch(shape);
  });

  it("갈래의 낱말을 주면 그것으로 읽는다(읽을 글의 '읽음')", () => {
    render(<NumberCell state="done" number={1} word="읽음" />);
    expect(screen.getByRole("img", { name: "1번 읽음" })).toBeVisible();
  });

  it("오늘 복습은 상태에 겹쳐 읽힌다", () => {
    render(<><NumberCell state="answered" number={2} due /><NumberCell state="answered" number={3} /></>);
    expect(screen.getByRole("img", { name: "2번 답함, 오늘 복습" })).toHaveAttribute("data-due");
    expect(screen.getByRole("img", { name: "3번 답함" })).not.toHaveAttribute("data-due");
  });

  it("지금은 상태에 겹쳐 읽힌다", () => {
    render(<NumberCell state="answered" number={2} now due />);
    expect(screen.getByRole("img", { name: "2번 답함, 지금, 오늘 복습" })).toHaveAttribute("data-now");
  });

  it("틀림은 색 말고도 오른쪽 위가 접힌 모양으로 갈린다", () => {
    expect(readFileSync("src/shared/ui/NumberCell.module.css", "utf8")).toMatch(/\[data-state="bad"\]::after \{[^}]*top: 0; right: 0;[^}]*clip-path: polygon/);
  });

  it("곁의 글이 상태를 말하는 목록의 칸은 읽지 않는다 — 번호는 스타일이 그려 글에 섞이지 않는다", () => {
    const { container } = render(<p><NumberCell state="done" number={7} silent />끝냄</p>);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector("[aria-hidden=true]")).toHaveAttribute("data-number", "7");
    expect(container.textContent).toBe("끝냄");
    expect(readFileSync("src/shared/ui/NumberCell.module.css", "utf8")).toMatch(/\.cell\[data-number\]::before \{ content: attr\(data-number\); \}/);
  });

  it("번호가 없으면 곁의 낱말을 되풀이하지 않게 읽지 않는다", () => {
    const { container } = render(<p><NumberCell state="done" />끝냄</p>);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector("[data-state]")).toHaveAttribute("aria-hidden", "true");
  });
});

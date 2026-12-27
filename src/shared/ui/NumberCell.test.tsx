// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import NumberCell from "./NumberCell";

afterEach(cleanup);

describe("번호 칸 — 색을 못 보아도 번호와 상태가 읽힌다", () => {
  it.each([
    ["left", "7번 시작 전"], ["now", "7번 지금"], ["part", "7번 진행 중"], ["done", "7번 끝냄"], ["noQuiz", "7번 퀴즈 없음"],
  ] as const)("%s 의 접근 이름은 '%s' 이고 번호가 보인다", (state, name) => {
    render(<NumberCell state={state} number={7} />);
    const cell = screen.getByRole("img", { name });
    expect(cell).toHaveTextContent(/^7$/);
    expect(cell).toHaveAttribute("data-state", state);
  });

  it("갈래의 낱말을 주면 그것으로 읽는다(읽을 글의 '읽음')", () => {
    render(<NumberCell state="done" number={1} word="읽음" />);
    expect(screen.getByRole("img", { name: "1번 읽음" })).toBeVisible();
  });

  it("번호가 없으면 곁의 낱말을 되풀이하지 않게 읽지 않는다", () => {
    const { container } = render(<p><NumberCell state="done" />끝냄</p>);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector("[data-state]")).toHaveAttribute("aria-hidden", "true");
  });
});

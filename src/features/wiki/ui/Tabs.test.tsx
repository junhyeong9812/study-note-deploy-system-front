// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Tabs from "./Tabs";

afterEach(() => cleanup());

function renderThreeTabs() {
  render(
    <Tabs
      labels={["질문", "요약", "정답"]}
      panels={[<p key="question">질문 패널의 글</p>, <p key="summary">요약 패널의 글</p>, <p key="answer">정답 패널의 글</p>]}
    />,
  );
}

describe("Tabs — 지금 동작", () => {
  it("처음에는 첫 탭의 패널만 보인다", () => {
    renderThreeTabs();
    expect(screen.getByText("질문 패널의 글")).toBeVisible();
    expect(screen.getByText("요약 패널의 글")).not.toBeVisible();
    expect(screen.getByText("정답 패널의 글")).not.toBeVisible();
  });

  it("탭을 누르면 그 탭의 패널이 보이고 앞의 패널은 가려진다", async () => {
    const user = userEvent.setup();
    renderThreeTabs();
    await user.click(screen.getByRole("button", { name: "정답" }));
    expect(screen.getByText("정답 패널의 글")).toBeVisible();
    expect(screen.getByText("질문 패널의 글")).not.toBeVisible();
    expect(screen.getByText("요약 패널의 글")).not.toBeVisible();
  });

  it("키보드만으로 탭을 옮겨 Enter 나 Space 로 고른다", async () => {
    const user = userEvent.setup();
    renderThreeTabs();
    await user.tab();
    expect(screen.getByRole("button", { name: "질문" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "요약" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("요약 패널의 글")).toBeVisible();
    expect(screen.getByText("질문 패널의 글")).not.toBeVisible();

    await user.tab();
    expect(screen.getByRole("button", { name: "정답" })).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByText("정답 패널의 글")).toBeVisible();
    expect(screen.getByText("요약 패널의 글")).not.toBeVisible();
  });
});

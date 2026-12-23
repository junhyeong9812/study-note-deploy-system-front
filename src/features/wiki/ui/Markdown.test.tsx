// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ClientMarkdown from "./ClientMarkdown";
import Markdown from "./Markdown";

/* 서버(`Markdown`)와 브라우저(`ClientMarkdown`)의 마크다운이 같은 글을 같은 꼴로 그린다 */

afterEach(cleanup);

const DOC_PATH = "cs/os/kernel-mode/1-question.md";
const RENDERERS: [string, (markdown: string) => HTMLElement][] = [
  ["Markdown", (markdown) => render(<Markdown markdown={markdown} docPath={DOC_PATH} />).container],
  ["ClientMarkdown", (markdown) => render(<ClientMarkdown markdown={markdown} docPath={DOC_PATH} onOpenDoc={vi.fn()} />).container],
];

describe.each(RENDERERS)("%s — 글의 꼴", (_name, renderMarkdown) => {
  it("물결표 하나는 범위의 글자라 취소선이 되지 않는다", () => {
    const container = renderMarkdown("상태 코드 210~216 과 지연 0~400 의 뜻은?");
    expect(container.textContent).toContain("상태 코드 210~216 과 지연 0~400 의 뜻은?");
    expect(container.querySelectorAll("del")).toHaveLength(0);
  });

  it("물결표 둘은 취소선이다", () => {
    expect(renderMarkdown("~~옛 이름~~ 새 이름").querySelector("del")?.textContent).toBe("옛 이름");
  });

  it.each([
    ["javascript: 링크", "[누르기](javascript:alert(1))"],
    ["data: 링크", "[누르기](data:text/html,hello)"],
    ["위키 밖으로 나가는 상대 링크", "[누르기](%2e%2e/%2e%2e/%2e%2e/%2e%2e/api/owner)"],
  ])("%s 는 링크가 아니라 글자로 그린다", (_case, markdown) => {
    const container = renderMarkdown(`앞 ${markdown} 뒤`);
    expect(container.textContent).toContain("앞 누르기 뒤");
    expect(container.querySelectorAll("a")).toHaveLength(0);
  });
});

describe("Markdown — 링크를 여는 곳", () => {
  const MARKDOWN = "[정리 글](2-summary.md)";

  it("고르지 않으면 지금 탭에서 연다", () => {
    const link = render(<Markdown markdown={MARKDOWN} docPath={DOC_PATH} />).container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/wiki/cs/os/kernel-mode/2-summary");
    expect(link.hasAttribute("target")).toBe(false);
    expect(link.hasAttribute("rel")).toBe(false);
  });

  it("linksInNewTab 이면 새 탭에서 연다", () => {
    const link = render(<Markdown markdown={MARKDOWN} docPath={DOC_PATH} linksInNewTab />).container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/wiki/cs/os/kernel-mode/2-summary");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  const LINKS = "[정리 글](2-summary.md) [바깥 글](https://example.com/page) [아래 절](#state) [편지](mailto:someone@example.com)";
  const linkOf = (name: string) => screen.getByRole("link", { name });

  it.each(["정리 글", "바깥 글"])("linksInNewTab 이면 다른 쪽으로 가는 링크(%s)는 새 탭이고, 화면 낭독기가 새 탭이라고 읽는다", (name) => {
    render(<Markdown markdown={LINKS} docPath={DOC_PATH} linksInNewTab />);
    expect(linkOf(name)).toHaveAttribute("target", "_blank");
    expect(linkOf(name)).toHaveAccessibleDescription("새 탭에서 열림");
  });

  it.each(["아래 절", "편지"])("linksInNewTab 이어도 앵커 · mailto:(%s)는 새 탭이 아니고 새 탭 안내도 없다", (name) => {
    render(<Markdown markdown={LINKS} docPath={DOC_PATH} linksInNewTab />);
    expect(linkOf(name)).not.toHaveAttribute("target");
    expect(linkOf(name)).not.toHaveAccessibleDescription();
  });

  it("고르지 않으면 새 탭 안내가 없다", () => {
    const { container } = render(<Markdown markdown={LINKS} docPath={DOC_PATH} />);
    expect(linkOf("정리 글")).not.toHaveAccessibleDescription();
    expect(container.textContent).not.toContain("새 탭");
  });

  it("새 탭 안내는 화면에 보이지 않는다", () => {
    render(<Markdown markdown={LINKS} docPath={DOC_PATH} linksInNewTab />);
    expect(screen.getByText("새 탭에서 열림")).not.toBeVisible();
  });
});

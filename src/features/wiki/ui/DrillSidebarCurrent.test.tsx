// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { TreeNode } from "@/shared/api/backend";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import DrillSidebar from "./DrillSidebar";

/* 옆 트리의 지금 글 — 줄 하나만 aria-current="page" 이고, 트리 칸이 그 줄이 보이게 스크롤한다(쪽은 그대로) */

const subject = (name: string): TreeNode => ({ name, path: `cs/os/${name}`, prev: "cs/os", docs: [], children: [], is_subject: true });
const folder: TreeNode = {
  name: "os", path: "cs/os", prev: "cs", is_subject: false, children: [subject("01-kernel"), subject("01-kernel-more")],
  docs: [{ path: "cs/os/index.md", doc_kind: "post", form: "doc" }],
};
const layout: LayoutApi = { treeOpen: true, chatOpen: false, chatAvailable: false, drawerOpen: false, toggleTree: () => {}, toggleChat: () => {}, reportPane: () => {} };
const currentRows = () => screen.getAllByRole("link").filter((link) => link.hasAttribute("aria-current")).map((link) => [link.textContent, link.getAttribute("aria-current")]);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("옆 트리의 지금 글", () => {
  it.each([["cs/os/01-kernel", "01-kernel"], ["cs/os/index", "index"]])("%s 를 열면 그 줄만 표시한다", (currentPath, name) => {
    render(<DrillSidebar folder={folder} folderPath="cs/os" currentPath={currentPath} />);
    expect(currentRows()).toEqual([[name, "page"]]);
  });

  it("목록에 없는 쪽(폴더 자신)이면 표시가 없다", () => {
    render(<DrillSidebar folder={folder} folderPath="cs/os" currentPath="cs/os" />);
    expect(currentRows()).toEqual([]);
  });

  it("줄이 칸 밖이면 칸만 스크롤한다 — 처음과, 아래에 목차가 서서 칸이 낮아진 뒤", () => {
    let boxHeight = 400;
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => boxHeight);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (!this.matches("a")) return { top: 100, bottom: 100 + boxHeight, height: boxHeight } as DOMRect;
      const top = 100 + 900 - (this.closest("nav")?.scrollTop ?? 0);
      return { top, bottom: top + 30, height: 30 } as DOMRect;
    });
    const tree = (treeFootShown: boolean) => (
      <LayoutContext.Provider value={{ ...layout, treeFootShown }}>
        <style>{"nav { overflow-y: auto; }"}</style>
        <DrillSidebar folder={folder} folderPath="cs/os" currentPath="cs/os/01-kernel" />
      </LayoutContext.Provider>
    );
    const { rerender } = render(tree(false));
    const box = screen.getByRole("navigation");
    expect(box.scrollTop).toBe(900 - (400 - 30) / 2);
    boxHeight = 200;
    rerender(tree(true));
    expect(box.scrollTop).toBe(900 - (200 - 30) / 2);
    expect(document.documentElement.scrollTop).toBe(0);
  });
});

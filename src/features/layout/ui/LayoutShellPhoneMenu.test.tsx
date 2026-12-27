// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { REFERENCE_HUB_URL } from "@/shared/lib/referenceHub";
import LayoutShell from "./LayoutShell";

/* 폰의 머리띠에서 빠진 "스터디 레퍼런스"는 메뉴(트리 드로어)의 끝에 있다. 폰 폭에서만 보이는 것은 css 라 브라우저에서 본다 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function menuAt(compact: boolean): HTMLElement {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: compact, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const { container } = render(<LayoutShell header={<header>머리</header>} sidebar={<nav>트리</nav>}>글</LayoutShell>);
  return container.querySelector<HTMLElement>("#layout-tree")!;
}

describe("좁은 화면의 메뉴", () => {
  it("트리 뒤에 스터디 레퍼런스의 링크가 있다", () => {
    const menu = menuAt(true);
    const link = within(menu).getByText("스터디 레퍼런스");
    expect(link).toHaveAttribute("href", REFERENCE_HUB_URL);
    expect(menu.lastElementChild).toBe(link);
  });

  it("넓은 화면에는 없다 — 머리띠에 있다", () => {
    expect(within(menuAt(false)).queryByText("스터디 레퍼런스")).toBeNull();
  });
});

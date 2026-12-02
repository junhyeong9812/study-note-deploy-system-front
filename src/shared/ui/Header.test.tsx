import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import Header, { REFERENCE_HUB_URL } from "@/shared/ui/Header";

/** 요소 나무를 훑어 조건에 맞는 요소를 모은다(그리지 않고 Header() 가 돌려준 나무만 본다) */
function findElements(node: ReactNode, matches: (element: ReactElement) => boolean): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, matches));
  if (!isValidElement(node)) return [];
  const children = (node.props as { children?: ReactNode }).children;
  return [...(matches(node) ? [node] : []), ...findElements(children, matches)];
}

describe("머리 — 스터디 레퍼런스 링크", () => {
  it("레퍼런스 허브로 가는 링크가 하나 있고 새 탭으로 열린다", () => {
    const links = findElements(Header(), (element) => (element.props as { href?: unknown }).href === REFERENCE_HUB_URL);
    expect(links).toHaveLength(1);
    const properties = links[0].props as { children?: ReactNode; target?: string; rel?: string };
    expect(properties.children).toBe("스터디 레퍼런스");
    expect(properties.target).toBe("_blank");
    expect(properties.rel).toContain("noopener");
  });

  it("허브의 주소는 GitHub Pages 의 그 저장소다", () => {
    expect(REFERENCE_HUB_URL).toBe("https://junhyeong9812.github.io/design-reference-hub/");
  });
});

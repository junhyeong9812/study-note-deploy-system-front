import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import Header from "@/shared/ui/Header";

/* ⑩ S4 조각 1(T2) — 머리띠의 /learn 링크. 기존 "최근 바뀐 글" · "스터디 레퍼런스" 링크가 있는 곳에.
   12-09(header-progress-review) — 글자 "학습 경로" → "로드맵". 12-27(header-three-layer) — "로드맵 보기"(둘째 줄). */

/** 요소 나무를 훑어 조건에 맞는 요소를 모은다(그리지 않고 Header() 가 돌려준 나무만 본다) */
function findElements(node: ReactNode, matches: (element: ReactElement) => boolean): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, matches));
  if (!isValidElement(node)) return [];
  const children = (node.props as { children?: ReactNode }).children;
  return [...(matches(node) ? [node] : []), ...findElements(children, matches)];
}

describe("머리 — 로드맵 링크", () => {
  it("/learn 으로 가는 '로드맵 보기' 링크가 하나 있고 '최근 바뀐 글' 링크도 그대로 있다", () => {
    const header = Header();
    const links = findElements(header, (element) => (element.props as { href?: unknown }).href === "/learn");
    expect(links).toHaveLength(1);
    expect((links[0].props as { children?: ReactNode }).children).toBe("로드맵 보기");
    expect(findElements(header, (element) => (element.props as { href?: unknown }).href === "/recent")).toHaveLength(1);
  });
});

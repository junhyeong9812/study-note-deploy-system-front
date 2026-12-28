"use client";
import { useEffect, useRef } from "react";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import { revealInScroller } from "@/shared/lib/revealInScroller";

/** 트리에서 지금 글의 줄(aria-current)이 칸 안에 보이게 — 쪽을 열 때 · 트리를 열 때 · 아래에 목차가 서서 칸이 낮아질 때. 그리는 것은 없다 */
export default function RevealCurrentRow({ currentPath }: { currentPath: string }) {
  const placeRef = useRef<HTMLSpanElement>(null);
  const layout = useLayout();
  const [treeOpen, treeFootShown] = [layout?.treeOpen, layout?.treeFootShown];
  useEffect(() => {
    const row = placeRef.current?.parentElement?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row) revealInScroller(row);
  }, [currentPath, treeOpen, treeFootShown]);
  return <span ref={placeRef} hidden />;
}

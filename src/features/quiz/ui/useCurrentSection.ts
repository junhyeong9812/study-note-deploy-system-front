"use client";
import { useLayoutEffect, useState } from "react";
import type { SummarySection } from "@/features/quiz/lib/summarySections";

/** 제목이 머리띠 아래 이만큼 안으로 들어오면 그 절을 읽는 중으로 본다 — 목차로 건너뛴 자리(머리띠 + 16px)를 품는다 */
const READING_LINE_OFFSET_PX = 40;

/** 지금 읽는 절 — 머리띠 바로 아래의 절(쪽의 끝이면 마지막 절). 첫 그리기는 null(서버의 HTML 과 같게)이고 화면에 놓인 뒤에 잰다 —
 *  그 뒤로는 스크롤과 폭이 바뀔 때마다. 글이 가려진 동안에는 바꾸지 않는다.
 *  스크롤마다 바뀔 수 있으니 목차 · 아래 막대처럼 작은 칸에서만 부른다(정리 글을 다시 그리면 링크의 초점이 풀린다) */
export function useCurrentSection(sections: SummarySection[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const shown = sections.map(({ id }) => ({ id, element: document.getElementById(`s-${id}`) }))
        .filter(({ element }) => element !== null && element.getClientRects().length > 0);
      if (shown.length === 0) return;
      const root = document.documentElement;
      const readingLine = (parseFloat(getComputedStyle(root).getPropertyValue("--header-h")) || 0) + READING_LINE_OFFSET_PX;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= root.scrollHeight - 2;
      const passed = shown.filter(({ element }) => element!.getBoundingClientRect().top <= readingLine);
      setCurrent((atEnd ? shown : passed).at(-1)?.id ?? null);
    };
    const schedule = () => { if (frame === 0) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [sections]);
  return current;
}

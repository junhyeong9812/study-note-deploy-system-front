"use client";
import { useEffect, useState } from "react";

/** 좁은 화면(<1200)인가 — 서버와 첫 그림은 아니다(마운트 뒤 맞춘다). 배치는 css 의 폭 경계가 정하고, 이것은 시트의 초점처럼 스크립트가 알아야 할 때만 */
export function useCompact(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 1199px)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return compact;
}

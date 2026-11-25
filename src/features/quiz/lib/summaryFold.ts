/** cs 주제 화면의 정리 글 접기 — 트리 · 채팅의 열림(`layoutState.ts`)과 같은 관례로 localStorage 에 "1"(펼침) / "0"(접힘)을 둔다. */
export const SUMMARY_KEY = "layout.summary";

import { parseStoredOpen } from "@/features/layout/lib/layoutState";

export type SummaryStorage = Pick<Storage, "getItem" | "setItem">;

/** 저장된 펼침 여부 — 없음 · 손상 · 저장소를 못 씀은 펼침(기본) */
export function readSummaryOpen(storage: SummaryStorage | null | undefined): boolean {
  try { return parseStoredOpen(storage?.getItem(SUMMARY_KEY), true); } catch { return true; }
}

/** 펼침 여부를 저장 — 저장소를 못 쓰면 조용히 넘어간다(이번 세션만 기억) */
export function saveSummaryOpen(storage: SummaryStorage | null | undefined, open: boolean): void {
  try { storage?.setItem(SUMMARY_KEY, open ? "1" : "0"); } catch { /* 저장 차단 — 이번 세션만 */ }
}

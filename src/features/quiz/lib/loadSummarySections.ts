import { backendGet } from "@/shared/api/backend";
import { summarySectionsOf, type SummarySection } from "./summarySections";

/* 서버에서만 — 꼴의 검사(`summarySections.ts`)는 화면(클라이언트)도 쓰므로 backend 호출을 그 파일에 두지 않는다 */

/** 정리 글의 절 — 받지 못하면(옛 backend 의 404 · 거절 · 닿지 못함 · 꼴이 틀림) null. 쪽은 그래도 선다 */
export async function loadSummarySections(summaryPath: string, requestId: string): Promise<SummarySection[] | null> {
  try {
    return summarySectionsOf(await backendGet<unknown>(`/api/doc/sections?path=${encodeURIComponent(summaryPath)}`, requestId));
  } catch {
    return null;
  }
}

import { INTRO_SECTION_ID, type SummarySection } from "@/features/quiz/lib/summarySections";

export interface ContentsEntry { section: SummarySection; children: SummarySection[] }

/** 목차의 항목 — intro 는 빼고, `###` 는 바로 앞 `##` 아래에(앞에 `##` 가 없으면 맨 위에) */
export function contentsEntries(sections: SummarySection[]): ContentsEntry[] {
  const entries: ContentsEntry[] = [];
  for (const section of sections) {
    if (section.id === INTRO_SECTION_ID) continue;
    const parent = entries[entries.length - 1];
    if (section.level === 3 && parent !== undefined && parent.section.level !== 3) parent.children.push(section);
    else entries.push({ section, children: [] });
  }
  return entries;
}

/** 그 절이 든 항목의 자리 — 절을 아직 모르거나 첫 절의 앞이면 첫 항목 */
export function entryIndexOf(entries: ContentsEntry[], sectionId: string | null): number {
  const index = entries.findIndex((entry) => entry.section.id === sectionId || entry.children.some((child) => child.id === sectionId));
  return Math.max(index, 0);
}

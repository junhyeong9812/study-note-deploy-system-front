/** 정리 글의 절 하나(backend `GET /api/doc/sections` 의 `sections` 항목) — `markdown` 은 머리 줄을 포함한 그 절의 원문. 첫 `##` 앞(글 제목과 머리말)은 `id` 가 `intro` */
export interface SummarySection { id: string; title: string; level: 1 | 2 | 3; markdown: string }

/** 첫 `##` 앞의 절 — 목차 · "이 절에 질문" 이 없다 */
export const INTRO_SECTION_ID = "intro";

function isSummarySection(item: unknown): item is SummarySection {
  const section = item as Partial<Record<keyof SummarySection, unknown>> | null;
  return typeof section === "object" && section !== null &&
    typeof section.id === "string" && typeof section.title === "string" && typeof section.markdown === "string" &&
    (section.level === 1 || section.level === 2 || section.level === 3);
}

/** 답의 `data` → 절의 목록. 비었거나 항목 하나라도 꼴이 어긋나면 null(받지 못한 것 — 글을 한 덩어리로 그린다) */
export function summarySectionsOf(data: unknown): SummarySection[] | null {
  const sections = (data as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(sections) || sections.length === 0 || !sections.every(isSummarySection)) return null;
  return sections.map(({ id, title, level, markdown }) => ({ id, title, level, markdown }));
}

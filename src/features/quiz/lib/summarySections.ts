/** 정리 글의 절 하나(backend `GET /api/doc/sections` 의 `sections` 항목) — `markdown` 은 머리 줄을 포함한 그 절의 원문. 첫 `##` 앞(글 제목과 머리말)은 `id` 가 `intro` */
export interface SummarySection { id: string; title: string; level: 1 | 2 | 3; markdown: string }

/** 첫 `##` 앞의 절 — 목차 · "이 절에 질문" 이 없다 */
export const INTRO_SECTION_ID = "intro";

/** 항목 하나의 꼴 — `id` 는 빈 글자가 아니고, intro 가 아닌 절은 제목이 빈 글자가 아니며, `intro` 는 level 1 의 절에만 */
function isSummarySection(item: unknown): item is SummarySection {
  const section = item as Partial<Record<keyof SummarySection, unknown>> | null;
  if (typeof section !== "object" || section === null) return false;
  const { id, title, markdown, level } = section;
  if (typeof id !== "string" || typeof title !== "string" || typeof markdown !== "string") return false;
  if (level !== 1 && level !== 2 && level !== 3) return false;
  if (id === "" || (id === INTRO_SECTION_ID && level !== 1)) return false;
  return id === INTRO_SECTION_ID || title !== "";
}

/** 답의 `data` → 절의 목록. 비었거나 · 항목 하나라도 꼴이 어긋나거나 · 같은 `id` 가 둘이면 null(받지 못한 것 — 글을 한 덩어리로 그린다) */
export function summarySectionsOf(data: unknown): SummarySection[] | null {
  const sections = (data as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(sections) || sections.length === 0 || !sections.every(isSummarySection)) return null;
  if (new Set(sections.map((section) => section.id)).size !== sections.length) return null;
  return sections.map(({ id, title, level, markdown }) => ({ id, title, level, markdown }));
}

"use client";
import { useId, useState } from "react";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import { INTRO_SECTION_ID, type SummarySection } from "@/features/quiz/lib/summarySections";
import styles from "./SectionedSummary.module.css";

/** 채팅의 대상이 되는 절 — 요청 본문의 `section_id` 와 채팅 칸 머리의 제목 */
export interface ChatTargetSection { id: string; title: string }

interface ContentsEntry { section: SummarySection; children: SummarySection[] }

/** 목차의 항목 — intro 는 빼고, `###` 는 바로 앞 `##` 아래에(앞에 `##` 가 없으면 맨 위에) */
function contentsEntries(sections: SummarySection[]): ContentsEntry[] {
  const entries: ContentsEntry[] = [];
  for (const section of sections) {
    if (section.id === INTRO_SECTION_ID) continue;
    const parent = entries[entries.length - 1];
    if (section.level === 3 && parent !== undefined && parent.section.level !== 3) parent.children.push(section);
    else entries.push({ section, children: [] });
  }
  return entries;
}

/** 정리 글을 절마다 — 글 머리의 목차(접기) · 절 하나 = `<section id="s-<id>">` 하나(서로 겹치지 않는다 — 이어 보면 한 덩어리의 글과 같다) · intro 가 아닌 절의 머리 옆에 "이 절에 질문".
 *  대상으로 정한 절(`targetSectionId`)의 단추 곁에는 다음 누름 · 대상 풀기까지 알림과 "질문 칸으로 가기"(`chatHref` · `onGoToChat`) — 누른 자리에서 화면을 옮기지 않는다.
 *  제목은 어디서든 글자로 그린다(HTML 로 읽지 않는다). 절의 글은 한 덩어리 때와 같은 렌더(내부 링크는 `onOpenDoc` — B 창) */
export default function SectionedSummary({ sections, docPath, onOpenDoc, onAskSection, targetSectionId, chatHref, onGoToChat }: {
  sections: SummarySection[];
  docPath: string;
  onOpenDoc: (docPath: string) => void;
  onAskSection: (section: ChatTargetSection) => void;
  targetSectionId: string | null;
  chatHref: string;
  onGoToChat: () => void;
}) {
  const contentsListId = useId();
  // 처음은 접힘 — 서버의 HTML 부터 같고 기억하지 않는다(글을 읽으러 온 화면에서 목차가 첫 화면을 차지하지 않게)
  const [contentsOpen, setContentsOpen] = useState(false);
  const contentsCount = sections.filter((section) => section.id !== INTRO_SECTION_ID).length;
  const contentsLink = (section: SummarySection) => <a href={`#s-${section.id}`}>{section.title}</a>;
  return (
    <>
      <nav aria-label="목차" className={styles.contents}>
        <button type="button" className={styles.contentsToggle} aria-expanded={contentsOpen} aria-controls={contentsListId}
                onClick={() => setContentsOpen((open) => !open)}>
          <span aria-hidden="true">{contentsOpen ? "▾ " : "▸ "}</span>목차 ({contentsCount})
        </button>
        <ul id={contentsListId} className={styles.contentsList} hidden={!contentsOpen}>
          {contentsEntries(sections).map(({ section, children }) => (
            <li key={section.id}>
              {contentsLink(section)}
              {children.length > 0 && (
                <ul>{children.map((child) => <li key={child.id}>{contentsLink(child)}</li>)}</ul>
              )}
            </li>
          ))}
        </ul>
      </nav>
      {sections.map((section) => {
        const intro = section.id === INTRO_SECTION_ID;
        return (
          <section key={section.id} id={`s-${section.id}`} aria-label={intro ? undefined : section.title} className={styles.section}>
            {!intro && (
              <div className={styles.sectionTools}>
                <button type="button" className={styles.askButton} aria-label={`이 절에 질문: ${section.title}`}
                        onClick={() => onAskSection({ id: section.id, title: section.title })}>
                  이 절에 질문
                </button>
                {targetSectionId === section.id && (
                  <p role="status" className={styles.targetNotice}>
                    질문의 대상으로 정했습니다 ·{" "}
                    <a href={chatHref} onClick={(event) => { event.preventDefault(); onGoToChat(); }}>질문 칸으로 가기</a>
                  </p>
                )}
              </div>
            )}
            <ClientMarkdown markdown={section.markdown} docPath={docPath} onOpenDoc={onOpenDoc} />
          </section>
        );
      })}
    </>
  );
}

"use client";
import { memo } from "react";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import { INTRO_SECTION_ID, type SummarySection } from "@/features/quiz/lib/summarySections";
import styles from "./SectionedSummary.module.css";

/** 채팅의 대상이 되는 절 — 요청 본문의 `section_id` 와 채팅 칸 머리의 제목 */
export interface ChatTargetSection { id: string; title: string }

/** 정리 글을 절마다 — 절 하나 = `<section id="s-<id>">` 하나(서로 겹치지 않는다 — 이어 보면 한 덩어리의 글과 같다) · intro 가 아닌 절의 머리 옆에 "이 절에 질문".
 *  대상으로 정한 절(`targetSectionId`)의 단추 곁에는 다음 누름 · 대상 풀기까지 알림과 "질문 칸으로 가기"(`chatHref` · `onGoToChat`) — 누른 자리에서 화면을 옮기지 않는다.
 *  제목은 어디서든 글자로 그린다(HTML 로 읽지 않는다). 절의 글은 한 덩어리 때와 같은 렌더(내부 링크는 `onOpenDoc` — B 창).
 *  memo — 다시 그리면 글의 링크 요소가 새로 만들어져 초점이 풀린다: 시트 · 막대 · 답한 수가 바뀌어도 글은 그대로 둔다 */
export default memo(function SectionedSummary({ sections, docPath, onOpenDoc, onAskSection, targetSectionId, chatHref, onGoToChat }: {
  sections: SummarySection[];
  docPath: string;
  onOpenDoc: (docPath: string) => void;
  onAskSection: (section: ChatTargetSection) => void;
  targetSectionId: string | null;
  chatHref: string;
  onGoToChat: () => void;
}) {
  return (
    <>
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
});

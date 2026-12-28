"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { SummarySection } from "@/features/quiz/lib/summarySections";
import { contentsEntries, entryIndexOf } from "@/features/quiz/lib/summaryContents";
import { revealInScroller } from "@/shared/lib/revealInScroller";
import { useSheet } from "@/shared/ui/useSheet";
import { useCurrentSection } from "./useCurrentSection";
import styles from "./TopicContents.module.css";

const contentsLink = (section: SummarySection, current = false) => (
  <a href={`#s-${section.id}`} aria-current={current ? "location" : undefined}>{section.title}</a>
);

/** 글 머리의 목차 — 화면에는 트리를 닫은 큰 화면에서만 보인다(그 밖에는 아래의 둘 — CsTopicView.module.css). 처음은 접힘: 서버의 HTML 부터 같고 기억하지 않는다(글을 읽으러 온 화면에서 목차가 첫 화면을 차지하지 않게) */
export function InlineContents({ sections }: { sections: SummarySection[] }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const entries = contentsEntries(sections);
  const count = entries.reduce((total, entry) => total + 1 + entry.children.length, 0);
  return (
    <nav aria-label="목차" className={styles.contents}>
      <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((previous) => !previous)}>
        <span aria-hidden="true">{open ? "▾ " : "▸ "}</span>목차 ({count})
      </button>
      <ul id={listId} className={styles.list} hidden={!open}>
        {entries.map(({ section, children }) => (
          <li key={section.id}>
            {contentsLink(section)}
            {children.length > 0 && <ul>{children.map((child) => <li key={child.id}>{contentsLink(child)}</li>)}</ul>}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** 지금 읽는 절을 표시하는 목록 — `###` 는 지금 절의 것만 펼친다(TopicContents.module.css) */
function TrackedList({ sections }: { sections: SummarySection[] }) {
  const currentId = useCurrentSection(sections);
  const entries = contentsEntries(sections);
  const currentIndex = entryIndexOf(entries, currentId);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {   // 긴 목차는 칸 안에서 스크롤한다 — 지금 절이 그 밖에 있지 않게
    const row = listRef.current?.querySelector<HTMLElement>("[data-current] > a");
    if (row) revealInScroller(row);
  }, [currentId]);
  return (
    <ul ref={listRef} className={styles.tracked}>
      {entries.map(({ section, children }, index) => {
        const inChild = children.some((child) => child.id === currentId);
        return (
          <li key={section.id} data-current={index === currentIndex ? "" : undefined}>
            {contentsLink(section, index === currentIndex && !inChild)}
            {children.length > 0 && <ul>{children.map((child) => <li key={child.id}>{contentsLink(child, child.id === currentId)}</li>)}</ul>}
          </li>
        );
      })}
    </ul>
  );
}

/** 큰 화면의 왼쪽 트리 칸 아래의 목차 */
export function TreeContents({ sections }: { sections: SummarySection[] }) {
  return (
    <nav aria-label="읽는 자리와 목차" className={styles.aside}>
      <h2 className={styles.title}>목차</h2>
      <TrackedList sections={sections} />
    </nav>
  );
}

/** 좁은 화면의 목차 — 아래에서 올라오는 시트. 절을 고르면 닫힌다 */
export function ContentsSheet({ sections, onClose }: { sections: SummarySection[]; onClose: () => void }) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheet(sheetRef, true, onClose);
  return (
    <div ref={sheetRef} role="dialog" aria-modal="true" aria-label="목차" className={styles.sheet}
         onClick={(event) => { if ((event.target as Element).closest("a")) onClose(); }}>
      <div className={styles.sheetHead}>
        <h2 className={styles.title}>목차</h2>
        <button type="button" className={styles.closeButton} onClick={onClose}>닫기</button>
      </div>
      <nav aria-label="읽는 자리와 목차" className={styles.sheetBody}><TrackedList sections={sections} /></nav>
    </div>
  );
}

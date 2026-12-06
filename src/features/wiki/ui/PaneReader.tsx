"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePaneDocs, PaneDocHead, PaneDocBody } from "@/features/wiki/ui/PaneDoc";
import QuizChatTabs from "@/features/wiki/ui/QuizChatTabs";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import { openLink, closeTop, visiblePanes } from "@/features/wiki/lib/paneStack";
import styles from "./PaneReader.module.css";

/** 스택 기반 2-pane 리더 — 단일 문서 보기에서 내부 링크를 옆 pane에 연다.
 * 초기 pane(A)는 SSR 콘텐츠 재사용, 이후 pane은 /api/doc 클라 fetch. 스택은 클라 상태(URL 미동기화).
 * 좁은 폭(모바일 <720)에서는 CSS가 왼쪽 pane을 숨겨 top 하나만 표시 — 보이는 pane = 오른쪽이라 링크는 push.
 * 처음 글의 창(왼쪽 · 처음)에만 `pathLine`(머리 줄 아래 · 글 위)과 `firstDocEnd`(글 끝)를 둔다 — 링크로 연 창에는 없다. */
export default function PaneReader({ initialPath, initialMarkdown, pathLine = null, firstDocEnd = null }: {
  initialPath: string;
  initialMarkdown: string;
  pathLine?: ReactNode;
  firstDocEnd?: ReactNode;
}) {
  const layout = useLayout();
  const [stack, setStack] = useState<string[]>([initialPath]);
  const { docs, fetchDoc, ensureDoc } = usePaneDocs({ path: initialPath, markdown: initialMarkdown });

  const openDoc = useCallback((paneIndex: number, path: string) => {
    ensureDoc(path);
    setStack((current) => openLink(current, paneIndex, path));
  }, [ensureDoc]);

  const close = useCallback(() => setStack((current) => closeTop(current)), []);

  // ESC = 오른쪽(top) pane 닫기 — 좁은 화면 드로어가 열려 있으면 드로어가 우선(LayoutShell이 닫음) · 한글 조합 중이면 닫지 않는다
  const drawerOpenRef = useRef(false);
  useEffect(() => { drawerOpenRef.current = layout?.drawerOpen ?? false; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !drawerOpenRef.current) close();   // 한글 조합 중의 Esc 는 조합을 끝낼 뿐
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const panes = visiblePanes(stack);

  // 단일 보기의 챗은 LayoutShell 소유 — 오른쪽(top) pane 문서와 분할 여부만 보고 (design.md §6). 분할 중의 챗은 맨 위 창 안(QuizChatTabs)
  // 스택은 요청 경로를 키로 쥐고, 그리는 · 알리는 경로는 실제 글 — 불러오는 동안은 실제 글을 몰라 직전 글을 그대로 둔다(분할은 바로)
  const actualPath = (path: string) => docs[path]?.path ?? path;
  const topRequest = panes[panes.length - 1] ?? null;
  const topLoading = topRequest !== null && docs[topRequest]?.loading === true;
  const topDoc = topRequest === null ? null : actualPath(topRequest);
  const reportPane = layout?.reportPane;
  const stackSplit = stack.length > 1;   // 분할 = 스택 기준(좁은 화면에서 1개만 보여도 분할)
  const reportedDoc = useRef<string | null>(null);
  useEffect(() => {
    if (!topLoading) reportedDoc.current = topDoc;
    reportPane?.(reportedDoc.current, stackSplit);
  }, [reportPane, topDoc, stackSplit, topLoading]);
  useEffect(() => () => { reportPane?.(null, false); }, [reportPane]);

  return (
    <div className={styles.reader}>
      {panes.map((requestPath, index) => {
        const doc = docs[requestPath];
        const path = actualPath(requestPath);
        const isTop = index === panes.length - 1;
        const withTabs = isTop && panes.length > 1;   // 분할 중 맨 위(오른쪽) 창 = 글 | 질문 · 채팅의 두 단
        const isFirstDoc = index === 0 && stack.length <= 2;   // 보이는 첫 창이 스택의 처음(SSR 의 글)일 때만
        const paneClass = [styles.pane, isTop ? "" : styles.back, withTabs ? styles.split : ""].filter(Boolean).join(" ");
        return (
          <section key={requestPath + index} className={paneClass}>
            {/* 닫기는 스택 기준 — 모바일(1개 표시)에서도 이전 문서로 돌아갈 수 있게 */}
            <PaneDocHead path={path} onClose={stackSplit && isTop ? close : undefined} />
            {isFirstDoc && pathLine}
            <div className={styles.body}>
              <PaneDocBody doc={doc} path={path} onRetry={() => fetchDoc(requestPath)}
                           onOpenDoc={(next) => openDoc(index, next)} />
              {isFirstDoc && firstDocEnd}
            </div>
            {withTabs && !doc?.loading && !doc?.error && (
              <QuizChatTabs key={`${actualPath(panes[0])}|${path}`} leftDocPath={actualPath(panes[0])} rightDocPath={path}
                            className={styles.tabs} />
            )}
          </section>
        );
      })}
    </div>
  );
}

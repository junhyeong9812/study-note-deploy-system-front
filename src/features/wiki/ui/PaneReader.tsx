"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import { openLink, closeTop, visiblePanes } from "@/features/wiki/lib/paneStack";
import styles from "./PaneReader.module.css";

type DocState = { markdown: string; loading: boolean; error?: string; path?: string };   // path = 실제 글(중계가 주제 링크에 대표 글을 답하면 요청과 다르다)

/** 스택 기반 2-pane 리더 — 단일 문서 보기에서 내부 링크를 옆 pane에 연다.
 * 초기 pane(A)는 SSR 콘텐츠 재사용, 이후 pane은 /api/doc 클라 fetch. 스택은 클라 상태(URL 미동기화).
 * 좁은 폭(모바일 <720)에서는 CSS가 왼쪽 pane을 숨겨 top 하나만 표시 — 보이는 pane = 오른쪽이라 링크는 push. */
export default function PaneReader({ initialPath, initialMarkdown }: {
  initialPath: string;
  initialMarkdown: string;
}) {
  const layout = useLayout();
  const [stack, setStack] = useState<string[]>([initialPath]);
  const [docs, setDocs] = useState<Record<string, DocState>>({
    [initialPath]: { markdown: initialMarkdown, loading: false },
  });
  const requested = useRef<Set<string>>(new Set([initialPath]));   // 요청/로드된 path (중복 fetch 차단)

  const fetchDoc = useCallback((path: string) => {
    requested.current.add(path);
    setDocs((prev) => ({ ...prev, [path]: { markdown: "", loading: true } }));
    fetch(`/api/doc?path=${encodeURIComponent(path)}`)
      .then(async (response) => {
        const body = await response.json();
        if (body?.success) return { markdown: body.data.markdown as string, docPath: (body.data.path as string | undefined) ?? path };
        throw new Error(body?.error?.code ?? "load_failed");
      })
      .then(({ markdown, docPath }) => setDocs((current) => ({ ...current, [path]: { markdown, loading: false, path: docPath } })))
      .catch((error) => {
        requested.current.delete(path);   // 에러는 재시도 가능하게 요청기록 해제 (F5)
        setDocs((current) => ({ ...current, [path]: { markdown: "", loading: false, error: String(error.message ?? error) } }));
      });
  }, []);

  const ensureDoc = useCallback((path: string) => {
    if (!requested.current.has(path)) fetchDoc(path);   // 부수효과를 업데이터 밖에서 (F4)
  }, [fetchDoc]);

  const openDoc = useCallback((paneIndex: number, path: string) => {
    ensureDoc(path);
    setStack((current) => openLink(current, paneIndex, path));
  }, [ensureDoc]);

  const close = useCallback(() => setStack((current) => closeTop(current)), []);

  // ESC = 오른쪽(top) pane 닫기 — 좁은 화면 드로어가 열려 있으면 드로어가 우선(LayoutShell이 닫음)
  const drawerOpenRef = useRef(false);
  useEffect(() => { drawerOpenRef.current = layout?.drawerOpen ?? false; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !drawerOpenRef.current) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const panes = visiblePanes(stack);

  // 챗은 LayoutShell 소유 — 오른쪽(top) pane 문서와 분할 여부만 보고 (design.md §6)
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
        const wikiHref = "/wiki/" + path.replace(/\.md$/, "");
        return (
          <section key={requestPath + index} className={isTop ? styles.pane : `${styles.pane} ${styles.back}`}>
            <div className={styles.head}>
              <span className={styles.path}>{path.replace(/\.md$/, "")}</span>
              {/* 스택 기준 — 모바일(1개 표시)에서도 이전 문서로 돌아갈 수 있게 */}
              {stackSplit && isTop && (
                <button onClick={close} className={styles.close} aria-label="닫기 (ESC)" title="닫기 (ESC)">
                  ✕
                </button>
              )}
            </div>
            <div className={styles.body}>
              {doc?.loading ? (
                <p className={styles.status}>불러오는 중…</p>
              ) : doc?.error ? (
                <p className={styles.status}>
                  문서를 열 수 없습니다 ({doc.error}).{" "}
                  <a href="#" onClick={(e) => { e.preventDefault(); fetchDoc(requestPath); }}>다시 시도</a>
                  {" · "}
                  <a href={wikiHref}>페이지에서 열기</a>
                </p>
              ) : (
                <ClientMarkdown markdown={doc?.markdown ?? ""} docPath={path}
                                onOpenDoc={(next) => openDoc(index, next)} />
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

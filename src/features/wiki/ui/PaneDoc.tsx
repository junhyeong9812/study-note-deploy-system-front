"use client";
import { useCallback, useRef, useState, type Ref } from "react";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import styles from "./PaneDoc.module.css";

export type PaneDocState = { markdown: string; loading: boolean; error?: string; path?: string };   // path = 실제 글(중계가 주제 링크에 대표 글을 답하면 요청과 다르다)

/** 창에 여는 글 — 요청 경로를 키로 /api/doc 에서 가져와 쥔다. 분할 리더(PaneReader) · cs 주제 페이지의 B 창이 함께 쓴다.
 *  initial = 이미 가진 글(분할 리더의 첫 창 — SSR 콘텐츠). */
export function usePaneDocs(initial?: { path: string; markdown: string }) {
  const [docs, setDocs] = useState<Record<string, PaneDocState>>(() =>
    initial ? { [initial.path]: { markdown: initial.markdown, loading: false } } : {});
  const requested = useRef<Set<string>>(new Set(initial ? [initial.path] : []));   // 요청/로드된 path (중복 fetch 차단)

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

  return { docs, fetchDoc, ensureDoc };
}

/** 창의 머리 줄 — 실제 글의 경로(.md 를 뗀 글자) · 닫기 단추(onClose 가 있을 때 — closeButtonRef 로 포커스를 줄 수 있다) */
export function PaneDocHead({ path, onClose, closeButtonRef }: { path: string; onClose?: () => void; closeButtonRef?: Ref<HTMLButtonElement> }) {
  return (
    <div className={styles.head}>
      <span className={styles.path}>{path.replace(/\.md$/, "")}</span>
      {onClose && (
        <button ref={closeButtonRef} onClick={onClose} className={styles.close} aria-label="닫기 (ESC)" title="닫기 (ESC)">
          ✕
        </button>
      )}
    </div>
  );
}

/** 창의 글 — 불러오는 중 · 열 수 없음(다시 시도 · 페이지에서 열기) · 글(내부 링크는 onOpenDoc) */
export function PaneDocBody({ doc, path, onRetry, onOpenDoc }: {
  doc: PaneDocState | undefined;
  path: string;                                 // 실제 글(불러오기 전에는 요청 경로)
  onRetry: () => void;
  onOpenDoc: (docPath: string) => void;
}) {
  if (doc?.loading) return <p className={styles.status}>불러오는 중…</p>;
  if (doc?.error) {
    return (
      <p className={styles.status}>
        문서를 열 수 없습니다 ({doc.error}).{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); onRetry(); }}>다시 시도</a>
        {" · "}
        <a href={"/wiki/" + path.replace(/\.md$/, "")}>페이지에서 열기</a>
      </p>
    );
  }
  return <ClientMarkdown markdown={doc?.markdown ?? ""} docPath={path} onOpenDoc={onOpenDoc} />;
}

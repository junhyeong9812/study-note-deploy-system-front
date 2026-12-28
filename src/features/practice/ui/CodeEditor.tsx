"use client";
/** 편집기의 얇은 경계 — CodeMirror 는 `loadCodeMirror` 로만 받는다. 이 위의 화면 테스트는 이것을 `<textarea>` 로 갈아 끼운다.
 *  계약: `TESTING-practice.md` "편집기". */
import { useEffect, useId, useRef, useState } from "react";
import { loadCodeMirror, type PracticeEditor } from "./loadCodeMirror";
import styles from "./CodeEditor.module.css";

export interface CodeEditorProps {
  /** 접근성 이름 — 연 파일의 경로 그대로 */
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  /** 문제의 `language` — `python` · `javascript` · `typescript` · `java` · `kotlin` · `go` · `rust` 는 강조, 그 밖은 강조 없이 */
  language: string;
  /** 파일이 지워지거나 이름이 바뀌거나 묶음이 통째로 바뀔 때마다 다른 값 — 떠난 파일의 커서 · 이력을 버린다 */
  bundleVersion?: number;
  /** 묶음이 통째로 바뀔 때마다 다른 값 — 연 파일의 경로와 글이 그대로여도 이력을 새로 시작한다 */
  wholeBundleVersion?: number;
}

export default function CodeEditor({ label, value, onChange, readOnly, language, bundleVersion = 0, wholeBundleVersion = 0 }: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<PracticeEditor | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** 나가는 법의 글 — 편집 칸이 `aria-describedby` 로 잇는다(편집 가능할 때만) */
  const keyboardHintId = useId();
  // 편집기는 한 번 만들고 오래 산다 — 최신 값 · 알림 함수는 ref 로 건넨다
  const latest = useRef({ label, value, onChange, readOnly, language, bundleVersion, wholeBundleVersion });
  latest.current = { label, value, onChange, readOnly, language, bundleVersion, wholeBundleVersion };

  useEffect(() => {
    let current = true;
    loadCodeMirror().then(
      (kit) => {
        if (!current || hostRef.current === null) return;
        const { label: initialLabel, value: initialValue, readOnly: initialReadOnly, language: initialLanguage } = latest.current;
        editorRef.current = kit.createEditor(hostRef.current, {
          label: initialLabel, value: initialValue, readOnly: initialReadOnly, language: initialLanguage, describedBy: keyboardHintId,
          bundleVersion: latest.current.bundleVersion, wholeBundleVersion: latest.current.wholeBundleVersion,
          onChange: (text) => latest.current.onChange(text),
        });
      },
      () => { if (current) setLoadFailed(true); },   // 조용히 빈 칸이 되지 않게 알린다
    );
    return () => {
      current = false;
      editorRef.current?.destroy();
      editorRef.current = null;
    };
    // keyboardHintId 는 그리기마다 같다 — 편집기는 한 번만 만든다
  }, []);

  // 그릴 때마다 받은 값에 맞춘다 — 같은 값이면 편집기는 아무것도 하지 않는다.
  // 받지 않은 편집은 위가 다시 그려(알림을 띄우며) 이 맞춤이 앞의 글로 되돌린다
  useEffect(() => {
    editorRef.current?.update({ label, value, readOnly, language, bundleVersion, wholeBundleVersion });
  });

  if (loadFailed) {
    return (
      <div className={styles.failed}>
        <p role="alert" className={styles.notice}>편집기를 불러오지 못했습니다 — 새로 고쳐 주세요.</p>
        {/* 못 불러와도 글은 읽을 수 있게 — 글자로만 */}
        <pre className={styles.plain} aria-label={label}>{value}</pre>
      </div>
    );
  }
  return (
    <div className={styles.frame}>
      <div ref={hostRef} className={styles.editor} />
      {/* Tab 은 편집기 안의 들여쓰기라 키보드로 나가는 법을 알린다 — 읽기 전용은 Tab 을 잡지 않아 없다 */}
      {!readOnly && <p id={keyboardHintId} className={styles.keyboardHint}>Tab 은 들여쓰기입니다 — Esc 를 누른 뒤 Tab 으로 편집기에서 나갑니다.</p>}
    </div>
  );
}

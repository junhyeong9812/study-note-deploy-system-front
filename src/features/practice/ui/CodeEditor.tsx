"use client";
/** 편집기의 얇은 경계 — 이 위의 화면 테스트는 이것을 `<textarea>` 로 갈아 끼운다. 뼈대(P4-1). 계약: `TESTING-practice.md` "편집기". */

export interface CodeEditorProps {
  /** 접근성 이름 — 연 파일의 경로 그대로 */
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  /** 문제의 `language`(지금은 `python` 만 강조) */
  language: string;
}

export default function CodeEditor(props: CodeEditorProps) { void props; return null; }

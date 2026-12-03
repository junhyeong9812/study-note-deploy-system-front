// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import CodeEditor from "./CodeEditor";

/*
 * 편집기를 실제 CodeMirror 로(jsdom 에서 도는 만큼) — 계약: TESTING-practice.md "편집기".
 * - 밖에서 준 값(파일을 바꿈 · 임시 저장을 엶 · 시작 코드로 되돌리기 · 이 제출을 편집기로)으로 글을 바꾸는 것은 되돌리기 이력에 넣지 않고
 *   onChange 를 부르지 않는다 — 여는 순간의 첫 Ctrl+Z 가 임시 저장을 시작 코드로 덮지 않게.
 * - 주인의 편집 가능한 편집기에만 키보드로 나가는 법의 글이 aria-describedby 로 이어져 있다.
 * jsdom 에는 배치(크기 · 좌표)가 없다 — 키 입력 · 커서 · 그리기는 보지 않고, 편집기 뷰에 직접 `undo` 를 부르고 사람의 편집을 dispatch 로 낸다.
 */

const STARTER_TEXT = "def fork_count(n):\n    return 0  # 시작 코드\n";
const DRAFT_TEXT = "def fork_count(n):\n    return 2 ** n  # 임시 저장의 글\n";
const KEYBOARD_EXIT_TEXT = "Tab 은 들여쓰기입니다 — Esc 를 누른 뒤 Tab 으로 편집기에서 나갑니다.";

beforeEach(() => {
  // jsdom 에 없는 배치 API — CodeMirror 가 재기만 하고 값은 보지 않는다
  if (!document.createRange().getClientRects) {
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  }
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};

});
afterEach(() => { cleanup(); });

interface EditorProps { label: string; value: string; readOnly: boolean; onChange: (value: string) => void }

function renderEditor(props: EditorProps) {
  const view = render(<CodeEditor language="python" {...props} />);
  const rerender = (next: Partial<EditorProps>) => {
    Object.assign(props, next);
    view.rerender(<CodeEditor language="python" {...props} />);
  };
  return { ...view, rerender };
}

/** 그려진 CodeMirror 의 뷰 — 불러오기(동적 import)가 끝날 때까지 */
async function editorViewOf(container: HTMLElement): Promise<EditorView> {
  return waitFor(() => {
    const editorElement = container.querySelector(".cm-editor");
    if (!(editorElement instanceof HTMLElement)) throw new Error("편집기가 아직 그려지지 않았다");
    const editorView = EditorView.findFromDOM(editorElement);
    if (editorView === null) throw new Error("편집기 뷰를 찾지 못했다");
    return editorView;
  }, { timeout: 5000 });
}

const textOf = (editorView: EditorView) => editorView.state.doc.toString();

/** 사람의 편집 — 끝에 글을 붙인다(밖에서 준 값이 아니다) */
function typeAtEnd(editorView: EditorView, text: string) {
  const end = editorView.state.doc.length;
  editorView.dispatch({ changes: { from: end, insert: text }, userEvent: "input.type" });
}

describe("편집기(실제 CodeMirror) — 밖에서 준 값은 되돌리기 이력에 넣지 않는다", () => {
  it("시작 코드로 만든 뒤 임시 저장의 글로 바뀌면(주인 판정이 늦음), 첫 되돌리기는 글을 그대로 두고 onChange 를 부르지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: true, onChange });
    const editorView = await editorViewOf(container);
    expect(textOf(editorView)).toBe(STARTER_TEXT);

    rerender({ value: DRAFT_TEXT, readOnly: false });   // 임시 저장을 연다 — 같은 파일(이름이 같다)
    expect(textOf(editorView)).toBe(DRAFT_TEXT);
    expect(onChange, "밖에서 준 값을 사람의 편집으로 알렸다").not.toHaveBeenCalled();

    undo(editorView);
    expect(textOf(editorView), "첫 되돌리기가 임시 저장을 시작 코드로 덮었다").toBe(DRAFT_TEXT);
    expect(onChange, "되돌리기가 밖에서 준 값을 거슬러 onChange 를 불렀다").not.toHaveBeenCalled();
  });

  it("같은 파일에서 밖의 값으로 바뀐 뒤(시작 코드로 되돌리기 · 이 제출을 편집기로) 사람이 쓴 것은 되돌려지지만, 밖의 값 앞으로는 가지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);

    rerender({ value: DRAFT_TEXT });
    typeAtEnd(editorView, "# 사람이 쓴 줄\n");
    expect(onChange).toHaveBeenLastCalledWith(`${DRAFT_TEXT}# 사람이 쓴 줄\n`);
    rerender({ value: `${DRAFT_TEXT}# 사람이 쓴 줄\n` });   // 위가 받은 글을 다시 내려준다(같은 값 — 아무것도 하지 않는다)
    onChange.mockClear();

    undo(editorView);
    expect(textOf(editorView), "사람이 쓴 것이 되돌려지지 않았다").toBe(DRAFT_TEXT);
    expect(onChange).toHaveBeenLastCalledWith(DRAFT_TEXT);
    onChange.mockClear();
    rerender({ value: DRAFT_TEXT });

    undo(editorView);
    expect(textOf(editorView), "되돌리기가 밖에서 준 값 앞(시작 코드)으로 갔다").toBe(DRAFT_TEXT);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("다른 파일을 열면(이름이 바뀜) 되돌리기로 앞 파일의 글이 돌아오지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    typeAtEnd(editorView, "# 앞 파일에서 쓴 줄\n");
    onChange.mockClear();

    rerender({ label: "pkg/util.py", value: "HELPER = 1\n" });
    undo(editorView);
    expect(textOf(editorView)).toBe("HELPER = 1\n");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("편집기(실제 CodeMirror) — 키보드로 나가는 법", () => {
  it("주인의 편집 가능한 편집기는 그 글이 aria-describedby 로 이어져 있고 화면에도 보인다", async () => {
    const { container } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange: () => {} });
    await editorViewOf(container);
    const textbox = screen.getByRole("textbox", { name: "solution.py" });
    expect(textbox).toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT);
    expect(screen.getByText(KEYBOARD_EXIT_TEXT)).toBeVisible();
  });

  it("읽기 전용(방문자 · 테스트 파일)의 편집기에는 그 글이 없다 — 편집 가능해지면 생긴다", async () => {
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: true, onChange: () => {} });
    await editorViewOf(container);
    expect(screen.getByRole("textbox", { name: "solution.py" })).not.toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT);
    expect(screen.queryByText(KEYBOARD_EXIT_TEXT)).toBeNull();

    rerender({ readOnly: false });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "solution.py" })).toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT));
  });
});

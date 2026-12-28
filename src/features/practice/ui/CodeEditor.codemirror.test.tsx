// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { insertNewlineAndIndent, isolateHistory, redo, undo } from "@codemirror/commands";
import { highlightingFor, indentUnit, language as languageFacet } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import CodeEditor from "./CodeEditor";

/*
 * 편집기를 실제 CodeMirror 로(jsdom 에서 도는 만큼) — 계약: TESTING-practice.md "편집기".
 * - 밖에서 준 값(파일을 바꿈 · 임시 저장을 엶 · 시작 코드로 되돌리기 · 이 제출을 편집기로 · 받지 않은 편집을 받은 글로 되돌림)으로
 *   글이 바뀌면 되돌리기 이력은 거기서 끊긴다 — 그 뒤의 되돌리기는 밖의 값까지만 가고, 밖의 값 앞의 사람의 편집은 어떤 꼴로도
 *   (전체든 조각이든) 돌아오지 않는다. 밖의 값 뒤의 사람의 편집은 평소처럼 되돌려지고 다시 해진다. onChange 는 부르지 않는다.
 *   밖의 값이 지금 글과 같으면 아무것도 하지 않는다(이력도 끊지 않는다 — 부모는 사람이 칠 때마다 같은 값을 다시 내려 준다).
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

/** `language` 를 주지 않으면 python(앞의 테스트들) */
interface EditorProps { label: string; value: string; readOnly: boolean; onChange: (value: string) => void; language?: string }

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

describe("편집기(실제 CodeMirror) — 아래에 붙은 막대에 커서가 가리지 않는다", () => {
  it("막대의 높이(scroll-padding-bottom)가 편집기를 덮을 때만 그만큼 위에 둔다", async () => {
    const { container } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange: () => {} });
    const editorView = await editorViewOf(container);
    const margins = () => editorView.state.facet(EditorView.scrollMargins).map((of) => of(editorView)?.bottom ?? 0);
    const editorBottomAt = (bottom: number) => vi.spyOn(editorView.scrollDOM, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, bottom));
    editorBottomAt(window.innerHeight);
    expect(margins()).not.toContain(76);
    const computed = vi.spyOn(window, "getComputedStyle").mockReturnValue({ scrollPaddingBottom: "76px" } as CSSStyleDeclaration);
    expect(margins()).toContain(76);
    editorBottomAt(window.innerHeight - 60);
    expect(margins(), "덮인 만큼만").toContain(16);
    editorBottomAt(window.innerHeight - 100);
    expect(margins()).not.toContain(76);
    computed.mockRestore();
  });
});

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

describe("편집기(실제 CodeMirror) — 파일을 바꿨다 돌아오면 두고 온 그대로다", () => {
  const OTHER = { label: "pkg/util.py", value: "HELPER = 1\n" };

  it("같은 편집기에서 커서 · 선택 · 되돌리기 이력이 남는다 — 돌아온 것은 사람의 편집으로 알리지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    typeAtEnd(editorView, "# 쓰던 줄\n");
    const written = textOf(editorView);
    rerender({ value: written });
    editorView.dispatch({ selection: { anchor: 4, head: 9 } });
    onChange.mockClear();

    rerender(OTHER);
    rerender({ label: "solution.py", value: written });
    expect(await editorViewOf(container), "편집기를 다시 만들었다").toBe(editorView);
    expect(textOf(editorView)).toBe(written);
    expect(editorView.state.selection.main).toMatchObject({ anchor: 4, head: 9 });
    expect(onChange).not.toHaveBeenCalled();
    undo(editorView);
    expect(textOf(editorView), "돌아온 파일의 되돌리기가 사라졌다").toBe(STARTER_TEXT);
    expect(onChange).toHaveBeenLastCalledWith(STARTER_TEXT);
  });

  it("떠난 사이 글이 밖에서 바뀌었으면(시작 코드로 되돌리기 등) 받은 글로 새로 연다 — 앞의 편집은 되돌리기로 돌아오지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    typeAtEnd(editorView, "# 버린 줄\n");
    rerender(OTHER);
    rerender({ label: "solution.py", value: STARTER_TEXT });
    expect(textOf(editorView)).toBe(STARTER_TEXT);
    undo(editorView);
    expect(textOf(editorView)).toBe(STARTER_TEXT);
  });

  it("떠난 사이 읽기 전용이 되었으면 돌아와도 읽기 전용이다", async () => {
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange: vi.fn() });
    const editorView = await editorViewOf(container);
    rerender(OTHER);
    rerender({ label: "solution.py", value: STARTER_TEXT, readOnly: true });
    expect(editorView.state.readOnly).toBe(true);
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

/** 사람의 편집 하나 — 앞뒤 편집과 묶이지 않게 이력의 한 칸으로 떼어 낸다(되돌리기 한 번 = 이 편집 하나) */
function humanEdit(editorView: EditorView, changes: { from: number; to?: number; insert?: string }) {
  editorView.dispatch({ changes, userEvent: "input", annotations: isolateHistory.of("full") });
}

/** 사람의 편집 뒤 부모가 하는 일 — onChange 로 받은 글을 value 로 다시 내려 준다(같은 값) */
function echoLastChange(onChange: ReturnType<typeof vi.fn>, rerender: (next: Partial<EditorProps>) => void) {
  const lastCall = onChange.mock.calls.at(-1);
  if (lastCall === undefined) throw new Error("사람의 편집이 onChange 로 알려지지 않았다");
  rerender({ value: lastCall[0] as string });
}

const ORIGINAL_TEXT = "abcdefghij";
const EXTERNAL_TEXT = "0123456789";

describe("편집기(실제 CodeMirror) — 밖의 값으로 바뀌면 되돌리기 이력은 거기서 끊긴다", () => {
  it("사람이 앞 조각을 지운 뒤 밖의 값으로 바뀌면, 되돌리기는 지운 조각을 밖의 값 속에 끼워 넣지 않는다 — 글은 밖의 값 그대로 · onChange 없음", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: ORIGINAL_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);

    humanEdit(editorView, { from: 3, to: 6 });   // "def" 를 지운다
    expect(onChange).toHaveBeenLastCalledWith("abcghij");
    echoLastChange(onChange, rerender);
    rerender({ value: EXTERNAL_TEXT });            // 이 제출을 편집기로 · 시작 코드로 되돌리기 등
    expect(textOf(editorView)).toBe(EXTERNAL_TEXT);
    onChange.mockClear();

    undo(editorView);
    expect(textOf(editorView), "되돌리기가 밖의 값 앞의 사람의 편집(지운 조각)을 밖의 값 속에 되살렸다").toBe(EXTERNAL_TEXT);
    expect(onChange, "되돌리기가 밖의 값을 거슬러 onChange 를 불렀다").not.toHaveBeenCalled();
  });

  it("사람이 끝에 넣고 가운데를 지운 뒤 밖의 값으로 바뀌면, 되돌리기를 다섯 번 해도 밖의 값 그대로다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: ORIGINAL_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);

    humanEdit(editorView, { from: editorView.state.doc.length, insert: "XYZ" });
    echoLastChange(onChange, rerender);
    humanEdit(editorView, { from: 4, to: 7 });
    echoLastChange(onChange, rerender);
    expect(textOf(editorView)).toBe("abcdhijXYZ");
    rerender({ value: EXTERNAL_TEXT });
    onChange.mockClear();

    for (let round = 1; round <= 5; round++) {
      undo(editorView);
      expect(textOf(editorView), `${round}번째 되돌리기가 밖의 값 앞으로 갔다`).toBe(EXTERNAL_TEXT);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("밖의 값 뒤의 사람의 편집 둘은 되돌리기 둘로 밖의 값까지 돌아가고, 다시 하기 둘로 돌아온다 — 더 되돌려도 밖의 값 앞으로는 가지 않는다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: ORIGINAL_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    humanEdit(editorView, { from: 0, to: 2 });     // 밖의 값 앞의 사람의 편집
    echoLastChange(onChange, rerender);

    rerender({ value: EXTERNAL_TEXT });
    humanEdit(editorView, { from: EXTERNAL_TEXT.length, insert: "A" });
    expect(onChange).toHaveBeenLastCalledWith(`${EXTERNAL_TEXT}A`);
    echoLastChange(onChange, rerender);
    humanEdit(editorView, { from: 0, insert: "B" });
    expect(onChange).toHaveBeenLastCalledWith(`B${EXTERNAL_TEXT}A`);
    echoLastChange(onChange, rerender);

    undo(editorView);
    expect(textOf(editorView)).toBe(`${EXTERNAL_TEXT}A`);
    expect(onChange).toHaveBeenLastCalledWith(`${EXTERNAL_TEXT}A`);
    echoLastChange(onChange, rerender);
    undo(editorView);
    expect(textOf(editorView)).toBe(EXTERNAL_TEXT);
    expect(onChange).toHaveBeenLastCalledWith(EXTERNAL_TEXT);
    echoLastChange(onChange, rerender);

    redo(editorView);
    expect(textOf(editorView), "다시 하기가 첫 편집을 돌려놓지 않았다").toBe(`${EXTERNAL_TEXT}A`);
    expect(onChange).toHaveBeenLastCalledWith(`${EXTERNAL_TEXT}A`);
    echoLastChange(onChange, rerender);
    redo(editorView);
    expect(textOf(editorView), "다시 하기가 둘째 편집을 돌려놓지 않았다").toBe(`B${EXTERNAL_TEXT}A`);
    expect(onChange).toHaveBeenLastCalledWith(`B${EXTERNAL_TEXT}A`);
    echoLastChange(onChange, rerender);

    undo(editorView);
    undo(editorView);
    expect(textOf(editorView)).toBe(EXTERNAL_TEXT);
    echoLastChange(onChange, rerender);
    onChange.mockClear();
    undo(editorView);
    expect(textOf(editorView), "되돌리기가 밖의 값 앞(사람이 지운 앞 두 글자)으로 갔다").toBe(EXTERNAL_TEXT);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("부모가 사람이 친 글을 같은 값으로 다시 내려 주는 것은 이력을 끊지 않는다 — 편집 둘을 되돌리기 둘로 처음 글까지", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: ORIGINAL_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);

    humanEdit(editorView, { from: ORIGINAL_TEXT.length, insert: "1" });
    echoLastChange(onChange, rerender);
    humanEdit(editorView, { from: 0, to: 1 });
    echoLastChange(onChange, rerender);
    expect(textOf(editorView)).toBe("bcdefghij1");

    undo(editorView);
    expect(textOf(editorView), "같은 값을 다시 내려 준 것이 이력을 끊었다(첫 되돌리기)").toBe("abcdefghij1");
    echoLastChange(onChange, rerender);
    undo(editorView);
    expect(textOf(editorView), "같은 값을 다시 내려 준 것이 이력을 끊었다(둘째 되돌리기)").toBe(ORIGINAL_TEXT);
    expect(onChange).toHaveBeenLastCalledWith(ORIGINAL_TEXT);
  });

  it("긴 글의 끝에 커서 · 선택이 있을 때 짧은 밖의 값으로 바뀌어도 예외 없이 그려지고, 선택은 글의 길이 안에 있다", async () => {
    const longText = "x = 1\n".repeat(200);
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: longText, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    editorView.dispatch({ selection: { anchor: 100, head: longText.length } });

    const shortText = "y = 2\n";
    expect(() => rerender({ value: shortText })).not.toThrow();
    expect(textOf(editorView)).toBe(shortText);
    for (const range of editorView.state.selection.ranges) {
      expect(range.from, "선택이 글 밖에 남았다").toBeGreaterThanOrEqual(0);
      expect(range.to, "선택이 글 밖에 남았다").toBeLessThanOrEqual(shortText.length);
    }
    expect(screen.getByRole("textbox", { name: "solution.py" })).toHaveTextContent("y = 2");

    // 커서만(빈 선택) 있을 때도
    rerender({ value: longText });
    editorView.dispatch({ selection: { anchor: longText.length } });
    expect(() => rerender({ value: shortText })).not.toThrow();
    expect(editorView.state.selection.main.head).toBeLessThanOrEqual(shortText.length);
    humanEdit(editorView, { from: editorView.state.selection.main.head, insert: "#" });
    expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining("#"));
  });

  it("밖의 값으로 바뀐 뒤에도 사람의 편집은 onChange 로 알려지고, 읽기 전용 전환 · 나가는 법의 글 · 파일 바꿈이 그대로 돈다", async () => {
    const onChange = vi.fn();
    const { container, rerender } = renderEditor({ label: "solution.py", value: STARTER_TEXT, readOnly: false, onChange });
    const editorView = await editorViewOf(container);
    humanEdit(editorView, { from: 0, insert: "# 앞\n" });
    echoLastChange(onChange, rerender);

    // 밖의 값과 읽기 전용이 함께 바뀐다(주인 판정이 거둬짐 등)
    rerender({ value: DRAFT_TEXT, readOnly: true });
    expect(textOf(editorView)).toBe(DRAFT_TEXT);
    expect(editorView.state.readOnly, "밖의 값으로 바뀐 뒤 읽기 전용을 따르지 않는다").toBe(true);
    expect(screen.getByRole("textbox", { name: "solution.py" })).not.toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT);

    rerender({ readOnly: false });
    expect(editorView.state.readOnly).toBe(false);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "solution.py" })).toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT));

    // 읽기 전용이 아닌 채로 밖의 값만 바뀐다
    rerender({ value: STARTER_TEXT });
    expect(editorView.state.readOnly, "밖의 값으로 바뀌며 읽기 전용이 틀어졌다").toBe(false);
    expect(screen.getByRole("textbox", { name: "solution.py" })).toHaveAccessibleDescription(KEYBOARD_EXIT_TEXT);
    onChange.mockClear();
    humanEdit(editorView, { from: STARTER_TEXT.length, insert: "# 뒤\n" });
    expect(onChange, "밖의 값으로 바뀐 뒤 사람의 편집이 알려지지 않았다").toHaveBeenLastCalledWith(`${STARTER_TEXT}# 뒤\n`);
    echoLastChange(onChange, rerender);

    rerender({ readOnly: true });
    expect(editorView.state.readOnly, "밖의 값으로 바뀐 뒤 읽기 전용으로 바꾸지 못했다").toBe(true);
    rerender({ readOnly: false });

    rerender({ label: "pkg/util.py", value: "HELPER = 1\n" });
    expect(screen.getByRole("textbox", { name: "pkg/util.py" })).toBeInTheDocument();
    expect(editorView.state.readOnly).toBe(false);
    onChange.mockClear();
    undo(editorView);
    expect(textOf(editorView)).toBe("HELPER = 1\n");
    expect(onChange).not.toHaveBeenCalled();
    humanEdit(editorView, { from: 0, insert: "# 새 파일\n" });
    expect(onChange).toHaveBeenLastCalledWith("# 새 파일\nHELPER = 1\n");
  });
});

// =====================================================================================================
// P7 — 문제의 언어에 맞춘 문법 강조와 들여쓰기(TESTING-practice.md 8절 "편집기" — 언어)
// python → Python 강조 · 네 칸 / javascript → JS 강조 · 두 칸 / typescript → TS 강조(`javascript({ typescript: true })`) · 두 칸 /
// 모르는 언어 → 강조 없이(오류 없이) 연다. 언어가 바뀌면(다른 문제로 옮김) 강조 · 들여쓰기도 바뀐다.
// 강조는 "그 낱말이 그 갈래(keyword · string · typeName)의 색 class 로 칠해졌는가"로 본다 — jsdom 은 색을 재지 못하므로
// 편집기가 쓰는 강조 규칙이 그 갈래에 주는 class(`highlightingFor`)가 그 낱말의 요소에 붙었는지를 본다.
// =====================================================================================================
const PYTHON_TEXT = "def fork_count(n):\n    return 2 ** n\n";
const JAVASCRIPT_TEXT = "const total = 1;\nfunction add(left, right) {\n  return left + right;\n}\nconst greeting = \"hello\";\n";
/** TypeScript 에만 있는 문법 — `interface` 선언과 타입 표기(`: number`) */
const TYPESCRIPT_TEXT = "interface Shape {\n  width: number;\n}\nconst areaOf = (shape: Shape): number => shape.width;\n";

/** 편집 칸 안에서 글이 꼭 `text` 인 가장 안쪽 요소들 — 칠해지지 않은 낱말은 줄의 맨 글 조각이라 요소가 없다 */
function tokenElementsOf(container: HTMLElement, text: string): Element[] {
  const content = container.querySelector(".cm-content");
  if (content === null) throw new Error("편집 칸이 없다");
  return [...content.querySelectorAll(".cm-line *")].filter((element) => element.children.length === 0 && element.textContent === text);
}

/** 그 낱말이 그 갈래의 색으로 칠해졌다 — 편집기의 강조 규칙이 그 갈래에 주는 class 가 낱말의 요소에 붙어 있다 */
async function expectTokenHighlighted(container: HTMLElement, editorView: EditorView, text: string, tag: Parameters<typeof highlightingFor>[1][number], kind: string) {
  const expectedClass = highlightingFor(editorView.state, [tag]);
  expect(expectedClass, `편집기의 강조 규칙에 ${kind} 의 색이 없다`).toEqual(expect.any(String));
  await waitFor(() => {
    const classes = tokenElementsOf(container, text).map((element) => element.className);
    expect(classes.some((className) => className.split(" ").some((name) => (expectedClass ?? "").split(" ").includes(name))),
      `"${text}" 가 ${kind} 의 색으로 칠해지지 않았다 — 그 낱말의 요소 class: ${JSON.stringify(classes)}`).toBe(true);
  });
}

const languageNameOf = (editorView: EditorView) => editorView.state.facet(languageFacet)?.name ?? null;
const indentOf = (editorView: EditorView) => editorView.state.facet(indentUnit);

describe("편집기(실제 CodeMirror) — 문제의 언어에 맞춘 강조와 들여쓰기", () => {
  it("python 은 지금 그대로 — Python 강조(def 가 keyword 의 색) · 들여쓰기 네 칸", async () => {
    const { container } = renderEditor({ label: "solution.py", value: PYTHON_TEXT, readOnly: false, onChange: () => {}, language: "python" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBe("python");
    expect(indentOf(editorView)).toBe("    ");
    await expectTokenHighlighted(container, editorView, "def", tags.keyword, "keyword");
  });

  it("javascript 는 JS 강조 — const · function · return 이 keyword 의 색, 글자열이 string 의 색 · 들여쓰기 두 칸", async () => {
    const { container } = renderEditor({ label: "solution.mjs", value: JAVASCRIPT_TEXT, readOnly: false, onChange: () => {}, language: "javascript" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "javascript 문제의 편집기가 JS 문법으로 열리지 않았다").toBe("javascript");
    expect(indentOf(editorView), "javascript 의 들여쓰기는 두 칸").toBe("  ");
    await expectTokenHighlighted(container, editorView, "const", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "function", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "return", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "\"hello\"", tags.string, "string");
  });

  it("typescript 는 TS 강조 — TS 에만 있는 interface 가 keyword 의 색, 타입 표기 number 가 typeName 의 색 · 들여쓰기 두 칸", async () => {
    const { container } = renderEditor({ label: "solution.ts", value: TYPESCRIPT_TEXT, readOnly: false, onChange: () => {}, language: "typescript" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "typescript 문제의 편집기가 TS 문법으로 열리지 않았다(JS 문법이면 interface · 타입 표기를 읽지 못한다)").toBe("typescript");
    expect(indentOf(editorView), "typescript 의 들여쓰기는 두 칸").toBe("  ");
    await expectTokenHighlighted(container, editorView, "interface", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "number", tags.typeName, "typeName");
    await expectTokenHighlighted(container, editorView, "const", tags.keyword, "keyword");
  });

  it("모르는 언어는 강조 없이 오류 없이 연다 — 글은 그대로 보이고 편집도 된다", async () => {
    const consoleError = vi.spyOn(console, "error");
    const onChange = vi.fn();
    const { container } = renderEditor({ label: "main.cob", value: "STOP RUN.\n", readOnly: false, onChange, language: "cobol" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBeNull();
    expect(screen.getByRole("textbox", { name: "main.cob" })).toHaveTextContent("STOP RUN.");
    expect(screen.queryByRole("alert")).toBeNull();
    typeAtEnd(editorView, "// 끝\n");
    expect(onChange).toHaveBeenLastCalledWith("STOP RUN.\n// 끝\n");
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("언어가 바뀌면(다른 문제로 옮김) 강조와 들여쓰기도 바뀐다 — python → typescript → javascript → python", async () => {
    const { container, rerender } = renderEditor({ label: "solution.py", value: PYTHON_TEXT, readOnly: false, onChange: () => {}, language: "python" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBe("python");

    rerender({ label: "solution.ts", value: TYPESCRIPT_TEXT, language: "typescript" });
    expect(languageNameOf(editorView), "python 에서 typescript 문제로 옮겼는데 TS 문법이 아니다").toBe("typescript");
    expect(indentOf(editorView)).toBe("  ");
    await expectTokenHighlighted(container, editorView, "interface", tags.keyword, "keyword");

    rerender({ label: "solution.mjs", value: JAVASCRIPT_TEXT, language: "javascript" });
    expect(languageNameOf(editorView), "typescript 에서 javascript 문제로 옮겼는데 JS 문법이 아니다").toBe("javascript");
    expect(indentOf(editorView)).toBe("  ");
    await expectTokenHighlighted(container, editorView, "function", tags.keyword, "keyword");

    rerender({ label: "solution.py", value: PYTHON_TEXT, language: "python" });
    expect(languageNameOf(editorView)).toBe("python");
    expect(indentOf(editorView), "python 으로 돌아왔는데 들여쓰기가 네 칸이 아니다").toBe("    ");
    await expectTokenHighlighted(container, editorView, "def", tags.keyword, "keyword");
  });

  it("파일 이름이 같아도 언어만 바뀌면 강조가 바뀐다", async () => {
    const { container, rerender } = renderEditor({ label: "solution", value: TYPESCRIPT_TEXT, readOnly: false, onChange: () => {}, language: "javascript" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBe("javascript");
    rerender({ language: "typescript" });
    expect(languageNameOf(editorView), "같은 이름의 파일에서 언어만 바뀌었는데 TS 문법이 아니다").toBe("typescript");
    await expectTokenHighlighted(container, editorView, "interface", tags.keyword, "keyword");
  });
});

// =====================================================================================================
// P7-2b — Java · Kotlin 문제(TESTING-practice.md 8절 "편집기" — 언어)
// java → Java 강조(`@codemirror/lang-java` 의 `java()`) · 네 칸 / kotlin → Kotlin 문법(`@codemirror/legacy-modes/mode/clike` 의 `kotlin` 을
// `StreamLanguage.define` 으로 — 언어 이름 `kotlin`) · 네 칸. Kotlin 만의 낱말(fun · val · var · when · object · is · in)이 keyword 의 색 ·
// raw string(`"""`)이 그 뒤로 번지지 않는다 · 백틱 이름은 같은 줄의 닫는 백틱까지 한 덩이(그 안의 ' · " · 낱말이 글자열 · 키워드를 열지 않는다).
// =====================================================================================================
const JAVA_TEXT = "public class LruCache {\n    private int capacity = 3;\n    // 가장 오래된 것\n    public String name() {\n        if (capacity > 0) return \"lru\";\n        return null;\n    }\n}\n";
/** Kotlin 만의 낱말 · 글자열 템플릿 · 주석 · 수 */
const KOTLIN_TEXT = [
  "object Registry {",
  "    fun describe(x: Any?): String = when (x) {",
  "        is Int -> if (x in 1..10) \"small\" else \"big\"",
  "        else -> \"other $x ${x.hashCode() + 1}\"",
  "    }",
  "    var count = 42 // 가장 오래된 것",
  "}",
  "",
].join("\n");

/** 편집 칸의 `lineNumber` 번째 줄(1부터)에서 강조 class 가 붙은 가장 안쪽 요소들의 글 — 그 갈래(tag)의 class 가 붙은 것만 */
function highlightedTextsOnLine(container: HTMLElement, editorView: EditorView, lineNumber: number, tag: Parameters<typeof highlightingFor>[1][number]): string[] {
  const expectedClasses = (highlightingFor(editorView.state, [tag]) ?? "").split(" ").filter((name) => name !== "");
  if (expectedClasses.length === 0) throw new Error("편집기의 강조 규칙에 그 갈래의 색이 없다");
  const line = container.querySelectorAll(".cm-content .cm-line")[lineNumber - 1];
  if (line === undefined) throw new Error(`${lineNumber} 번째 줄이 그려지지 않았다`);
  return [line, ...line.querySelectorAll("*")]
    .filter((element) => element !== line && element.children.length === 0)
    .filter((element) => element.className.split(" ").some((name) => expectedClasses.includes(name)))
    .map((element) => element.textContent ?? "");
}

/** 그 줄의 낱말들이 그 갈래로 칠해졌는지 — 강조가 붙을 때까지 기다린다 */
async function expectLineHighlights(container: HTMLElement, editorView: EditorView, lineNumber: number, tag: Parameters<typeof highlightingFor>[1][number], kind: string, expected: string[]) {
  await waitFor(() => {
    expect(highlightedTextsOnLine(container, editorView, lineNumber, tag), `${lineNumber} 번째 줄의 ${kind} 의 색이 붙은 낱말`).toEqual(expected);
  });
}

describe("편집기(실제 CodeMirror) — Java 문제의 강조와 들여쓰기", () => {
  it("java 는 Java 강조 — public · class · if · return 이 keyword 의 색, int 가 typeName 의 색, 글자열 · 주석 · 수도 · 들여쓰기 네 칸", async () => {
    const { container } = renderEditor({ label: "lru/LruCache.java", value: JAVA_TEXT, readOnly: false, onChange: () => {}, language: "java" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "java 문제의 편집기가 Java 문법으로 열리지 않았다").toBe("java");
    expect(indentOf(editorView), "java 의 들여쓰기는 네 칸").toBe("    ");
    await expectTokenHighlighted(container, editorView, "public", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "class", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "if", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "return", tags.keyword, "keyword");
    await expectTokenHighlighted(container, editorView, "int", tags.typeName, "typeName");
    await expectTokenHighlighted(container, editorView, "\"lru\"", tags.string, "string");
    await expectTokenHighlighted(container, editorView, "// 가장 오래된 것", tags.comment, "comment");
    await expectTokenHighlighted(container, editorView, "3", tags.number, "number");
  });
});

describe("편집기(실제 CodeMirror) — Kotlin 문제는 Kotlin 문법으로 칠한다", () => {
  it("kotlin 은 Kotlin 문법(언어 이름 kotlin) · 네 칸 — Kotlin 만의 낱말 fun · val · var · when · object · is · in 이 keyword 의 색", async () => {
    const consoleError = vi.spyOn(console, "error");
    const onChange = vi.fn();
    const { container } = renderEditor({ label: "lru/Registry.kt", value: KOTLIN_TEXT, readOnly: false, onChange, language: "kotlin" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "kotlin 문제의 편집기가 Kotlin 문법으로 열리지 않았다").toBe("kotlin");
    expect(indentOf(editorView), "kotlin 의 들여쓰기는 네 칸").toBe("    ");
    await expectLineHighlights(container, editorView, 1, tags.keyword, "keyword", ["object"]);
    await expectLineHighlights(container, editorView, 2, tags.keyword, "keyword", ["fun", "when"]);
    await expectLineHighlights(container, editorView, 3, tags.keyword, "keyword", ["is", "if", "in", "else"]);
    await expectLineHighlights(container, editorView, 6, tags.keyword, "keyword", ["var"]);
    // 글자열 템플릿은 한 덩이의 글자열 · 주석 · 수
    await expectLineHighlights(container, editorView, 4, tags.string, "string", ["\"other $x ${x.hashCode() + 1}\""]);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", ["\"small\"", "\"big\""]);
    await expectLineHighlights(container, editorView, 6, tags.comment, "comment", ["// 가장 오래된 것"]);
    await expectLineHighlights(container, editorView, 6, tags.number, "number", ["42"]);
    // 편집은 그대로 · 오류 · 알림 없음
    expect(screen.queryByRole("alert")).toBeNull();
    typeAtEnd(editorView, "val tail = 1\n");
    expect(onChange).toHaveBeenLastCalledWith(`${KOTLIN_TEXT}val tail = 1\n`);
    await expectLineHighlights(container, editorView, 8, tags.keyword, "keyword", ["val"]);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("raw string(\"\"\")이 번지지 않는다 — 줄 끝에서 닫히는 한 줄 raw string 다음 줄 · 여러 줄 raw string 의 닫는 \"\"\" 뒤가 코드의 색(리뷰 표본 kt-raw)", async () => {
    const rawText = [
      "val s1 = \"\"\"abc\"\"\"",              // 1
      "val a1 = 1 // 첫째 뒤",                  // 2
      "val s2 = \"\"\"{\"a\": 1}\"\"\"",        // 3 — Java 문법은 끝의 """ 를 텍스트 블록의 여는 표시로 읽어 번졌다
      "val a2 = 2 // 둘째 뒤",                  // 4
      "val s4 = \"\"\"He said \"hi\"\"\"\"",    // 5 — 닫는 """ 앞에 " 하나 더
      "val a4 = 4 // 넷째 뒤",                  // 6
      "val s7 = \"\"\"",                        // 7 — 여러 줄
      "    {\"name\": \"lru\"}",                // 8
      "\"\"\".trimIndent()",                    // 9
      "val a7 = 7 // 일곱째 뒤",                // 10
      "",
    ].join("\n");
    const { container } = renderEditor({ label: "lru/Raw.kt", value: rawText, readOnly: false, onChange: () => {}, language: "kotlin" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", ["\"\"\"{\"a\": 1}\"\"\""]);
    await expectLineHighlights(container, editorView, 5, tags.string, "string", ["\"\"\"He said \"hi\"\"\"\""]);
    for (const [lineNumber, number, comment] of [[2, "1", "// 첫째 뒤"], [4, "2", "// 둘째 뒤"], [6, "4", "// 넷째 뒤"], [10, "7", "// 일곱째 뒤"]] as const) {
      await expectLineHighlights(container, editorView, lineNumber, tags.string, "string", []);
      await expectLineHighlights(container, editorView, lineNumber, tags.keyword, "keyword", ["val"]);
      await expectLineHighlights(container, editorView, lineNumber, tags.number, "number", [number]);
      await expectLineHighlights(container, editorView, lineNumber, tags.comment, "comment", [comment]);
    }
    // 여러 줄 raw string 은 안쪽이 글자열 · 닫는 """ 뒤(.trimIndent())는 글자열이 아니다
    await expectLineHighlights(container, editorView, 8, tags.string, "string", ["{\"name\": \"lru\"}"]);
    await expectLineHighlights(container, editorView, 9, tags.string, "string", ["\"\"\""]);
  });

  it("백틱 이름은 같은 줄의 닫는 백틱까지 한 덩이 — 그 안의 ' · \" · 낱말이 글자열 · 키워드를 열지 않고, 다음 줄의 코드 · 주석이 제 색이다(리뷰 표본 kt-tricky)", async () => {
    const tickText = [
      "class LruCacheTest {",                                                   // 1
      "    @Test",                                                              // 2
      "    fun `it's empty when new`() {",                                      // 3 — ' 가 문자 리터럴을 열어 파일 끝까지 번졌다(감싸지 않은 legacy kotlin)
      "        val after = 1 // 따옴표 뒤",                                      // 4
      "    }",                                                                  // 5
      "    @Test",                                                              // 6
      "    fun `returns \"none\" for a miss`() = assertEquals(\"none\", lookup())", // 7
      "    val tail = \"end\" // 끝",                                            // 8
      "}",                                                                      // 9
      "",
    ].join("\n");
    const { container } = renderEditor({ label: "lru/LruCacheTest.kt", value: tickText, readOnly: false, onChange: () => {}, language: "kotlin" });
    const editorView = await editorViewOf(container);
    // 이름 안의 ' · when 이 글자열 · keyword 로 칠해지지 않는다 — keyword 는 fun 하나
    await expectLineHighlights(container, editorView, 3, tags.keyword, "keyword", ["fun"]);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", []);
    // 다음 줄은 제 색
    await expectLineHighlights(container, editorView, 4, tags.keyword, "keyword", ["val"]);
    await expectLineHighlights(container, editorView, 4, tags.number, "number", ["1"]);
    await expectLineHighlights(container, editorView, 4, tags.comment, "comment", ["// 따옴표 뒤"]);
    // 이름 안의 "none" · for 는 글자열 · keyword 가 아니다 — 글자열은 assertEquals 의 인자 하나
    await expectLineHighlights(container, editorView, 7, tags.keyword, "keyword", ["fun"]);
    await expectLineHighlights(container, editorView, 7, tags.string, "string", ["\"none\""]);
    await expectLineHighlights(container, editorView, 8, tags.keyword, "keyword", ["val"]);
    await expectLineHighlights(container, editorView, 8, tags.string, "string", ["\"end\""]);
    await expectLineHighlights(container, editorView, 8, tags.comment, "comment", ["// 끝"]);
    // 이름의 글은 그대로 보인다
    expect(screen.getByRole("textbox", { name: "lru/LruCacheTest.kt" })).toHaveTextContent("fun `it's empty when new`() {");
  });

  it("닫는 백틱이 없는 줄(타이핑 중)은 그 줄 끝에서 끝난다 — 다음 줄로 번지지 않는다", async () => {
    const typingText = "    fun `it's still typing\n    val next = 2 // 다음 줄\n";
    const { container } = renderEditor({ label: "lru/Typing.kt", value: typingText, readOnly: false, onChange: () => {}, language: "kotlin" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 1, tags.string, "string", []);
    await expectLineHighlights(container, editorView, 2, tags.keyword, "keyword", ["val"]);
    await expectLineHighlights(container, editorView, 2, tags.number, "number", ["2"]);
    await expectLineHighlights(container, editorView, 2, tags.comment, "comment", ["// 다음 줄"]);
  });

  it("글자열 · 주석 안의 백틱은 이름이 아니다 — 여러 줄 raw string · 블록 주석의 줄이 백틱으로 시작해도 그 줄은 글자열 · 주석의 색", async () => {
    const insideText = [
      "val s = \"\"\"",     // 1
      "`it's` inside",      // 2 — raw string 안
      "\"\"\"",             // 3
      "/*",                 // 4
      "`don't` here",       // 5 — 블록 주석 안
      "*/",                 // 6
      "val z = 3 // 뒤",    // 7
      "",
    ].join("\n");
    const { container } = renderEditor({ label: "lru/Inside.kt", value: insideText, readOnly: false, onChange: () => {}, language: "kotlin" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 2, tags.string, "string", ["`it's` inside"]);
    await expectLineHighlights(container, editorView, 5, tags.comment, "comment", ["`don't` here"]);
    await expectLineHighlights(container, editorView, 7, tags.keyword, "keyword", ["val"]);
    await expectLineHighlights(container, editorView, 7, tags.comment, "comment", ["// 뒤"]);
  });

  it("Enter 의 들여쓰기는 네 칸 단위 — { 뒤 네 칸 · 안쪽의 { 뒤 여덟 칸", async () => {
    const { container } = renderEditor({ label: "lru/Indent.kt", value: "fun main() {", readOnly: false, onChange: () => {}, language: "kotlin" });
    const editorView = await editorViewOf(container);
    editorView.dispatch({ selection: { anchor: editorView.state.doc.length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "{ 뒤 Enter 의 들여쓰기가 네 칸이 아니다").toBe("fun main() {\n    ");

    editorView.dispatch({ changes: { from: editorView.state.doc.length, insert: "if (ready) {" }, selection: { anchor: editorView.state.doc.length + "if (ready) {".length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "안쪽의 { 뒤 Enter 의 들여쓰기가 여덟 칸이 아니다").toBe("fun main() {\n    if (ready) {\n        ");
  });
});

// =====================================================================================================
// Go 문제(TESTING-practice.md 8절 "편집기" — 언어)
// go → Go 문법(`@codemirror/legacy-modes/mode/go` 의 `go` 를 `StreamLanguage.define` 으로 — 언어 이름 `go`) · 들여쓰기는 탭.
// 여러 줄 백틱 글자열과 따옴표 rune(`'"'` · `'\''`) 뒤로 글자열의 색이 번지지 않는다 · 점 하나(`cache.Get`)는 수의 색이 아니다.
// =====================================================================================================
const GO_TEXT = [
  "package lru",                              // 1
  "",                                         // 2
  "func (cache *Cache) Peek(key string) bool {", // 3
  "\tnode, found := cache.index[key] // 찾기",  // 4
  "\tif !found || cache.Ratio() < 1.5 {",      // 5
  "\t\treturn cache.Missing(\"none\", .5)",     // 6
  "\t}",                                      // 7
  "\treturn node != nil",                     // 8
  "}",                                        // 9
  "",
].join("\n");

describe("편집기(실제 CodeMirror) — Go 문제는 Go 문법으로 칠한다", () => {
  it("go 는 Go 문법(언어 이름 go) · 들여쓰기 탭 — package · func · if · return 이 keyword 의 색, 글자열 · 주석도", async () => {
    const consoleError = vi.spyOn(console, "error");
    const onChange = vi.fn();
    const { container } = renderEditor({ label: "cache.go", value: GO_TEXT, readOnly: false, onChange, language: "go" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "go 문제의 편집기가 Go 문법으로 열리지 않았다").toBe("go");
    expect(indentOf(editorView), "go 의 들여쓰기는 탭").toBe("\t");
    await expectLineHighlights(container, editorView, 1, tags.keyword, "keyword", ["package"]);
    // 내장 타입 string · bool 은 keyword 의 색(문법이 그렇게 읽는다)
    await expectLineHighlights(container, editorView, 3, tags.keyword, "keyword", ["func", "string", "bool"]);
    await expectLineHighlights(container, editorView, 5, tags.keyword, "keyword", ["if"]);
    await expectLineHighlights(container, editorView, 6, tags.keyword, "keyword", ["return"]);
    await expectLineHighlights(container, editorView, 6, tags.string, "string", ["\"none\""]);
    await expectLineHighlights(container, editorView, 4, tags.comment, "comment", ["// 찾기"]);
    expect(screen.queryByRole("alert")).toBeNull();
    typeAtEnd(editorView, "var tail = 1\n");
    expect(onChange).toHaveBeenLastCalledWith(`${GO_TEXT}var tail = 1\n`);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("점 하나는 수의 색이 아니다 — cache.index · cache.Ratio 의 점은 칠하지 않고, 1.5 · .5 는 수의 색 그대로", async () => {
    const { container } = renderEditor({ label: "cache.go", value: GO_TEXT, readOnly: false, onChange: () => {}, language: "go" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 5, tags.number, "number", ["1.5"]);
    await expectLineHighlights(container, editorView, 6, tags.number, "number", [".5"]);
    await expectLineHighlights(container, editorView, 4, tags.number, "number", []);
  });

  it("글자열이 번지지 않는다 — 여러 줄 백틱 글자열 · 따옴표가 든 rune 다음의 코드가 제 색", async () => {
    const stringText = [
      "var query = `select 'x'",     // 1 — 여러 줄 백틱
      "  \"unclosed return",         // 2 — 안쪽
      "` + suffix",                  // 3
      "var first = 1 // 첫째 뒤",     // 4
      "var quote = '\"'",            // 5
      "var second = 2 // 둘째 뒤",    // 6
      "var tick = '\\''",            // 7
      "var third = 3 // 셋째 뒤",     // 8
      "",
    ].join("\n");
    const { container } = renderEditor({ label: "strings.go", value: stringText, readOnly: false, onChange: () => {}, language: "go" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 1, tags.string, "string", ["`select 'x'"]);
    await expectLineHighlights(container, editorView, 2, tags.keyword, "keyword", []);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", ["`"]);
    await expectLineHighlights(container, editorView, 5, tags.string, "string", ["'\"'"]);
    await expectLineHighlights(container, editorView, 7, tags.string, "string", ["'\\''"]);
    for (const [lineNumber, number, comment] of [[4, "1", "// 첫째 뒤"], [6, "2", "// 둘째 뒤"], [8, "3", "// 셋째 뒤"]] as const) {
      await expectLineHighlights(container, editorView, lineNumber, tags.string, "string", []);
      await expectLineHighlights(container, editorView, lineNumber, tags.keyword, "keyword", ["var"]);
      await expectLineHighlights(container, editorView, lineNumber, tags.number, "number", [number]);
      await expectLineHighlights(container, editorView, lineNumber, tags.comment, "comment", [comment]);
    }
  });

  it("Enter 의 들여쓰기는 탭 단위 — { 뒤 탭 하나 · 안쪽의 { 뒤 탭 둘", async () => {
    const { container } = renderEditor({ label: "main.go", value: "func main() {", readOnly: false, onChange: () => {}, language: "go" });
    const editorView = await editorViewOf(container);
    editorView.dispatch({ selection: { anchor: editorView.state.doc.length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "{ 뒤 Enter 의 들여쓰기가 탭 하나가 아니다").toBe("func main() {\n\t");

    editorView.dispatch({ changes: { from: editorView.state.doc.length, insert: "if ready {" }, selection: { anchor: editorView.state.doc.length + "if ready {".length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "안쪽의 { 뒤 Enter 의 들여쓰기가 탭 둘이 아니다").toBe("func main() {\n\tif ready {\n\t\t");
  });
});

// =====================================================================================================
// Rust 문제(TESTING-practice.md 8절 "편집기" — 언어)
// rust → Rust 문법(`@codemirror/legacy-modes/mode/rust` 의 `rust` 를 `StreamLanguage.define` 으로 — 언어 이름 `rust`) · 네 칸.
// 수명(`'a`) · 문자(`'"'` · `'\''`) · 여러 줄 날 문자열 뒤로 글자열의 색이 번지지 않는다 · 범위 `1..10` 의 점은 수의 색이 아니다.
// =====================================================================================================
const RUST_TEXT = [
  "use std::collections::HashMap;",                    // 1
  "",                                                  // 2
  "impl<'a> Reader<'a> {",                             // 3
  "    pub fn peek(&'a self, slot: usize) -> usize {", // 4
  "        for index in 1..10 { // 훑기",               // 5
  "            let label = \"none\";",                 // 6
  "            let limit = 50_000.5;",                 // 7
  "        }",                                         // 8
  "    }",                                             // 9
  "}",                                                 // 10
  "",
].join("\n");

describe("편집기(실제 CodeMirror) — Rust 문제는 Rust 문법으로 칠한다", () => {
  it("rust 는 Rust 문법(언어 이름 rust) · 네 칸 — use · impl · pub · fn · for · in · let 이 keyword 의 색, 글자열 · 주석 · 수도", async () => {
    const consoleError = vi.spyOn(console, "error");
    const onChange = vi.fn();
    const { container } = renderEditor({ label: "src/cache.rs", value: RUST_TEXT, readOnly: false, onChange, language: "rust" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView), "rust 문제의 편집기가 Rust 문법으로 열리지 않았다").toBe("rust");
    expect(indentOf(editorView), "rust 의 들여쓰기는 네 칸").toBe("    ");
    await expectLineHighlights(container, editorView, 1, tags.keyword, "keyword", ["use"]);
    // 수명 'a 가 문자를 열지 않는다 — 그 줄에 글자열의 색이 없다
    await expectLineHighlights(container, editorView, 3, tags.keyword, "keyword", ["impl"]);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", []);
    await expectLineHighlights(container, editorView, 4, tags.keyword, "keyword", ["pub", "fn", "self"]);
    await expectLineHighlights(container, editorView, 4, tags.string, "string", []);
    await expectLineHighlights(container, editorView, 5, tags.keyword, "keyword", ["for", "in"]);
    await expectLineHighlights(container, editorView, 5, tags.number, "number", ["1", "10"]);
    await expectLineHighlights(container, editorView, 5, tags.comment, "comment", ["// 훑기"]);
    await expectLineHighlights(container, editorView, 6, tags.string, "string", ["\"none\""]);
    await expectLineHighlights(container, editorView, 7, tags.number, "number", ["50_000.5"]);
    expect(screen.queryByRole("alert")).toBeNull();
    typeAtEnd(editorView, "const TAIL: usize = 1;\n");
    expect(onChange).toHaveBeenLastCalledWith(`${RUST_TEXT}const TAIL: usize = 1;\n`);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("글자열이 번지지 않는다 — 따옴표가 든 문자 · 여러 줄 날 문자열 다음의 코드가 제 색", async () => {
    const stringText = [
      "let quote = '\"';",             // 1
      "let first = 1; // 첫째 뒤",      // 2
      "let tick = '\\'';",             // 3
      "let second = 2; // 둘째 뒤",     // 4
      "let raw = r#\"{\"a\": 1}",      // 5 — 여러 줄 날 문자열
      "  let inside \"quoted\"",       // 6 — 안쪽
      "\"#;",                          // 7
      "let third = 3; // 셋째 뒤",      // 8
      "",
    ].join("\n");
    const { container } = renderEditor({ label: "src/strings.rs", value: stringText, readOnly: false, onChange: () => {}, language: "rust" });
    const editorView = await editorViewOf(container);
    await expectLineHighlights(container, editorView, 1, tags.string, "string", ["'\"'"]);
    await expectLineHighlights(container, editorView, 3, tags.string, "string", ["'\\''"]);
    await expectLineHighlights(container, editorView, 6, tags.keyword, "keyword", []);
    for (const [lineNumber, number, comment] of [[2, "1", "// 첫째 뒤"], [4, "2", "// 둘째 뒤"], [8, "3", "// 셋째 뒤"]] as const) {
      await expectLineHighlights(container, editorView, lineNumber, tags.string, "string", []);
      await expectLineHighlights(container, editorView, lineNumber, tags.keyword, "keyword", ["let"]);
      await expectLineHighlights(container, editorView, lineNumber, tags.number, "number", [number]);
      await expectLineHighlights(container, editorView, lineNumber, tags.comment, "comment", [comment]);
    }
  });

  it("Enter 의 들여쓰기는 네 칸 단위 — { 뒤 네 칸 · 안쪽의 { 뒤 여덟 칸", async () => {
    const { container } = renderEditor({ label: "src/lib.rs", value: "fn main() {", readOnly: false, onChange: () => {}, language: "rust" });
    const editorView = await editorViewOf(container);
    editorView.dispatch({ selection: { anchor: editorView.state.doc.length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "{ 뒤 Enter 의 들여쓰기가 네 칸이 아니다").toBe("fn main() {\n    ");

    editorView.dispatch({ changes: { from: editorView.state.doc.length, insert: "if ready {" }, selection: { anchor: editorView.state.doc.length + "if ready {".length } });
    insertNewlineAndIndent(editorView);
    expect(textOf(editorView), "안쪽의 { 뒤 Enter 의 들여쓰기가 여덟 칸이 아니다").toBe("fn main() {\n    if ready {\n        ");
  });
});

describe("편집기(실제 CodeMirror) — 언어가 바뀌면 강조와 들여쓰기도 바뀐다(Java · Kotlin · Go · Rust 포함)", () => {
  it("python → java → typescript → kotlin → go → rust → javascript", async () => {
    const { container, rerender } = renderEditor({ label: "solution.py", value: PYTHON_TEXT, readOnly: false, onChange: () => {}, language: "python" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBe("python");

    rerender({ label: "lru/LruCache.java", value: JAVA_TEXT, language: "java" });
    expect(languageNameOf(editorView), "python 에서 java 문제로 옮겼는데 Java 문법이 아니다").toBe("java");
    expect(indentOf(editorView)).toBe("    ");
    await expectTokenHighlighted(container, editorView, "public", tags.keyword, "keyword");

    rerender({ label: "solution.ts", value: TYPESCRIPT_TEXT, language: "typescript" });
    expect(languageNameOf(editorView), "java 에서 typescript 문제로 옮겼는데 TS 문법이 아니다").toBe("typescript");
    expect(indentOf(editorView), "typescript 로 옮겼는데 들여쓰기가 두 칸이 아니다").toBe("  ");

    rerender({ label: "lru/Registry.kt", value: KOTLIN_TEXT, language: "kotlin" });
    expect(languageNameOf(editorView), "typescript 에서 kotlin 문제로 옮겼는데 Kotlin 문법이 아니다").toBe("kotlin");
    expect(indentOf(editorView), "kotlin 으로 옮겼는데 들여쓰기가 네 칸이 아니다").toBe("    ");
    await expectLineHighlights(container, editorView, 2, tags.keyword, "keyword", ["fun", "when"]);

    rerender({ label: "cache.go", value: GO_TEXT, language: "go" });
    expect(languageNameOf(editorView), "kotlin 에서 go 문제로 옮겼는데 Go 문법이 아니다").toBe("go");
    expect(indentOf(editorView), "go 로 옮겼는데 들여쓰기가 탭이 아니다").toBe("\t");
    await expectLineHighlights(container, editorView, 1, tags.keyword, "keyword", ["package"]);

    rerender({ label: "src/cache.rs", value: RUST_TEXT, language: "rust" });
    expect(languageNameOf(editorView), "go 에서 rust 문제로 옮겼는데 Rust 문법이 아니다").toBe("rust");
    expect(indentOf(editorView), "go 의 탭 들여쓰기가 rust 로 샜다").toBe("    ");
    await expectLineHighlights(container, editorView, 1, tags.keyword, "keyword", ["use"]);

    rerender({ label: "solution.mjs", value: JAVASCRIPT_TEXT, language: "javascript" });
    expect(languageNameOf(editorView), "rust 에서 javascript 문제로 옮겼는데 JS 문법이 아니다").toBe("javascript");
    expect(indentOf(editorView), "rust 의 네 칸 들여쓰기가 javascript 로 샜다").toBe("  ");
  });

  it("파일 이름이 같아도 언어만 바뀌면 강조가 바뀐다 — javascript → java → kotlin", async () => {
    const { container, rerender } = renderEditor({ label: "Main", value: JAVA_TEXT, readOnly: false, onChange: () => {}, language: "javascript" });
    const editorView = await editorViewOf(container);
    expect(languageNameOf(editorView)).toBe("javascript");
    rerender({ language: "java" });
    expect(languageNameOf(editorView), "같은 이름의 파일에서 언어만 바뀌었는데 Java 문법이 아니다").toBe("java");
    expect(indentOf(editorView)).toBe("    ");
    await expectTokenHighlighted(container, editorView, "int", tags.typeName, "typeName");
    rerender({ value: KOTLIN_TEXT, language: "kotlin" });
    expect(languageNameOf(editorView), "같은 이름의 파일에서 java 에서 kotlin 으로 바뀌었는데 Kotlin 문법이 아니다").toBe("kotlin");
    await expectLineHighlights(container, editorView, 6, tags.keyword, "keyword", ["var"]);
  });
});

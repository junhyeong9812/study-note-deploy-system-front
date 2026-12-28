/** CodeMirror 6 를 부르는 한 곳 — 모듈은 모두 여기서 동적 import 한다. 그래서 CodeMirror 는 작업 화면이 편집기를 그릴 때만
 *  받는 따로 된 덩이에 들고, 주제 화면 · 다른 화면의 묶음에는 들지 않는다. 돌려주는 꼴(`PracticeEditorKit`)은 `CodeEditor` 만 쓴다. */
import type { StreamParser, StringStream } from "@codemirror/language";
import type { EditorState as EditorStateValue, StateEffect } from "@codemirror/state";

export interface PracticeEditorOptions {
  value: string;
  readOnly: boolean;
  language: string;
  /** 편집 칸의 접근성 이름 — 연 파일의 경로 */
  label: string;
  /** 편집 가능할 때 편집 칸을 설명하는 글의 id(키보드로 나가는 법) — 읽기 전용이면 잇지 않는다 */
  describedBy: string;
  /** 파일이 지워지거나 이름이 바뀌거나 묶음이 통째로 바뀔 때마다 다른 값 — 경로가 같아도 앞의 파일이 아닐 수 있어 떠난 파일의 것을 버린다 */
  bundleVersion: number;
  /** 묶음이 통째로 바뀔 때마다 다른 값 — 연 파일의 경로와 글이 그대로여도 이력을 새로 시작한다 */
  wholeBundleVersion: number;
  /** 사람이 고친 글(이 위에서 `update` 로 바꾼 글은 알리지 않는다) */
  onChange: (value: string) => void;
}

export interface PracticeEditor {
  /** 받은 값에 맞춘다 — 같은 파일이면 글만 바꾸고, 이름(연 파일)이 바뀌면 그 파일을 떠날 때의 커서 · 선택 · 이력 · 스크롤로 연다.
   *  처음 여는 파일이거나 떠난 사이 글이나 묶음(`bundleVersion`)이 밖에서 바뀌었으면 새로(이력 없이 맨 위부터) */
  update(options: Omit<PracticeEditorOptions, "onChange" | "describedBy">): void;
  destroy(): void;
}

export interface PracticeEditorKit {
  createEditor(parent: HTMLElement, options: PracticeEditorOptions): PracticeEditor;
}

let loading: Promise<PracticeEditorKit> | null = null;

/** 한 번만 받는다 — 거절되면(덩이를 받지 못함) 다음 부름에서 다시 받게 쥐지 않는다 */
export function loadCodeMirror(): Promise<PracticeEditorKit> {
  loading ??= buildKit().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function buildKit(): Promise<PracticeEditorKit> {
  const [
    { EditorState, Compartment, Annotation },
    { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection },
    { HighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching, indentUnit, StreamLanguage },
    { defaultKeymap, history, historyKeymap, indentWithTab },
    { python },
    { javascript },
    { java },
    { kotlin },
    { go },
    { rust },
    { tags },
  ] = await Promise.all([
    import("@codemirror/state"), import("@codemirror/view"), import("@codemirror/language"),
    import("@codemirror/commands"), import("@codemirror/lang-python"), import("@codemirror/lang-javascript"),
    // legacy-modes 는 mode/clike(Kotlin) · mode/go · mode/rust 만 — 다른 언어의 문법이 덩이에 들지 않게
    import("@codemirror/lang-java"), import("@codemirror/legacy-modes/mode/clike"), import("@codemirror/legacy-modes/mode/go"),
    import("@codemirror/legacy-modes/mode/rust"), import("@lezer/highlight"),
  ]);

  /** legacy 의 kotlin 문법을 감싼다 — 그 문법은 백틱을 따로 읽지 않아 이름(``fun `it's empty`()``) 안의 `'` 가 문자 리터럴을 열고
   *  파일 끝까지 번진다. 기본 상태(글자열 · 주석의 안이 아닐 때)에서 다음 글이 백틱이면 같은 줄의 닫는 백틱(없으면 줄 끝)까지를
   *  이름 한 덩이로 읽는다. 문법의 `tokenize` 칸에 그 읽기를 걸고 문법의 `token` 에 넘기므로 줄 시작 · 들여쓰기 · 정의 이름의 처리는 문법 그대로 돈다 */
  type KotlinState = { tokenize: ((stream: StringStream, state: KotlinState) => string | null) | null };
  const kotlinGrammar = kotlin as StreamParser<KotlinState>;
  const backtickName = (stream: StringStream, state: KotlinState) => {
    stream.next();
    if (stream.skipTo("`")) stream.next();
    else stream.skipToEnd();
    state.tokenize = null;
    return "variable";
  };
  const kotlinWithBacktickNames: StreamParser<KotlinState> = {
    ...kotlinGrammar,
    token(stream, state) {
      if (state.tokenize === null && stream.match(/^\s*`/, false)) state.tokenize = backtickName;
      return kotlinGrammar.token(stream, state);
    },
  };
  const kotlinLanguage = StreamLanguage.define(kotlinWithBacktickNames);

  /** legacy 의 go 문법을 감싼다 — 그 문법은 점 하나(`cache.Get` 의 `.`)도 수로 읽어 수의 색으로 칠한다. 수로 읽은 것이 점 하나뿐이면
   *  갈래를 없앤다(`1.5` · `.5` 는 그대로 수) */
  const goGrammar = go as StreamParser<unknown>;
  const goLanguage = StreamLanguage.define({
    ...goGrammar,
    token(stream, state) {
      const kind = goGrammar.token(stream, state);
      return kind === "number" && stream.current() === "." ? null : kind;
    },
  });

  // Rust 는 스트림 문법 그대로 — 편집기를 만들 때마다가 아니라 여기서 한 번만 정의한다
  const rustLanguage = StreamLanguage.define(rust);

  // 색은 CSS 변수로만 — 사이트의 밝은/어두운 테마(globals.css 의 변수 · CodeEditor.module.css 의 강조색)를 그대로 따른다
  const theme = EditorView.theme({
    "&": { height: "100%", color: "var(--fg)", backgroundColor: "var(--bg)", fontSize: "var(--text-sm)" },
    "&.cm-focused": { outline: "3px solid var(--now-ring)", outlineOffset: "-3px" },
    ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "22px" },
    ".cm-content": { caretColor: "var(--fg)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      { backgroundColor: "color-mix(in srgb, var(--edge) 35%, transparent)" },
    ".cm-gutters": { backgroundColor: "var(--bg)", color: "var(--muted)", border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "40px", padding: "0 10px 0 0" },
    ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--band) 70%, transparent)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--band)", color: "var(--fg)" },
    ".cm-matchingBracket": { backgroundColor: "var(--band)", outline: "1px solid var(--fg)" },
  });
  const highlight = HighlightStyle.define([
    { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.definitionKeyword, tags.moduleKeyword], color: "var(--code-keyword)" },
    { tag: [tags.string, tags.special(tags.string)], color: "var(--code-string)" },
    { tag: tags.comment, color: "var(--code-comment)" },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--code-number)" },
    { tag: [tags.function(tags.definition(tags.variableName)), tags.function(tags.variableName)], color: "var(--code-function)" },
    { tag: [tags.className, tags.definition(tags.className), tags.typeName], color: "var(--code-type)" },
    { tag: [tags.self, tags.special(tags.variableName)], color: "var(--code-number)" },
  ]);

  /** 문제의 언어에 맞춘 강조와 들여쓰기 — Python · Java · Kotlin · Rust 는 네 칸, JavaScript · TypeScript 는 두 칸, Go 는 탭.
   *  단순화: 강조는 python · javascript · typescript · java · kotlin · go · rust 만, 다른 언어는 강조 없이 연다(언어를 더할 때 여기에 더한다).
   *  kotlin 은 CodeMirror 에 공식 Kotlin 묶음이 없어 legacy-modes 의 스트림 문법(줄을 앞에서부터 낱말 단위로 읽는다)을 위의 감싼 꼴로 쓴다.
   *  단순화: 스트림 방식이라 줄 안에서 어긋난다 — 범위 `1..10` 이 `1` 과 `.10` 으로 갈라지고(둘 다 수의 색) · `get` 은 함수 이름일 때도
   *  keyword 의 색 · 문법의 내장 목록에 없는 타입 이름(`Iterable` · 직접 만든 클래스)은 변수의 색 · 중위 함수 `until` · `downTo` · `step` · `to` 는
   *  변수의 색. 그 줄 안에서만이고 번지지는 않는다. 읽기를 해치면 다시 본다.
   *  go 도 이미 있는 legacy-modes 의 스트림 문법을 위의 감싼 꼴로 쓴다(의존성을 더하지 않는다).
   *  단순화: 내장 타입(`string` · `int` · `error`)은 keyword 의 색이고 직접 만든 타입은 글의 기본 색 · 내장 함수(`len` · `append` · `panic`)는
   *  `true` · `nil` 과 같은 수의 색 · 밑줄 든 수(`50_000`)는 밑줄 앞(`50`)만 수의 색. 읽기를 해치면 다시 본다.
   *  rust 도 legacy-modes 의 스트림 문법이다 — 수명(`'a`) · 문자(`'"'`) · 흔한 꼴의 날 문자열(`r#"…"#`) 뒤로 번지지 않아 감싸지 않고 그대로 쓴다.
   *  단순화: `&mut` 의 `mut` 와 직접 만든 타입 · 매크로 이름은 글의 기본 색 · 겹친 묶음 주석(안에 다시 연 것)은 안쪽이 닫힐 때 끝난 것으로 읽는다 ·
   *  문자 `'\\'` 바로 뒤에 빈칸 없이 `,'"'` 가 오면 글자열이 열려 번진다(rustfmt 는 쉼표 뒤를 띄운다) ·
   *  `#` 를 둘 이상 쓴 날 문자열은 첫 `"#` 에서 끝난 것으로 읽어, 안에 `"#` 가 있으면(`r##"a"# b"##`) 글자열이 다시 열려 다음 줄로 번진다 ·
   *  속성은 그 줄의 마지막 `]` 까지 속성으로 읽어, 한 줄에 이어 쓴 코드(`#[inline] fn f(x: &[u8])`)는 `u8]` 까지 색이 없다(그 줄 안에서만).
   *  읽기를 해치면 다시 본다 */
  const languageOf = (language: string) => {
    if (language === "python") return [python(), indentUnit.of("    ")];
    if (language === "javascript") return [javascript(), indentUnit.of("  ")];
    if (language === "typescript") return [javascript({ typescript: true }), indentUnit.of("  ")];
    if (language === "java") return [java(), indentUnit.of("    ")];
    if (language === "kotlin") return [kotlinLanguage, indentUnit.of("    ")];
    if (language === "go") return [goLanguage, indentUnit.of("\t")];
    if (language === "rust") return [rustLanguage, indentUnit.of("    ")];
    return [];
  };

  /** 쪽도 스크롤되는 낮은 창 — 화면 아래에 붙은 막대(css 의 `scroll-padding-bottom`)가 편집기를 덮고 있으면 커서를 그 위에 둔다 */
  const cursorAboveDock = EditorView.scrollMargins.of((view) => {
    const covered = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
    const overlap = view.scrollDOM.getBoundingClientRect().bottom - (window.innerHeight - covered);
    // 덮인 만큼만 — 더 비우면 코드 칸이 낮을 때 커서가 칸의 위로 밀려난다
    return covered > 0 && overlap > 0 ? { bottom: Math.min(covered, overlap) } : null;
  });

  return {
    createEditor(parent, options) {
      /** 이 위에서 넣은 글 — 사람이 고친 것으로 알리지 않는다 */
      const fromProps = Annotation.define<boolean>();
      const readOnlyCompartment = new Compartment();
      /** 되돌리기 이력 — 밖에서 준 값으로 글이 바뀌면 빼었다 다시 넣어 이력을 거기서 끊는다 */
      const historyCompartment = new Compartment();
      // 읽기 전용과 함께 바뀌는 것 — 편집 가능할 때만 나가는 법의 글을 편집 칸에 잇는다
      const readOnlyOf = (readOnly: boolean) => [
        EditorState.readOnly.of(readOnly),
        readOnly ? [] : EditorView.contentAttributes.of({ "aria-describedby": options.describedBy }),
      ];
      let bundleVersion = options.bundleVersion;
      let wholeBundleVersion = options.wholeBundleVersion;
      let current = { label: options.label, language: options.language, readOnly: options.readOnly };

      const stateOf = (value: string, readOnly: boolean, label: string, language: string) => EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(),
          historyCompartment.of(history()), indentOnInput(), bracketMatching(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          languageOf(language), cursorAboveDock,
          syntaxHighlighting(highlight), theme,
          readOnlyCompartment.of(readOnlyOf(readOnly)), EditorView.contentAttributes.of({ "aria-label": label }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged || update.transactions.some((transaction) => transaction.annotation(fromProps))) return;
            options.onChange(update.state.doc.toString());
          }),
        ],
      });

      /** 떠난 파일마다 두고 온 것 — 이 편집기가 사는 동안만 */
      const left = new Map<string, { state: EditorStateValue; language: string; scroll: StateEffect<unknown> }>();

      const view = new EditorView({ parent, state: stateOf(options.value, options.readOnly, options.label, options.language) });
      return {
        update({ value, readOnly, label, language, bundleVersion: nextBundleVersion, wholeBundleVersion: nextWholeBundleVersion }) {
          const sameBundle = nextBundleVersion === bundleVersion;
          bundleVersion = nextBundleVersion;
          const sameWholeBundle = nextWholeBundleVersion === wholeBundleVersion;
          wholeBundleVersion = nextWholeBundleVersion;
          if (!sameBundle) left.clear();
          if (label !== current.label || language !== current.language) {
            // 묶음이 바뀌며 떠나는 파일은 지워졌거나 이름이 바뀌었거나 다른 묶음의 것이다 — 두고 가지 않는다
            if (sameBundle) left.set(current.label, { state: view.state, language: current.language, scroll: view.scrollSnapshot() });
            const kept = left.get(label);
            current = { label, language, readOnly };
            if (kept !== undefined && kept.language === language && kept.state.doc.toString() === value) {
              view.setState(kept.state);
              view.dispatch({ effects: [readOnlyCompartment.reconfigure(readOnlyOf(readOnly)), kept.scroll] });
              return;
            }
            view.setState(stateOf(value, readOnly, label, language));
            // 처음 여는 파일은 맨 위 · 맨 왼쪽부터 — setState 는 앞 파일의 스크롤 자리를 그대로 둔다
            view.scrollDOM.scrollTo({ top: 0, left: 0 });
            return;
          }
          if (readOnly !== current.readOnly) {
            current = { ...current, readOnly };
            view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyOf(readOnly)) });
          }
          // 받은 글과 다르면 받은 글로 — 묶음이 받지 않은 편집(256KB 넘음 등)을 되돌리고, 되돌리기 · 다른 묶음으로 바뀐 글을 넣는다.
          // 되돌리기 이력은 거기서 끊는다 — 앞의 사람의 편집이 밖의 값 속에 (전체든 조각이든) 되살아나지 않게.
          // 이력만 빼었다 다시 넣으므로 읽기 전용 · 나가는 법의 글 · 알림 · 스크롤 · 포커스는 뷰에 그대로 남는다.
          // 같은 값이면 아무것도 하지 않는다 — 사람이 칠 때마다 위가 같은 값을 다시 내려 준다.
          // 같은 앞뒤는 두고 다른 가운데만 간다 — 커서 · 선택이 그 앞뒤를 따라 새 글 안의 제자리에 남는다
          const text = view.state.doc.toString();
          // 묶음이 통째로 바뀌었으면 글이 같아도 끊는다 — 앞 묶음에서 친 글이 되돌리기로 나오지 않게
          if (text !== value || !sameWholeBundle) {
            const shorterLength = Math.min(text.length, value.length);
            let sameStart = 0;
            while (sameStart < shorterLength && text[sameStart] === value[sameStart]) sameStart++;
            let sameEnd = 0;
            while (sameEnd < shorterLength - sameStart && text[text.length - 1 - sameEnd] === value[value.length - 1 - sameEnd]) sameEnd++;
            view.dispatch({
              changes: { from: sameStart, to: text.length - sameEnd, insert: value.slice(sameStart, value.length - sameEnd) },
              annotations: fromProps.of(true),
              effects: historyCompartment.reconfigure([]),
            });
            view.dispatch({ effects: historyCompartment.reconfigure(history()) });
          }
        },
        destroy() { view.destroy(); },
      };
    },
  };
}

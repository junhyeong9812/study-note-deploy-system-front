// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { isolateHistory, undo } from "@codemirror/commands";
import {
  PROBLEM_PATH, ok, ownerYes, practiceRoutes, problemData, submissionDetail, submissionSummary, type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";
import PracticeWorkspace from "./PracticeWorkspace";

/*
 * 작업 화면과 실제 CodeMirror — 떠난 파일의 되돌리기 이력은 그 파일의 것이다.
 * 다른 파일에 다녀오면 남고, 파일을 지우거나 이름을 바꾸거나 묶음이 통째로 바뀌면 버린다: 경로와 글이 같아도 다른 파일이라 지운 글이 새 파일에 들어오면 안 된다.
 */
const FILES = ["a.py", "b.py", "c.py"].map((path) => ({ path, content: "같은 글\n" }));

let unexpectedCalls: string[] = [];
beforeEach(() => {
  unexpectedCalls = [];
  window.localStorage.clear();
  // jsdom 에 없는 배치 API — CodeMirror 가 재기만 하고 값은 보지 않는다
  if (!document.createRange().getClientRects) {
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  }
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

async function openWorkspace(more: PracticeRouteScript = {}) {
  practiceRoutes({
    owner: [ownerYes()], problem: [ok(problemData({ starter: FILES }))],
    submissions: [ok({ problem_path: PROBLEM_PATH, submissions: [submissionSummary("past-0", "failed", 1, 2)] })], ...more,
  }, unexpectedCalls);
  const { container } = render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
  await screen.findByRole("button", { name: "제출" });
  const editorView = await waitFor(() => {
    const found = EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!);
    if (found === null) throw new Error("편집기가 아직 그려지지 않았다");
    return found;
  }, { timeout: 5000 });
  const user = userEvent.setup();
  const press = (name: string) => user.click(screen.getByRole("button", { name }));
  const open = (path: string) => user.click(within(screen.getByRole("region", { name: "파일" })).getByRole("button", { name: path }));
  const text = () => editorView.state.doc.toString();
  /** 쓴 뒤 지워 글을 처음과 같게 둔다 — 이력에는 "지운 글"이 있다 */
  const typeAndErase = () => {
    act(() => editorView.dispatch({ changes: { from: 0, insert: "지운 글" }, userEvent: "input.type" }));
    act(() => editorView.dispatch({ changes: { from: 0, to: 4 }, userEvent: "delete.backward", annotations: isolateHistory.of("full") }));
  };
  const undoOnce = () => act(() => { undo(editorView); });
  return { press, open, text, typeAndErase, undoOnce };
}

describe("떠난 파일의 되돌리기 이력", () => {
  it("다른 파일에 다녀와도 남는다 — 새 파일을 만들어도", async () => {
    const { press, open, text, typeAndErase, undoOnce } = await openWorkspace();
    await open("b.py");
    typeAndErase();
    vi.spyOn(window, "prompt").mockReturnValue("d.py");
    await press("새 파일");
    await open("b.py");
    undoOnce();
    expect(text()).toBe("지운 글같은 글\n");
  });

  it("지운 파일의 이름을 다른 파일이 받으면 지운 파일의 이력이 들어오지 않는다", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "prompt").mockReturnValue("b.py");
    const { press, open, text, typeAndErase, undoOnce } = await openWorkspace();
    await open("b.py");
    typeAndErase();
    await press("지우기");
    await open("a.py");
    await press("이름 바꾸기");
    undoOnce();
    expect(text()).toBe("같은 글\n");
  });

  it("지운 파일을 같은 이름으로 새로 만들어도 지운 파일의 이력이 들어오지 않는다", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "prompt").mockReturnValue("empty.py");
    const { press, open, text, typeAndErase, undoOnce } = await openWorkspace({ problem: [ok(problemData({ starter: [...FILES, { path: "empty.py", content: "" }] }))] });
    await open("empty.py");
    typeAndErase();
    await press("지우기");
    await press("새 파일");
    undoOnce();
    expect(text()).toBe("");
  });

  it("이름을 바꿔 비운 자리에 새로 생긴 파일도 앞 파일의 이력을 받지 않는다", async () => {
    const prompt = vi.spyOn(window, "prompt").mockReturnValueOnce("moved.py").mockReturnValueOnce("b.py");
    const { press, open, text, typeAndErase, undoOnce } = await openWorkspace();
    await open("b.py");
    typeAndErase();
    await press("이름 바꾸기");
    await open("a.py");
    await press("이름 바꾸기");
    expect(prompt).toHaveBeenCalledTimes(2);
    undoOnce();
    expect(text()).toBe("같은 글\n");
  });

  it.each(["시작 코드로 되돌리기", "이 제출을 편집기로"])("묶음이 통째로 바뀌면(%s) 떠난 파일의 이력을 버린다", async (replace) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { press, open, text, typeAndErase, undoOnce } = await openWorkspace({ submission: [ok(submissionDetail("past-0", "failed", FILES))] });
    await open("b.py");
    typeAndErase();
    await open("a.py");
    if (replace === "이 제출을 편집기로") {
      await userEvent.click((await within(await screen.findByRole("region", { name: "제출 기록" })).findAllByRole("button"))[0]);
      await screen.findByRole("button", { name: replace });
    }
    await press(replace);
    await open("b.py");
    undoOnce();
    expect(text()).toBe("같은 글\n");
  });

  it.each(["시작 코드로 되돌리기", "이 제출을 편집기로"])("묶음이 통째로 바뀌면(%s) 열린 파일의 글이 같아도 이력을 새로 시작한다", async (replace) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { press, text, typeAndErase, undoOnce } = await openWorkspace({ submission: [ok(submissionDetail("past-0", "failed", FILES))] });
    typeAndErase();
    if (replace === "이 제출을 편집기로") {
      await userEvent.click((await within(await screen.findByRole("region", { name: "제출 기록" })).findAllByRole("button"))[0]);
      await screen.findByRole("button", { name: replace });
    }
    await press(replace);
    undoOnce();
    expect(text()).toBe("같은 글\n");
  });

  it("다른 폴더를 지워도 열린 파일의 이력은 남는다", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { press, text, typeAndErase, undoOnce } = await openWorkspace({ problem: [ok(problemData({ starter: [...FILES, { path: "pkg/d.py", content: "" }] }))] });
    typeAndErase();
    await press("pkg/");
    await press("지우기");
    expect(screen.queryByRole("button", { name: "pkg/" })).toBeNull();
    undoOnce();
    expect(text()).toBe("지운 글같은 글\n");
  });
});

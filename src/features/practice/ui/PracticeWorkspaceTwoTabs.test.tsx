// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { isolateHistory, undo } from "@codemirror/commands";
import type { PracticeFile, SubmissionBody } from "@/features/practice/lib/practiceContract";
import {
  CHANGED_SHA, CONTENT_SHA, PROBLEM_PATH, SECOND_PROBLEM_PATH, STARTER, STARTER_CONTENT, deferred, fail, ok, ownerNo, ownerYes,
  practiceRoutes, problemData, verdictResult, type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";
import type { CodeEditorProps } from "./CodeEditor";

/*
 * 같은 문제를 연 두 탭 — 사람이 고르지 않은 채로 사라지는 코드가 없다.
 * 화면에 보이는 것과 localStorage 만 본다. 다른 탭은 localStorage 에 직접 쓰는 것으로 흉내 내고, `storage` 사건은 보낼 때만 온다:
 * 사건이 오지 않은 채 저장하기 직전에 알게 되는 길과 사건으로 바로 알게 되는 길이 따로 있다.
 */
const editorChoice = vi.hoisted(() => ({ real: false }));
vi.mock("@/features/practice/ui/CodeEditor", async (importOriginal) => {
  const { default: RealCodeEditor } = await importOriginal<typeof import("./CodeEditor")>();
  return {
    default: (props: CodeEditorProps) => (editorChoice.real
      ? <RealCodeEditor {...props} />
      : <textarea aria-label={props.label} value={props.value} readOnly={props.readOnly} onChange={(event) => props.onChange(event.target.value)} />),
  };
});

import PracticeWorkspace from "./PracticeWorkspace";

const CONFLICT = "다른 탭에서 이 문제의 코드를 저장했습니다. 고르기 전에는 두 코드를 모두 남겨 둡니다.";
const TAKE_OTHER = "다른 탭의 코드 가져오기";
const SAVE_MINE = "이 탭의 코드로 저장";
const LEFTOVER = "다른 탭에서 고르지 않은 코드가 남아 있습니다.";
const TAKE_LEFTOVER = "남은 코드 가져오기";
const DELETE_LEFTOVER = "남은 코드 지우기";
const NEW_BUTTONS = [TAKE_OTHER, SAVE_MINE, TAKE_LEFTOVER, DELETE_LEFTOVER];
const SAVE_FAILED = "임시 저장에 실패했습니다";
const SAVE_DELAY_MS = 250;

const DRAFT_KEY = `practice.draft:${PROBLEM_PATH}`;
const KEPT_PREFIX = `practice.draft-kept:${PROBLEM_PATH}#`;

const MINE = "이 탭의 글\n";
const bundleWith = (solution: string): PracticeFile[] => [{ path: "solution.py", content: solution }, STARTER[1]];
/** 다른 탭의 묶음 — 파일의 목록도 달라, 통째로 바뀌었는지가 보인다 */
const OTHER: PracticeFile[] = [{ path: "solution.py", content: "다른 탭의 글\n" }, { path: "other.py", content: "다른 탭이 만든 파일\n" }];
const rawOf = (files: PracticeFile[], contentSha = CONTENT_SHA) => JSON.stringify({ version: 1, contentSha, files });

let unexpectedCalls: string[] = [];
beforeEach(() => {
  unexpectedCalls = [];
  editorChoice.real = false;
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

// ---- 저장소 ----
const stored = (key: string) => window.localStorage.getItem(key);
const filesIn = (raw: string | null) => (JSON.parse(raw ?? "null") as { files: PracticeFile[] } | null)?.files;
const storedKeys = () => Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index)!).sort();
const everythingStored = () => Object.fromEntries(storedKeys().map((key) => [key, stored(key)]));
const keptKeys = () => storedKeys().filter((key) => key.startsWith("practice.draft-kept:"));
const keptBundles = () => keptKeys().map((key) => filesIn(stored(key)));

/** 다른 탭이 저장소를 바꾼다. `notify` 면 이 탭에 `storage` 사건이 온다 */
function otherTabWrites(key: string, newValue: string | null, { notify }: { notify: boolean }) {
  const oldValue = stored(key);
  if (newValue === null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, newValue);
  if (!notify) return;
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: window.localStorage })); });
}
const otherTabSaves = (files: PracticeFile[], notice: { notify: boolean }) => otherTabWrites(DRAFT_KEY, rawOf(files), notice);

/** 고른 열쇠에 쓰는 것만 실패한다(용량) */
function failWritesTo(isFailing: (key: string) => boolean) {
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
    if (isFailing(key)) throw new DOMException("quota", "QuotaExceededError");
    write.call(this, key, value);
  });
}

// ---- 화면 ----
const emptyHistory = () => ok({ problem_path: PROBLEM_PATH, submissions: [] });
const secondProblem = () => problemData({ path: SECOND_PROBLEM_PATH, title: "pipe 잇기", starter: [{ path: "pipe.py", content: "둘째 문제의 시작 코드\n" }] });
const ownerReady = () => screen.findByRole("button", { name: "제출" });

async function openTab({ problem = problemData(), more = {} }: { problem?: ReturnType<typeof problemData>; more?: PracticeRouteScript } = {}) {
  vi.useRealTimers();
  const routes = practiceRoutes({ owner: [ownerYes()], problem: [ok(problem)], submissions: [emptyHistory(), emptyHistory()], ...more }, unexpectedCalls);
  const view = render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
  await ownerReady();
  await act(async () => {});   // 단추가 선 그리기의 effect(다른 탭의 사건을 듣기 시작함)까지 끝나게
  return { ...routes, view };
}
/** 연 뒤에 시계를 멈춘다 — 늦춘 저장은 `pass` 로만 지나간다 */
async function openTabWithStoppedClock(options: Parameters<typeof openTab>[0] = {}) {
  const tab = await openTab(options);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  return tab;
}
const pass = (milliseconds: number) => act(() => { vi.advanceTimersByTime(milliseconds); });

const editor = (path = "solution.py") => screen.getByRole("textbox", { name: path }) as HTMLTextAreaElement;
const type = (text: string, path = "solution.py") => fireEvent.change(editor(path), { target: { value: text } });
const typeAndSave = (text: string) => { type(text); pass(SAVE_DELAY_MS); };
const clickOnly = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** 누른다 — 고르는 단추는 확인한 뒤 잠시 있다가 하므로 멈춘 시계를 그만큼 보낸다 */
const press = (name: string) => {
  clickOnly(name);
  if (NEW_BUTTONS.includes(name) && vi.isFakeTimers()) pass(SAVE_DELAY_MS);
};
const answerConfirm = (answer: boolean) => vi.spyOn(window, "confirm").mockReturnValue(answer);
const filePaths = () => within(screen.getByRole("region", { name: "파일" })).getAllByRole("button")
  .map((item) => item.getAttribute("aria-label")).filter((label) => label !== null);

const alertTexts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "");
const conflictAlerts = () => alertTexts().filter((text) => text.includes(CONFLICT));
function expectConflict() {
  expect(conflictAlerts(), "충돌의 알림이 하나 있어야 한다").toHaveLength(1);
  expect(screen.getByRole("button", { name: TAKE_OTHER })).toBeEnabled();
  expect(screen.getByRole("button", { name: SAVE_MINE })).toBeEnabled();
}
function expectNoConflict() {
  expect(conflictAlerts()).toEqual([]);
  expect(screen.queryByRole("button", { name: TAKE_OTHER })).toBeNull();
  expect(screen.queryByRole("button", { name: SAVE_MINE })).toBeNull();
}
function expectLeftover() {
  expect(screen.getAllByText(LEFTOVER, { exact: false }), "남은 코드는 하나씩 보인다").toHaveLength(1);
  expect(screen.getAllByRole("button", { name: TAKE_LEFTOVER })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: DELETE_LEFTOVER })).toHaveLength(1);
}
function expectNoLeftover() {
  expect(document.body.textContent).not.toContain(LEFTOVER);
  expect(screen.queryByRole("button", { name: TAKE_LEFTOVER })).toBeNull();
  expect(screen.queryByRole("button", { name: DELETE_LEFTOVER })).toBeNull();
}

/** 이 탭이 쓰고 저장한 뒤 다른 탭의 저장을 사건으로 알게 된 때 */
async function openInConflict(options: Parameters<typeof openTab>[0] = {}) {
  const tab = await openTabWithStoppedClock(options);
  typeAndSave(MINE);
  otherTabSaves(OTHER, { notify: true });
  expectConflict();
  return tab;
}

// =====================================================================================================
describe("불변식 1 — 모르고 덮지 않는다", () => {
  it("사건이 오지 않았어도 다른 탭이 먼저 저장했으면 이 탭의 첫 편집은 그 글을 덮지 않고 알린다", async () => {
    await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: false });
    typeAndSave(MINE);
    expect(stored(DRAFT_KEY), "다른 탭의 글을 덮었다").toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    expect(editor().value).toBe(MINE);
    expectConflict();
  });

  it("이 탭이 마지막으로 쓴 뒤에 다른 탭이 저장했어도 덮지 않는다", async () => {
    await openTabWithStoppedClock();
    typeAndSave("이 탭의 첫 저장\n");
    otherTabSaves(OTHER, { notify: false });
    typeAndSave(MINE);
    expect(stored(DRAFT_KEY), "다른 탭의 글을 덮었다").toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    expectConflict();
  });

  it("제출할 때의 저장도 덮지 않는다 — 제출은 이 탭의 글로 한다", async () => {
    const { callsOf } = await openTab({ more: { submit: [ok(verdictResult("passed"))] } });
    otherTabSaves(OTHER, { notify: false });
    type(MINE);
    press("제출");
    expect(stored(DRAFT_KEY), "다른 탭의 글을 덮었다").toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    await screen.findByRole("region", { name: "채점 결과" });
    expect((JSON.parse(callsOf("submit")[0].body) as SubmissionBody).files).toEqual(bundleWith(MINE));
  });

  it.each([{ notify: false }, { notify: true }])("글이 같으면 저장된 글자가 달라도 충돌이 아니다 — 그 뒤의 편집도 평소처럼 저장된다(사건 $notify)", async ({ notify }) => {
    await openTabWithStoppedClock();
    type(MINE);
    otherTabWrites(DRAFT_KEY, JSON.stringify({ version: 1, contentSha: CHANGED_SHA, files: bundleWith(MINE) }, null, 2), { notify });
    pass(SAVE_DELAY_MS);
    expectNoConflict();
    expect(filesIn(stored(DRAFT_KEY))).toEqual(bundleWith(MINE));
    typeAndSave("이어 쓴 글\n");
    expectNoConflict();
    expect(filesIn(stored(DRAFT_KEY))).toEqual(bundleWith("이어 쓴 글\n"));
    expect(keptKeys()).toEqual([]);
  });

  it.each([
    { label: "없어졌으면", value: null, notify: false }, { label: "없어졌으면", value: null, notify: true },
    { label: "깨졌으면", value: "{broken", notify: false }, { label: "깨졌으면", value: "{broken", notify: true },
  ])("저장된 것이 $label 충돌이 아니다 — 이 탭의 다음 편집이 저장된다(사건 $notify)", async ({ value, notify }) => {
    await openTabWithStoppedClock();
    typeAndSave("이 탭의 첫 저장\n");
    otherTabWrites(DRAFT_KEY, value, { notify });
    expectNoConflict();
    typeAndSave(MINE);
    expectNoConflict();
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith(MINE)));
    expect(keptKeys()).toEqual([]);
  });
});

// =====================================================================================================
describe("불변식 2 — 알리고 고르게 한다", () => {
  it("쓰는 중이 아니어도 다른 탭의 저장이 이 탭의 글과 다르면 사건이 온 그때 알린다", async () => {
    await openTabWithStoppedClock();
    typeAndSave(MINE);
    expectNoConflict();
    otherTabSaves(OTHER, { notify: true });
    expectConflict();
    expect(editor().value).toBe(MINE);
  });

  it("다른 문제의 저장에는 반응하지 않는다", async () => {
    await openTabWithStoppedClock();
    typeAndSave(MINE);
    otherTabWrites(`practice.draft:${SECOND_PROBLEM_PATH}`, rawOf(OTHER), { notify: true });
    otherTabWrites(`${DRAFT_KEY}-more`, rawOf(OTHER), { notify: true });
    expectNoConflict();
    expect(keptKeys()).toEqual([]);
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith(MINE)));
    expect(editor().value).toBe(MINE);
  });

  it("알림과 두 단추는 문제 · 파일 · 편집기의 칸 밖에 있다 — 한 칸만 보이는 화면에서 그 칸과 함께 감춰지지 않게", async () => {
    await openInConflict();
    const alert = screen.getAllByRole("alert").find((item) => item.textContent?.includes(CONFLICT))!;
    for (const name of ["문제", "파일", "편집기"]) {
      const region = screen.getByRole("region", { name });
      for (const shown of [alert, screen.getByRole("button", { name: TAKE_OTHER }), screen.getByRole("button", { name: SAVE_MINE })]) {
        expect(region.contains(shown), `${name} 칸 안에 있다`).toBe(false);
      }
    }
  });

  it("다른 탭의 코드 가져오기: 확인하면 그때 저장된 가장 새 글로 묶음을 통째로 바꾸고, 따로 둔 것을 지우고, 다음 편집은 평소처럼 저장된다", async () => {
    await openInConflict();
    const newest = [{ path: "solution.py", content: "다른 탭이 더 쓴 글\n" }, OTHER[1]];
    otherTabSaves(newest, { notify: false });
    type("가져오기 직전에 쓴, 버리기로 한 글\n");
    const confirm = answerConfirm(true);
    press(TAKE_OTHER);
    pass(SAVE_DELAY_MS);   // 늦춰 둔 이 탭의 저장이 가져온 글을 덮지 않는다
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(editor().value).toBe("다른 탭이 더 쓴 글\n");
    expect(filePaths()).toEqual(["other.py", "solution.py"]);
    expect(filesIn(stored(DRAFT_KEY))).toEqual(newest);
    expect(keptKeys()).toEqual([]);
    expectNoConflict();
    typeAndSave("가져온 뒤에 쓴 글\n");
    expect(filesIn(stored(DRAFT_KEY))).toEqual([{ path: "solution.py", content: "가져온 뒤에 쓴 글\n" }, OTHER[1]]);
    expect(keptKeys()).toEqual([]);
    expectNoConflict();
  });

  it("다른 탭의 코드를 가져오면 되돌리기 이력도 새로 시작한다 — 연 파일의 글이 같아도 이 탭의 옛 편집이 돌아오지 않는다", async () => {
    editorChoice.real = true;
    // jsdom 에 없는 배치 API — CodeMirror 가 재기만 하고 값은 보지 않는다
    if (!document.createRange().getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
      Range.prototype.getBoundingClientRect = () => new DOMRect();
    }
    if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
    const { view } = await openTab();
    const editorView = await waitFor(() => {
      const element = view.container.querySelector<HTMLElement>(".cm-editor");
      const found = element === null ? null : EditorView.findFromDOM(element);
      if (found === null) throw new Error("편집기가 아직 그려지지 않았다");
      return found;
    }, { timeout: 5000 });
    act(() => editorView.dispatch({ changes: { from: 0, insert: "지운 글" }, userEvent: "input.type" }));
    act(() => editorView.dispatch({ changes: { from: 0, to: 4 }, userEvent: "delete.backward", annotations: isolateHistory.of("full") }));
    otherTabSaves([STARTER[0], { path: "pkg/util.py", content: "다른 탭이 고친 도우미\n" }], { notify: true });
    answerConfirm(true);
    press(TAKE_OTHER);
    await waitFor(expectNoConflict);
    act(() => { undo(editorView); });
    expect(editorView.state.doc.toString()).toBe(STARTER_CONTENT);
  });

  it.each([["없어졌으면", null], ["깨졌으면", "{broken"]])("가져오려는 사이 저장된 것이 %s 이 탭의 글을 버리지 않는다", async (_label, value) => {
    await openInConflict();
    otherTabWrites(DRAFT_KEY, value, { notify: false });
    answerConfirm(true);
    press(TAKE_OTHER);
    expect(editor().value).toBe(MINE);
    expect(filePaths()).toEqual(["pkg/util.py", "solution.py"]);
    const remaining = storedKeys().map((key) => stored(key)).filter((raw) => raw !== "{broken").map(filesIn);
    expect(remaining, "이 탭의 글이 브라우저에 남지 않았다").toContainEqual(bundleWith(MINE));
  });

  it("이 탭의 코드로 저장: 확인하면 방금 쓴 것까지 저장하고, 따로 둔 것을 지우고, 다음 편집은 평소처럼 저장된다", async () => {
    await openInConflict();
    type("고르기 직전에 쓴 글\n");
    const confirm = answerConfirm(true);
    press(SAVE_MINE);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith("고르기 직전에 쓴 글\n")));
    expect(keptKeys()).toEqual([]);
    expectNoConflict();
    pass(SAVE_DELAY_MS);
    expect(keptKeys(), "늦춘 저장이 따로 둔 것을 되살렸다").toEqual([]);
    typeAndSave("고른 뒤에 쓴 글\n");
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith("고른 뒤에 쓴 글\n")));
    expect(editor().value).toBe("고른 뒤에 쓴 글\n");
    expectNoConflict();
  });

  it("한 번 고른 뒤에 다른 탭이 또 저장하면 다시 알리고 덮지 않는다", async () => {
    await openInConflict();
    answerConfirm(true);
    press(SAVE_MINE);
    expectNoConflict();
    otherTabSaves(OTHER, { notify: true });
    expectConflict();
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });

  it.each([TAKE_OTHER, SAVE_MINE])("%s 를 확인 창에서 취소하면 화면도 저장된 것도 그대로다", async (name) => {
    await openInConflict();
    const before = everythingStored();
    const confirm = answerConfirm(false);
    press(name);
    pass(SAVE_DELAY_MS);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(everythingStored()).toEqual(before);
    expect(editor().value).toBe(MINE);
    expectConflict();
  });

  it("확인 창은 무엇을 버리는지 적는다 — 가져오기는 이 탭의 것, 저장은 다른 탭의 것", async () => {
    await openInConflict();
    const confirm = answerConfirm(false);
    press(TAKE_OTHER);
    press(SAVE_MINE);
    const [takeQuestion, saveQuestion] = confirm.mock.calls.map(([question]) => question);
    expect(takeQuestion).toMatch(/이 탭|쓰던/);
    expect(saveQuestion).toMatch(/다른 탭/);
    expect(takeQuestion).not.toBe(saveQuestion);
  });
});

// =====================================================================================================
describe("불변식 3 — 고르기 전에는 둘 다 브라우저에 남는다", () => {
  it("충돌을 알게 된 그때 바로 이 탭의 글을 따로 둔다 — 아직 저장하지 않은 편집까지", async () => {
    await openTabWithStoppedClock();
    type(MINE);
    otherTabSaves(OTHER, { notify: true });
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    expect(keptKeys()[0].startsWith(KEPT_PREFIX) && keptKeys()[0].length > KEPT_PREFIX.length, keptKeys()[0]).toBe(true);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
  });

  it("충돌한 동안의 편집은 250ms 늦춰 같은 자리에 묶어 둔다 — 다른 탭의 글은 그대로", async () => {
    await openInConflict();
    const [key] = keptKeys();
    type("충돌 중에 쓴 글\n");
    pass(SAVE_DELAY_MS - 1);
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    pass(1);
    expect(keptKeys()).toEqual([key]);
    expect(keptBundles()).toEqual([bundleWith("충돌 중에 쓴 글\n")]);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
  });

  it("편집하지 않은 탭은 알리기만 하고 따로 두지 않는다 — 떠날 때도", async () => {
    const { view } = await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: true });
    expect(alertTexts()).toEqual(["다른 탭에서 이 문제의 코드를 저장했습니다."]);
    pass(SAVE_DELAY_MS);
    fireEvent(window, new Event("pagehide"));
    view.unmount();
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(OTHER) });
  });

  it("편집하지 않은 채 충돌을 안 탭도 그 뒤에 편집하면 따로 둔다", async () => {
    await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: true });
    typeAndSave(MINE);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });

  type Tab = Awaited<ReturnType<typeof openTab>>;
  const LEAVING: [string, (tab: Tab) => void][] = [
    ["pagehide", () => { fireEvent(window, new Event("pagehide")); }],
    ["화면이 사라짐", ({ view }) => view.unmount()],
    ["다른 문제로 옮김", ({ view }) => view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />)],
  ];
  const twoProblems = (): PracticeRouteScript => ({ owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(secondProblem())] });

  it.each(LEAVING)("떠날 때(%s) 비로소 다른 탭의 저장을 알게 돼도 덮지 않고 따로 둔다", async (_label, leave) => {
    const tab = await openTabWithStoppedClock({ more: twoProblems() });
    otherTabSaves(OTHER, { notify: false });
    type(MINE);
    leave(tab);
    expect(stored(DRAFT_KEY), "다른 탭의 글을 덮었다").toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });

  it.each(LEAVING)("충돌한 동안 쓰고 바로 떠나도(%s) 마지막 글이 따로 남는다", async (_label, leave) => {
    const tab = await openInConflict({ more: twoProblems() });
    type("떠나기 직전의 글\n");
    leave(tab);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith("떠나기 직전의 글\n")]);
  });

  it("충돌한 채 다른 문제로 옮기면 앞 문제의 알림이 따라오지 않고, 옮긴 문제의 편집은 그 문제의 자리에 저장된다", async () => {
    const { view } = await openInConflict({ more: twoProblems() });
    vi.useRealTimers();
    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await screen.findByRole("textbox", { name: "pipe.py" });
    await ownerReady();
    expectNoConflict();
    expectNoLeftover();
    type("둘째 문제의 글\n", "pipe.py");
    view.unmount();
    expect(filesIn(stored(`practice.draft:${SECOND_PROBLEM_PATH}`))).toEqual([{ path: "pipe.py", content: "둘째 문제의 글\n" }]);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });

  it("충돌한 채 떠난 탭의 글은 다음에 열 때 알리고, 가져오면 통째로 바뀌어 저장되며 따로 둔 것은 지워진다", async () => {
    const { view } = await openInConflict();
    view.unmount();
    await openTabWithStoppedClock();
    expect(editor().value).toBe(OTHER[0].content);
    expectNoConflict();
    expectLeftover();
    const confirm = answerConfirm(true);
    press(TAKE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(editor().value).toBe(MINE);
    expect(filePaths()).toEqual(["pkg/util.py", "solution.py"]);
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(bundleWith(MINE)) });
    expectNoLeftover();
    expectNoConflict();
  });

  it("남은 코드 지우기: 확인하면 남은 것만 지우고 열린 글과 저장된 글은 그대로다", async () => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(bundleWith(MINE)));
    await openTabWithStoppedClock();
    expectLeftover();
    const confirm = answerConfirm(true);
    press(DELETE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(OTHER) });
    expect(editor().value).toBe(OTHER[0].content);
    expectNoLeftover();
  });

  it.each([TAKE_LEFTOVER, DELETE_LEFTOVER])("%s 를 확인 창에서 취소하면 화면도 저장된 것도 그대로다", async (name) => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(bundleWith(MINE)));
    const before = everythingStored();
    await openTabWithStoppedClock();
    const confirm = answerConfirm(false);
    press(name);
    pass(SAVE_DELAY_MS);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(everythingStored()).toEqual(before);
    expect(editor().value).toBe(OTHER[0].content);
    expectLeftover();
  });

  it.each([TAKE_LEFTOVER, DELETE_LEFTOVER])("남은 것이 둘이면 하나씩 보인다 — 하나를 고르면(%s) 다른 하나가 이어서 보이고 말없이 사라지지 않는다", async (name) => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed-one`, rawOf(bundleWith("닫은 탭 하나의 글\n")));
    window.localStorage.setItem(`${KEPT_PREFIX}closed-two`, rawOf(bundleWith("닫은 탭 둘의 글\n")));
    await openTabWithStoppedClock();
    expectLeftover();
    expect(keptKeys()).toHaveLength(2);
    answerConfirm(true);
    press(name);
    pass(SAVE_DELAY_MS);
    expect(keptKeys()).toHaveLength(1);
    expectLeftover();
    const [remaining] = keptBundles();
    if (name === TAKE_LEFTOVER) {
      expect([editor().value, remaining?.[0].content].sort()).toEqual(["닫은 탭 둘의 글\n", "닫은 탭 하나의 글\n"].sort());
    } else {
      expect(editor().value).toBe(OTHER[0].content);
    }
    press(DELETE_LEFTOVER);
    expect(keptKeys()).toEqual([]);
    expectNoLeftover();
  });

  it("지금 열린 글과 같은 남은 것은 묻지 않고 지운다", async () => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(OTHER));
    await openTab();
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(OTHER) });
    expectNoLeftover();
  });

  it("깨진 남은 것은 알리지 않고 지운다 — 함께 있던 성한 것은 알린다", async () => {
    window.localStorage.setItem(`${KEPT_PREFIX}a-broken`, "{broken");
    window.localStorage.setItem(`${KEPT_PREFIX}b-unknown-version`, JSON.stringify({ version: 99, contentSha: CONTENT_SHA, files: OTHER }));
    window.localStorage.setItem(`${KEPT_PREFIX}c-sound`, rawOf(bundleWith(MINE)));
    await openTab();
    expect(keptKeys()).toEqual([`${KEPT_PREFIX}c-sound`]);
    expectLeftover();
  });

  it("다른 문제의 남은 것은 알리지도 지우지도 않는다", async () => {
    window.localStorage.setItem(`practice.draft-kept:${SECOND_PROBLEM_PATH}#closed`, rawOf(bundleWith(MINE)));
    window.localStorage.setItem(`practice.draft-kept:${PROBLEM_PATH}-more#closed`, "{broken");
    const before = everythingStored();
    await openTab();
    expectNoLeftover();
    expect(everythingStored()).toEqual(before);
  });

  it("이 탭의 코드로 저장이 실패하면 따로 둔 것을 지우지 않고 실패를 알린다", async () => {
    await openInConflict();
    const before = everythingStored();
    failWritesTo((key) => key === DRAFT_KEY);
    answerConfirm(true);
    press(SAVE_MINE);
    expect(everythingStored()).toEqual(before);
    expect(editor().value).toBe(MINE);
    expect(alertTexts().join(" | ")).toContain(SAVE_FAILED);
  });

  it("남은 코드를 가져와 저장하는 데 실패하면 남은 것을 지우지 않는다", async () => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(bundleWith(MINE)));
    const before = everythingStored();
    await openTabWithStoppedClock();
    failWritesTo((key) => key === DRAFT_KEY);
    answerConfirm(true);
    press(TAKE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(everythingStored()).toEqual(before);
    expect(alertTexts().join(" | ")).toContain(SAVE_FAILED);
  });

  it("따로 두는 데 실패하면 그것을 알리고, 그래도 다른 탭의 글은 덮지 않는다", async () => {
    await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: false });
    failWritesTo((key) => key.startsWith("practice.draft-kept:"));
    typeAndSave(MINE);
    expect(stored(DRAFT_KEY), "다른 탭의 글을 덮었다").toBe(rawOf(OTHER));
    expect(editor().value).toBe(MINE);
    expect(alertTexts().join(" | ")).toContain(SAVE_FAILED);
    expectConflict();
  });
});

// =====================================================================================================
describe("불변식 4 — 한 탭만 쓸 때는 그대로다", () => {
  it("편집은 250ms 뒤에 같은 열쇠에 같은 꼴로 저장되고, 다른 열쇠 · 알림 · 단추가 생기지 않는다", async () => {
    await openTabWithStoppedClock();
    type("첫 글\n");
    pass(SAVE_DELAY_MS - 1);
    expect(everythingStored()).toEqual({});
    pass(1);
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(bundleWith("첫 글\n")) });
    typeAndSave("둘째 글\n");
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(bundleWith("둘째 글\n")) });
    expect(alertTexts()).toEqual([]);
    for (const name of NEW_BUTTONS) expect(screen.queryByRole("button", { name }), name).toBeNull();
  });

  it.each([
    ["앞서 저장된 것", rawOf(OTHER), OTHER[1]],
    ["판이 바뀐 것", rawOf(OTHER, CHANGED_SHA), OTHER[1]],
    ["깨진 것", "{broken", STARTER[1]],
  ])("%s 을 열고 편집해도 제가 읽은 글과는 충돌하지 않는다", async (_label, opened, secondFile) => {
    window.localStorage.setItem(DRAFT_KEY, opened);
    await openTabWithStoppedClock();
    typeAndSave(MINE);
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf([{ path: "solution.py", content: MINE }, secondFile]) });
    expectNoConflict();
    expectNoLeftover();
  });

  it("떠날 때(pagehide) 늦춰 둔 저장을 같은 자리에 마저 한다", async () => {
    await openTabWithStoppedClock();
    type(MINE);
    fireEvent(window, new Event("pagehide"));
    expect(everythingStored()).toEqual({ [DRAFT_KEY]: rawOf(bundleWith(MINE)) });
  });
});

// =====================================================================================================
describe("불변식 5 — 방문자는 그대로다", () => {
  it("방문자에게는 저장소를 읽지도 바꾸지도 않고, 다른 탭이 저장해도 알림과 단추가 없다", async () => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(bundleWith(MINE)));
    window.localStorage.setItem(`${KEPT_PREFIX}broken`, "{broken");
    practiceRoutes({ owner: [ownerNo()], problem: [ok(problemData({}, false))] }, unexpectedCalls);
    const newest = rawOf(bundleWith("다른 탭이 더 쓴 글\n"));
    const before = { ...everythingStored(), [DRAFT_KEY]: newest };
    const touches = (["getItem", "key", "setItem", "removeItem"] as const).map((method) => vi.spyOn(Storage.prototype, method));
    const { unmount } = render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
    await screen.findByText("제출은 이 사이트의 주인만 할 수 있습니다");
    expect(touches.map((touch) => touch.mock.calls)).toEqual([[], [], [], []]);

    otherTabWrites(DRAFT_KEY, newest, { notify: false });
    for (const touch of touches) touch.mockClear();
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: DRAFT_KEY, oldValue: rawOf(OTHER), newValue: newest, storageArea: window.localStorage })); });
    fireEvent(window, new Event("pagehide"));
    expect(editor().value).toBe(STARTER_CONTENT);
    expect(alertTexts()).toEqual([]);
    expectNoLeftover();
    for (const name of NEW_BUTTONS) expect(screen.queryByRole("button", { name }), name).toBeNull();
    unmount();
    expect(touches.map((touch) => touch.mock.calls)).toEqual([[], [], [], []]);
    expect(everythingStored()).toEqual(before);
  });

  it("주인의 확인이 거둬지면 충돌의 알림과 단추가 사라지고 두 글은 브라우저에 남는다 — 또 저장돼도 다시 나타나지 않는다", async () => {
    await openInConflict({ more: { submit: [fail(403, "owner_only")] } });
    vi.useRealTimers();
    press("제출");
    await waitFor(() => expect(screen.queryByRole("button", { name: "제출" })).toBeNull());
    expectNoConflict();
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    otherTabSaves(bundleWith("다른 탭이 더 쓴 글\n"), { notify: true });
    expectNoConflict();
  });

  it("주인의 확인이 거둬지면 남은 코드의 알림과 단추도 사라지고 남은 글은 지워지지 않는다", async () => {
    window.localStorage.setItem(`${KEPT_PREFIX}closed`, rawOf(bundleWith(MINE)));
    await openTab({ more: { submit: [fail(403, "owner_only")] } });
    expectLeftover();
    press("제출");
    await waitFor(() => expect(screen.queryByRole("button", { name: "제출" })).toBeNull());
    expectNoLeftover();
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });
});

// =====================================================================================================
describe("충돌이 저절로 풀리거나 다른 탭이 이 탭의 것을 건드릴 때", () => {
  const reversed = (files: PracticeFile[]) => [...files].reverse();

  it("충돌한 탭이 따로 둔 것을 다른 탭이 지우면 곧바로 다시 둔다 — 그대로 닫아도 사라지지 않게", async () => {
    const { view } = await openInConflict();
    const [key] = keptKeys();
    otherTabWrites(key, null, { notify: true });
    expect(filesIn(stored(key))).toEqual(bundleWith(MINE));
    view.unmount();
    expect(filesIn(stored(key))).toEqual(bundleWith(MINE));
    expectNoConflict();
  });

  it("충돌한 동안 저장된 글이 이 탭의 글과 같아지면(파일의 차례는 달라도) 충돌이 풀리고 따로 둔 것을 지운다", async () => {
    await openInConflict();
    otherTabSaves(reversed(bundleWith(MINE)), { notify: true });
    expectNoConflict();
    expect(keptKeys()).toEqual([]);
    expect(filesIn(stored(DRAFT_KEY))).toHaveLength(2);
    expect(filesIn(stored(DRAFT_KEY))).toEqual(expect.arrayContaining(bundleWith(MINE)));
    typeAndSave("풀린 뒤에 쓴 글\n");
    expect(filesIn(stored(DRAFT_KEY))).toEqual(bundleWith("풀린 뒤에 쓴 글\n"));
    expectNoConflict();
  });

  it("충돌한 뒤 다른 탭이 이 탭이 알던 글로 되돌려도 저절로 풀리지 않는다 — 두 글이 모두 남고 다음 편집도 덮지 않는다", async () => {
    await openTabWithStoppedClock();
    typeAndSave("이 탭의 첫 저장\n");
    otherTabSaves(OTHER, { notify: false });
    typeAndSave(MINE);
    expectConflict();
    const known = bundleWith("이 탭의 첫 저장\n");
    otherTabSaves(known, { notify: true });
    expectConflict();
    expect(stored(DRAFT_KEY)).toBe(rawOf(known));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    typeAndSave("더 쓴 글\n");
    expectConflict();
    expect(stored(DRAFT_KEY)).toBe(rawOf(known));
    expect(keptBundles()).toEqual([bundleWith("더 쓴 글\n")]);
  });

  it.each([
    { label: "없어졌으면", value: null, isEdited: true }, { label: "깨졌으면", value: "{broken", isEdited: true },
    { label: "없어졌으면", value: null, isEdited: false },
  ])("가져오려는데 저장된 것이 $label 이 탭의 글을 저장하고 충돌을 끝낸다(편집 $isEdited)", async ({ value, isEdited }) => {
    await openTabWithStoppedClock();
    if (isEdited) typeAndSave(MINE);
    otherTabSaves(OTHER, { notify: true });
    otherTabWrites(DRAFT_KEY, value, { notify: false });
    answerConfirm(true);
    press(TAKE_OTHER);
    expect(stored(DRAFT_KEY)).toBe(rawOf(isEdited ? bundleWith(MINE) : STARTER));
    expect(keptKeys()).toEqual([]);
    expectNoConflict();
  });

  it("따로 두지 못했다는 알림은 다른 탭의 코드를 가져오면 사라진다 — 화면의 글이 곧 저장된 글이다", async () => {
    await openTabWithStoppedClock();
    failWritesTo((key) => key.startsWith("practice.draft-kept:"));
    otherTabSaves(OTHER, { notify: false });
    typeAndSave(MINE);
    expect(alertTexts().join()).toContain("임시 저장에 실패했습니다");
    answerConfirm(true);
    press(TAKE_OTHER);
    expect(alertTexts()).toEqual([]);
    expect(editor().value).toBe("다른 탭의 글\n");
  });

  it("뒤로 가기로 되살아난 화면은 사건을 받지 못했어도 다른 탭의 저장을 안다", async () => {
    await openTabWithStoppedClock();
    typeAndSave(MINE);
    otherTabSaves(OTHER, { notify: false });
    act(() => { window.dispatchEvent(new Event("pageshow")); });
    expectConflict();
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });
});

describe("충돌과 남은 코드가 함께 있을 때", () => {
  const LEFT_KEY = `practice.draft-kept:${PROBLEM_PATH}#earlier-tab`;
  const LEFT = bundleWith("남은 글\n");

  it.each([TAKE_OTHER, SAVE_MINE])("충돌을 먼저 보이고, 고르면(%s) 남은 코드를 보인다", async (name) => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    await openTabWithStoppedClock();
    expectLeftover();
    typeAndSave(MINE);
    otherTabSaves(OTHER, { notify: true });
    expectConflict();
    expectNoLeftover();
    answerConfirm(true);
    press(name);
    expectNoConflict();
    expectLeftover();
    expect(keptBundles()).toEqual([LEFT]);
  });

  it("남은 코드를 가져오려는 사이 다른 탭이 저장했으면 덮지 않고 충돌로 알린다 — 세 글이 모두 남는다", async () => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: false });
    answerConfirm(true);
    press(TAKE_LEFTOVER);
    expectConflict();
    expect(editor().value).toBe("남은 글\n");
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(filesIn(stored(LEFT_KEY))).toEqual(LEFT);
  });

  it("차례만 다른 남은 코드는 같은 글이라 묻지 않고 지운다", async () => {
    window.localStorage.setItem(DRAFT_KEY, rawOf(LEFT));
    window.localStorage.setItem(LEFT_KEY, rawOf([...LEFT].reverse()));
    await openTab();
    expectNoLeftover();
    expect(keptKeys()).toEqual([]);
  });

  it("묻고 있던 남은 코드를 다른 탭이 치우면 알림도 사라진다 — 연 뒤에 다른 탭이 새로 둔 것은 묻지 않는다", async () => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    await openTabWithStoppedClock();
    expectLeftover();
    otherTabWrites(`practice.draft-kept:${PROBLEM_PATH}#another-tab`, rawOf(bundleWith("충돌 중인 탭의 글\n")), { notify: true });
    otherTabWrites(LEFT_KEY, null, { notify: true });
    expectNoLeftover();
    expect(keptBundles()).toEqual([bundleWith("충돌 중인 탭의 글\n")]);
  });
});

describe("확인 창이 떠 있던 사이의 저장 — 창 직후의 저장소는 아직 옛 글을 준다", () => {
  const LEFT = bundleWith("남은 글\n");
  const LEFT_KEY = `practice.draft-kept:${PROBLEM_PATH}#earlier-tab`;
  const NEWEST = bundleWith("창이 떠 있던 사이의 새 글\n");

  /** 창이 떠 있는 사이 다른 탭이 저장하고 닫힌다 — 이 탭은 다음 할 일(타이머)이 돌 때까지 옛 글을 읽는다(실제 브라우저에서 잰 것) */
  function confirmWhileOtherTabSaves(savedKey = DRAFT_KEY) {
    return vi.spyOn(window, "confirm").mockImplementation(() => {
      const before = stored(savedKey);
      otherTabWrites(savedKey, rawOf(NEWEST), { notify: false });
      const read = Storage.prototype.getItem;
      const staleRead = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
        return key === savedKey ? before : read.call(this, key);
      });
      setTimeout(() => staleRead.mockRestore(), 0);
      return true;
    });
  }

  it("남은 코드 가져오기: 새 글을 덮지 않고 충돌로 드러난다 — 세 글이 모두 남는다", async () => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    window.localStorage.setItem(DRAFT_KEY, rawOf(OTHER));
    await openTabWithStoppedClock();
    confirmWhileOtherTabSaves();
    clickOnly(TAKE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(stored(DRAFT_KEY)).toBe(rawOf(NEWEST));
    expect(filesIn(stored(LEFT_KEY))).toEqual(LEFT);
    expect(editor().value).toBe("남은 글\n");
    expectConflict();
  });

  it("다른 탭의 코드 가져오기: 가장 새 글을 가져온다", async () => {
    await openInConflict();
    confirmWhileOtherTabSaves();
    clickOnly(TAKE_OTHER);
    pass(SAVE_DELAY_MS);
    expect(editor().value).toBe("창이 떠 있던 사이의 새 글\n");
    expect(stored(DRAFT_KEY)).toBe(rawOf(NEWEST));
    expectNoConflict();
  });

  it("이 탭의 코드로 저장: 창을 띄우기 전과 다른 글이 저장돼 있으면 덮지 않고 충돌을 그대로 둔다 — 다시 고르면 저장된다", async () => {
    await openInConflict();
    const confirm = confirmWhileOtherTabSaves();
    clickOnly(SAVE_MINE);
    pass(SAVE_DELAY_MS);
    expect(stored(DRAFT_KEY)).toBe(rawOf(NEWEST));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
    expectConflict();
    confirm.mockReturnValue(true);
    clickOnly(SAVE_MINE);
    pass(SAVE_DELAY_MS);
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith(MINE)));
    expectNoConflict();
  });

  it("남은 코드 지우기: 창이 떠 있던 사이 그 탭이 더 썼으면 지우지 않고 알림을 그대로 둔다 — 다시 고르면 지운다", async () => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    await openTabWithStoppedClock();
    const confirm = confirmWhileOtherTabSaves(LEFT_KEY);
    clickOnly(DELETE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(stored(LEFT_KEY)).toBe(rawOf(NEWEST));
    expectLeftover();
    confirm.mockReturnValue(true);
    clickOnly(DELETE_LEFTOVER);
    pass(SAVE_DELAY_MS);
    expect(keptKeys()).toEqual([]);
    expectNoLeftover();
  });

  it("창을 띄우기 전에 늦춰 둔 저장을 마저 한다 — 창이 닫히자마자 밀린 저장이 옛 글을 보고 새 글을 덮지 않게", async () => {
    window.localStorage.setItem(LEFT_KEY, rawOf(LEFT));
    await openTabWithStoppedClock();
    type(MINE);
    const storedDuringConfirm: (string | null)[] = [];
    vi.spyOn(window, "confirm").mockImplementation(() => { storedDuringConfirm.push(stored(DRAFT_KEY)); return false; });
    clickOnly(TAKE_LEFTOVER);
    expect(storedDuringConfirm.map(filesIn)).toEqual([bundleWith(MINE)]);
  });

  it("고른 것을 하기 전에 쓴 글까지 저장하고, 그 사이 단추를 또 눌러도 한 번만 묻는다", async () => {
    await openInConflict();
    const confirm = answerConfirm(true);
    clickOnly(SAVE_MINE);
    clickOnly(SAVE_MINE);
    clickOnly(TAKE_OTHER);
    type("확인한 뒤에 쓴 글\n");
    pass(SAVE_DELAY_MS);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(stored(DRAFT_KEY)).toBe(rawOf(bundleWith("확인한 뒤에 쓴 글\n")));
    expect(keptKeys()).toEqual([]);
  });

  it.each(["화면이 사라지면", "다른 문제로 옮기면", "주인의 확인이 거둬지면"])("고른 것을 하기 전에 %s 하지 않는다 — 두 글이 그대로 남는다", async (label) => {
    const submitted = deferred<Response>();
    const { view } = await openInConflict({ more: {
      submit: [() => submitted.promise], owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(secondProblem())],
    } });
    if (label === "주인의 확인이 거둬지면") clickOnly("제출");
    answerConfirm(true);
    clickOnly(SAVE_MINE);
    if (label === "화면이 사라지면") view.unmount();
    else if (label === "다른 문제로 옮기면") view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    else {
      submitted.resolve(fail(403, "owner_only"));
      await act(async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); });
      expect(screen.queryByRole("button", { name: "제출" })).toBeNull();
    }
    pass(SAVE_DELAY_MS);
    expect(stored(DRAFT_KEY)).toBe(rawOf(OTHER));
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });

  it.each([TAKE_LEFTOVER, DELETE_LEFTOVER])("%s: 묻던 것이 그 사이 치워졌으면 다음 남은 코드를 대신 건드리지 않는다", async (name) => {
    window.localStorage.setItem(`practice.draft-kept:${PROBLEM_PATH}#1`, rawOf(bundleWith("하나\n")));
    window.localStorage.setItem(`practice.draft-kept:${PROBLEM_PATH}#2`, rawOf(bundleWith("둘\n")));
    await openTabWithStoppedClock();
    const asked = vi.spyOn(window, "confirm").mockReturnValue(true);
    clickOnly(name);
    expect(asked).toHaveBeenCalledTimes(1);
    const [first, second] = keptKeys();
    otherTabWrites(first, null, { notify: true });
    pass(SAVE_DELAY_MS);
    expect(stored(second)).not.toBeNull();
    expect(editor().value).toBe(STARTER_CONTENT);
    expectLeftover();
  });
});

describe("https 와 localhost 밖의 주소", () => {
  it("crypto.randomUUID 가 없어도 화면이 열리고, 탭마다 다른 자리에 둔다", async () => {
    const { crypto } = window;
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    for (const text of ["첫 탭의 글\n", "둘째 탭의 글\n"]) {
      window.localStorage.removeItem(DRAFT_KEY);
      const { view } = await openTabWithStoppedClock();
      otherTabSaves(OTHER, { notify: false });
      typeAndSave(text);
      view.unmount();
    }
    expect(keptKeys()).toHaveLength(2);
  });
});

describe("편집하지 않은 탭의 충돌 알림", () => {
  it("따로 두지 않으므로 두 코드를 남겨 둔다고 말하지 않는다 — 편집해 따로 두면 말한다", async () => {
    await openTabWithStoppedClock();
    otherTabSaves(OTHER, { notify: true });
    expect(alertTexts()).toEqual(["다른 탭에서 이 문제의 코드를 저장했습니다."]);
    expect(screen.getByRole("button", { name: TAKE_OTHER })).toBeEnabled();
    expect(screen.getByRole("button", { name: SAVE_MINE })).toBeEnabled();
    typeAndSave(MINE);
    expectConflict();
    expect(keptBundles()).toEqual([bundleWith(MINE)]);
  });
});

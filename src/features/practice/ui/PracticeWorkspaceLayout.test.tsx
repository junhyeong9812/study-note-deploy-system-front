// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TestResult } from "@/features/practice/lib/practiceContract";
import {
  PROBLEM_PATH, STARTER, deferred, fail, ok, ownerNo, ownerYes, practiceRoutes, problemData, submissionDetail, submissionSummary, verdictResult, type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";
import type { CodeEditorProps } from "./CodeEditor";

/*
 * 작업 화면의 배치 — 칸은 살려 둔 채 css 만 바꾼다. 가장 중요한 줄: 무엇을 눌러도, 무엇이 와도 편집기는 같은 요소다(다시 만들면 커서 · 이력 · 스크롤을 잃는다).
 * 시험에는 스타일이 실리지 않아 보이는 칸은 `data-view` 로, css 의 규칙은 글로 본다(실제로 보이는 것은 브라우저에서).
 */
vi.mock("@/features/practice/ui/CodeEditor", () => ({
  default: (props: CodeEditorProps) => (
    <textarea data-testid="editor" aria-label={props.label} value={props.value} readOnly={props.readOnly} onChange={(event) => props.onChange(event.target.value)} />
  ),
}));

import PracticeWorkspace from "./PracticeWorkspace";

let unexpectedCalls: string[] = [];
beforeEach(() => { unexpectedCalls = []; window.localStorage.clear(); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

const history = (count = 1) => ok({ problem_path: PROBLEM_PATH, submissions: Array.from({ length: count }, (_, index) => submissionSummary(`past-${index}`, "failed", 1, 2)) });
function renderOwner(more: PracticeRouteScript = {}) {
  practiceRoutes({ owner: [ownerYes()], problem: [ok(problemData())], submissions: [history(), history(), history()], ...more }, unexpectedCalls);
  const { container } = render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
  return { user: userEvent.setup(), workspace: () => container.firstElementChild as HTMLElement };
}
const submitReady = () => screen.findByRole("button", { name: "제출" });
const dock = () => within(screen.getByRole("navigation", { name: "이 화면 안에서 옮기기" }));
const dockTexts = () => dock().getAllByRole("button").map((item) => item.textContent);
const css = readFileSync("src/features/practice/ui/PracticeWorkspace.module.css", "utf8");
const narrowCss = css.slice(css.indexOf("@media (max-width: 1199px)"), css.indexOf("@media (max-width: 719px)"));

describe("쓰던 코드가 남는다", () => {
  it("제출 · 결과 · 의견 · 지난 제출 · 모범 답안 · 나란히 · 막대 · 파일 바꾸기를 지나도 편집기는 같은 요소이고 쓰던 글이 있다", async () => {
    const answer = deferred<Response>();
    const { user } = renderOwner({
      submit: [() => answer.promise], submission: [ok(submissionDetail("past-0", "failed", STARTER))], solution: [ok({ path: PROBLEM_PATH, content_sha: "x", files: STARTER })],
    });
    await submitReady();
    const editor = screen.getByTestId("editor") as HTMLTextAreaElement;
    const path = editor.getAttribute("aria-label")!;
    fireEvent.change(editor, { target: { value: "쓰던 글" } });
    const expectKept = (when: string) => {
      expect(screen.getByTestId("editor"), `${when}: 편집기를 다시 만들었다`).toBe(editor);
      expect(editor.value, when).toBe("쓰던 글");
    };
    await user.click(await submitReady());
    expectKept("채점 중");
    answer.resolve(ok(verdictResult("failed")));
    await screen.findByRole("region", { name: "채점 결과" });
    expectKept("결과");
    for (const name of [/^문제/, /^코드/, /^결과/]) {
      await user.click(dock().getByRole("button", { name }));
      expectKept(`막대 ${name}`);
    }
    await user.click(within(screen.getByRole("region", { name: "제출 기록" })).getAllByRole("button")[0]);
    await screen.findByRole("button", { name: "이 제출을 편집기로" });
    expectKept("지난 제출");
    await user.click(screen.getByRole("button", { name: "모범 답안 보기" }));
    await user.click(await screen.findByRole("button", { name: "나란히 보기" }));
    expectKept("나란히 보기");
    const other = within(screen.getByRole("region", { name: "테스트 파일" })).getAllByRole("button")[0];
    await user.click(other);
    expect(screen.getByTestId("editor")).toBe(editor);
    await user.click(within(screen.getByRole("region", { name: "파일" })).getByRole("button", { name: path }));
    expectKept("다른 파일에 다녀옴");
  });

  it("좁은 화면에서 보지 않는 칸은 visibility 로 감춘다 — display: none 은 편집기의 크기와 스크롤을 잃게 한다", () => {
    expect(narrowCss).toMatch(/\.statement, \.editor, \.results, [^{]*\{[^}]*visibility: hidden;/);
    expect(narrowCss).not.toContain("display: none");
  });

  it("쓰는 중에 오는 알림은 편집기 뒤에 선다 — 쓰던 줄을 밀지 않는다", async () => {
    renderOwner();
    await submitReady();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("QuotaExceededError"); });
    const editor = screen.getByTestId("editor");
    fireEvent.change(editor, { target: { value: "쓰던 글" } });
    const alert = await screen.findByText(/임시 저장에 실패했습니다/);
    expect(editor.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(alert.parentElement?.parentElement, "감추는 칸 안에 있으면 문제나 결과를 보는 동안 보이지 않는다").toBe(document.querySelector("[data-view]"));
  });
});

describe("칸의 수와 좁은 화면에서 보는 것", () => {
  it("문제부터 보고, 결과가 없으면 막대는 둘이다", async () => {
    const { workspace } = renderOwner();
    await submitReady();
    expect(workspace()).toHaveAttribute("data-view", "problem");
    expect(workspace()).not.toHaveAttribute("data-results");
    expect(dockTexts()).toEqual(["문제 글", `코드 파일 ${STARTER.length}개`]);
  });

  it("제출하면 결과로 가고, 그 사이 코드로 돌아갔으면 늦게 온 결과가 보던 것을 바꾸지 않는다", async () => {
    const answer = deferred<Response>();
    const { user, workspace } = renderOwner({ submit: [() => answer.promise] });
    await user.click(await submitReady());
    expect(workspace()).toHaveAttribute("data-view", "results");
    expect(workspace()).toHaveAttribute("data-results");
    expect(dockTexts()[2]).toBe("결과 채점 중");
    await user.click(dock().getByRole("button", { name: /^코드/ }));
    answer.resolve(ok(verdictResult("failed")));
    await screen.findByRole("region", { name: "채점 결과" });
    expect(workspace()).toHaveAttribute("data-view", "code");
    expect(dockTexts()[2]).toBe("결과 실패 1/2");
  });

  it("넓은 화면에서 만지던 칸을 기억한다 — 폭이 줄면 쓰던 코드가 보인다", async () => {
    const { user, workspace } = renderOwner();
    await submitReady();
    await user.click(screen.getByTestId("editor"));
    expect(workspace()).toHaveAttribute("data-view", "code");
    expect(dock().getByRole("button", { name: /^코드/ })).toHaveAttribute("aria-current", "true");
  });

  it("보던 결과가 사라지면 코드로 돌아간다", async () => {
    const { user, workspace } = renderOwner({ submission: [ok(submissionDetail("past-0", "failed", STARTER))] });
    await submitReady();
    await user.click((await within(await screen.findByRole("region", { name: "제출 기록" })).findAllByRole("button"))[0]);
    expect(workspace()).toHaveAttribute("data-view", "results");
    await user.click(within(await screen.findByRole("region", { name: "지난 제출" })).getByRole("button", { name: "닫기" }));
    expect(workspace()).toHaveAttribute("data-view", "code");
    expect(workspace()).not.toHaveAttribute("data-results");
  });

  it("판정이 나지 않으면 그 알림이 결과 칸에 서고 앞선 결과는 앞선 것이라고 적는다", async () => {
    const { user, workspace } = renderOwner({ submit: [ok(verdictResult("failed")), fail(503, "runner_unavailable")] });
    await user.click(await submitReady());
    const result = await screen.findByRole("region", { name: "채점 결과" });
    expect(result).not.toHaveTextContent("앞선 결과");
    await user.click(await submitReady());
    await screen.findByText(/채점 서버에 닿지 못했습니다/);
    expect(screen.getByRole("region", { name: "채점 결과" })).toHaveTextContent("앞선 결과 —");
    expect(workspace()).toHaveAttribute("data-results");
    expect(dockTexts()[2]).toBe("결과 판정 없음");
  });

  it("모범 답안을 열지 못한 알림도 닫을 수 있다", async () => {
    const { user, workspace } = renderOwner({ solution: [fail(409, "no_submission")] });
    await submitReady();
    await user.click(screen.getByRole("button", { name: "모범 답안 보기" }));
    await screen.findByText("먼저 제출해야 모범 답안을 볼 수 있습니다.");
    await user.click(screen.getByRole("button", { name: "닫기" }));
    expect(workspace()).not.toHaveAttribute("data-results");
  });

  it("방문자에게는 제출이 주인의 것이라고 적는다 — 주인인지 묻는 동안에는 적지 않는다", async () => {
    const owner = deferred<Response>();
    practiceRoutes({ owner: [() => owner.promise], problem: [ok(problemData({}, false))] }, unexpectedCalls);
    render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
    await screen.findByTestId("editor");
    expect(screen.queryByText(/주인만 할 수 있습니다/)).toBeNull();
    owner.resolve(ownerNo());
    expect(await screen.findByText("제출은 이 사이트의 주인만 할 수 있습니다")).toBeVisible();
    expect(dockTexts()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /\/$/ }), "방문자에게는 고를 폴더가 없다").toBeNull();
  });
});

describe("연 파일의 경로", () => {
  const openPathOf = async (paths: string[]) => {
    renderOwner({ problem: [ok(problemData({ starter: paths.map((path) => ({ path, content: "" })) }))] });
    await submitReady();
    return within(screen.getByRole("region", { name: "파일" })).queryByText("a/cache.py", { selector: "p" });
  };
  it("폴더가 둘 이상이면 편집하는 파일에도 적는다", async () => {
    const path = await openPathOf(["a/cache.py", "b/list.py"]);
    expect(path).toBeVisible();
    expect(path).not.toHaveTextContent("읽기 전용");
  });
  it("폴더가 둘 이상이면 조작 단추가 폴더 단추보다 앞이고 경로는 스크롤하는 줄 밖에 있다 — 하나면 폴더가 앞이다", async () => {
    const namesIn = () => within(screen.getByRole("button", { name: "새 파일" }).parentElement!).getAllByRole("button").map((button) => button.textContent);
    const path = await openPathOf(["a/cache.py", "b/list.py"]);
    expect(namesIn()).toEqual(["새 파일", "이름 바꾸기", "지우기", "시작 코드로 되돌리기", "a/", "b/"]);
    expect(screen.getByRole("button", { name: "새 파일" }).parentElement).not.toContainElement(path);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "b/" }));
    const remove = screen.getByRole("button", { name: "지우기" });
    remove.focus();
    fireEvent.click(remove);
    expect(namesIn()).toEqual(["a/", "새 파일", "이름 바꾸기", "지우기", "시작 코드로 되돌리기"]);
    expect(screen.getByRole("button", { name: "지우기" }), "자리가 바뀌어도 같은 단추다").toBe(remove);
  });
  it("폴더가 하나뿐이면 적지 않는다", async () => { expect(await openPathOf(["a/cache.py", "a/list.py"])).toBeNull(); });
});

describe("파일 탭", () => {
  const files = ["a/__init__.py", "b/__init__.py", "a/cache.py"].map((path) => ({ path, content: "" }));

  it("파일 이름만 보이고, 같은 이름이 둘이면 경로 전체다 — 접근 이름은 언제나 경로", async () => {
    renderOwner({ problem: [ok(problemData({ starter: files }))] });
    await submitReady();
    const tabs = within(within(screen.getByRole("region", { name: "파일" })).getByRole("list")).getAllByRole("button");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["a/__init__.py", "cache.py", "b/__init__.py"]);
    expect(tabs[1]).toHaveAccessibleName("a/cache.py");
  });

  it("연 파일의 탭이 탭 줄의 밖에 있으면 그 탭까지만 민다", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) { return this.getAttribute("aria-label") === "b/__init__.py" ? 300 : 0; });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(250);
    renderOwner({ problem: [ok(problemData({ starter: files }))] });
    await submitReady();
    const strip = within(screen.getByRole("region", { name: "파일" })).getByRole("list");
    expect(strip.scrollLeft).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "b/__init__.py" }));
    expect(strip.scrollLeft).toBe(150);
  });
});

describe("테스트마다의 번호 칸", () => {
  const testOf = (name: string, outcome: string): TestResult => ({ name, outcome, message: null, duration_seconds: 0 });

  it("받은 차례의 번호로 통과 · 실패 · 건너뜀을 그리고 줄의 번호 · 범례의 수와 맞는다", async () => {
    const tests = [testOf("a::one", "passed"), testOf("b::two", "failed"), testOf("a::three", "skipped"), testOf("a::four", "error")];
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests }))] });
    await user.click(await submitReady());
    const result = await screen.findByRole("region", { name: "채점 결과" });
    const cells = within(within(result).getByRole("group", { name: "테스트마다의 칸" })).getAllByRole("img");
    expect(cells.map((cell) => cell.getAttribute("aria-label"))).toEqual(["1번 통과", "2번 실패", "3번 건너뜀", "4번 실패"]);
    expect(cells.map((cell) => cell.getAttribute("data-state"))).toEqual(["done", "bad", "noQuiz", "bad"]);
    expect(result).toHaveTextContent("통과 1실패 2건너뜀 1");
    const rows = within(within(result).getByRole("list", { name: "a" })).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByRole("img").getAttribute("aria-label"))).toEqual(["4번 실패", "3번 건너뜀"]);
    expect(rows[1]).toHaveTextContent("건너뜀");
    expect(within(rows[1]).getByText("건너뜀")).not.toHaveAttribute("data-passed");
  });

  const mixed = [
    { ...testOf("a::one", "passed"), message: "통과의 글" }, { ...testOf("a::two", "skipped"), message: "건너뛴 까닭" }, { ...testOf("a::three", "failed"), message: "실패한 까닭" },
    testOf("a::four", "passed"), testOf("a::five", "error"), testOf("b::six", "failed"), testOf("b::seven", "passed"),
  ];
  const rowsOf = (container: HTMLElement, list: string) => within(within(container).getByRole("list", { name: list })).getAllByRole("listitem");
  const numbersOf = (container: HTMLElement, list: string) => rowsOf(container, list).map((row) => within(row).getByRole("img").getAttribute("aria-label"));
  const readMixedResult = async (more: PracticeRouteScript = {}) => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests: mixed })), ok(verdictResult("failed", { tests: mixed }))], ...more });
    await user.click(await submitReady());
    return { user, result: await screen.findByRole("region", { name: "채점 결과" }) };
  };

  it("실패가 있는 묶음은 실패 → 건너뜀 → 접은 통과의 차례이고 번호는 위의 칸과 같다 — 접은 통과는 그 묶음만 펴지고 다시 접힌다", async () => {
    const { user, result } = await readMixedResult();
    expect(numbersOf(result, "a")).toEqual(["3번 실패", "5번 실패", "2번 건너뜀"]);
    const toggle = within(result).getByRole("button", { name: "a — 통과 2 펼치기" });
    expect(toggle).toHaveTextContent(/^통과 2 펼치기$/);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(result).not.toHaveTextContent("a::one");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName("a — 통과 2 접기");
    expect(numbersOf(result, "a — 통과")).toEqual(["1번 통과", "4번 통과"]);
    expect(within(result).getByRole("button", { name: "b — 통과 1 펼치기" })).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(within(result).queryByRole("list", { name: "a — 통과" })).toBeNull();
  });

  it("통과가 아닌 줄은 까닭이 이름보다 먼저 읽히고, 통과의 줄은 이름이 먼저다", async () => {
    const { user, result } = await readMixedResult();
    await user.click(within(result).getByRole("button", { name: "a — 통과 2 펼치기" }));
    const [failed, , skipped] = rowsOf(result, "a");
    expect(failed.textContent).toMatch(/실패한 까닭.*a::three/);
    expect(skipped.textContent).toMatch(/건너뛴 까닭.*a::two/);
    expect(rowsOf(result, "a — 통과")[0].textContent).toMatch(/a::one.*통과의 글/);
  });

  it("펴 둔 통과는 그 결과의 것이다 — 새 결과가 오면 다시 접힌다", async () => {
    const { user, result } = await readMixedResult();
    await user.click(within(result).getByRole("button", { name: "a — 통과 2 펼치기" }));
    await user.click(await submitReady());
    await waitFor(() => expect(screen.getByRole("button", { name: "a — 통과 2 펼치기" })).toHaveAttribute("aria-expanded", "false"));
  });

  it("전부 통과한 묶음에는 접은 통과의 단추가 따로 없고, 통과가 없는 묶음에도 없다", async () => {
    const tests = [testOf("a::one", "passed"), testOf("b::two", "failed")];
    const { user, result } = await readMixedResult({ submit: [ok(verdictResult("failed", { tests }))] });
    await user.click(within(result).getByRole("button", { name: "a — 통과 1 / 1" }));
    expect(numbersOf(result, "a")).toEqual(["1번 통과"]);
    expect(within(result).queryByRole("button", { name: /펼치기|접기/ })).toBeNull();
  });

  it("테스트를 돌리지 못한 판정(컴파일 오류 등)에는 칸도 범례도 없다", async () => {
    const { user } = renderOwner({ submit: [ok(verdictResult("incomplete", { tests: [], reason: "build_failed" }))] });
    await user.click(await submitReady());
    const result = await screen.findByRole("region", { name: "채점 결과" });
    expect(within(result).queryByRole("group")).toBeNull();
    expect(dockTexts()[2]).toBe("결과 끝까지 돌지 않음");
  });

  it("제출 기록의 막대는 전체만큼의 칸 가운데 통과한 만큼 찬다 — 수가 없으면 막대도 없다", async () => {
    const submissions = [submissionSummary("p1", "failed", 3, 5), submissionSummary("p2", "incomplete", 0, 0)];
    renderOwner({ submissions: [ok({ problem_path: PROBLEM_PATH, submissions })] });
    const rows = await within(await screen.findByRole("region", { name: "제출 기록" })).findAllByRole("button");
    await waitFor(() => expect(rows[0].querySelectorAll("i")).toHaveLength(5));
    expect(rows[0].querySelectorAll('i[data-passed="true"]')).toHaveLength(3);
    expect(rows[1].querySelectorAll("i")).toHaveLength(0);
  });
});

describe("작업 화면의 css", () => {
  const minHeightOf = (rule: string) => Number(new RegExp(`\\${rule} \\{[^}]*min-height: (\\d+)px`).exec(css)?.[1]);
  it.each([".testGroupToggle", ".tool", ".historyEntry", ".action", ".back"])("누르는 자리 %s 는 24px 이상이다", (rule) => {
    expect(minHeightOf(rule)).toBeGreaterThanOrEqual(24);
  });

  it("저장 실패 알림이 붙은 낮은 창은 그 높이까지 커서 아래를 비운다", () => {
    expect(css).toMatch(/html:has\(\.saveFailed\) \{ scroll-padding-bottom: 54px; \}/);
    expect(css).toMatch(/html:has\(\.workspace\) \{ --covered: 76px; scroll-padding-bottom: var\(--covered\); \}\s*html:has\(\.saveFailed\) \{ --covered: 114px; \}/);
    expect(css).toMatch(/\(max-width: 719px\) and \(max-height: 47\.5rem\) \{\s*html:has\(\.saveFailed\) \{ --covered: 136px; \}/);
  });

  it("두 코드 가운데 고르는 알림이 붙은 낮은 창은 그 높이까지 커서 아래를 비우고, 저장 실패까지 겹치면 더 비운다", () => {
    expect(css).toMatch(/html:has\(\.draftChoice\) \{ scroll-padding-bottom: 64px; \}[^{]*html:has\(\.draftChoice\):has\(\.saveFailed\) \{ scroll-padding-bottom: 103px; \}/);
    expect(css).toMatch(/html:has\(\.draftChoice\) \{ --covered: 184px; [^}]*\}\s*html:has\(\.draftChoice\):has\(\.saveFailed\) \{ --covered: 223px; /);
    expect(css).toMatch(/html:has\(\.draftChoice\):has\(\.saveFailed\) \{ --covered: 245px; \}/);
    expect(css).toMatch(/\.workspace:has\(\.draftChoice\) \{ min-height: 48\.75rem; \}/);
  });

  it("폴더 · 탭 · 테스트 파일이 많아도 편집기의 높이를 누르지 않는다 — 폴더 줄은 높이에 한계가 있고 나머지 둘은 옆으로 민다", () => {
    expect(css).toMatch(/\.tools \{[^}]*max-height: 104px; overflow-y: auto;/);
    expect(css).toMatch(/\.tools\[data-many\] \{ max-height: 76px; \}/);
    expect(css).toMatch(/\.tabs \{[^}]*overflow-x: auto;/);
    expect(css).toMatch(/\.tests \{[^}]*overflow-x: auto;/);
  });

  it("강제 색에서 고른 것 · 열린 탭 · 통과한 칸이 갈린다", () => {
    const forced = css.split("@media (forced-colors: active)")[1];
    expect(forced).toMatch(/\.tabs button:not\(\[aria-current\]\) \{ border-top-color: Canvas; \}/);
    expect(forced).toMatch(/\.historyEntry\[aria-pressed="true"\][^{]*\{ border-color: Highlight; \}/);
    expect(forced).toMatch(/\.meter > i\[data-passed="true"\] \{ border-color: CanvasText; background: CanvasText; \}/);
  });

  it("머리띠 아래 남은 높이를 채우고, 낮은 창에서는 머리띠를 붙이지 않고 창을 다 쓴다", () => {
    expect(css).toMatch(/\.workspace \{[^}]*height: calc\(100dvh - var\(--header-h\)\);/);
    const low = css.split("@media (max-height: 44rem), (max-width: 1199px) and (max-height: 47.5rem) {")[1];
    expect(low).toMatch(/^\s*body:has\(> \.workspace\) > header \{ position: relative; \}\s*\.workspace \{[^}]*height: 100dvh; min-height: 36rem; \}/);
    expect(css).toMatch(/\.sideBySide \{[^}]*scroll-margin-top: var\(--header-h\);/);
  });

  it("움직이는 줄은 움직임을 줄이라는 설정을 따른다", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.busyStrip \{ animation/);
    expect(css.match(/animation:/g)).toHaveLength(1);
  });
});

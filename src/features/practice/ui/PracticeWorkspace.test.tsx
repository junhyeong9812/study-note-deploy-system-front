// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BackendCall } from "@/shared/api/fakeBackend.testing";
import type { PracticeFile, SubmissionBody, TestResult, Verdict } from "@/features/practice/lib/practiceContract";
import {
  CHANGED_SHA, CONTENT_SHA, PROBLEM_PATH, SECOND_PROBLEM_PATH, STARTER, STARTER_CONTENT, TESTS, TEST_CONTENT, TOPIC, deferred, fail, ok, ownerNo, ownerYes,
  problemInLanguage,
  practiceRoutes, problemData, submissionDetail, submissionSummary, verdictResult, type PracticeRouteScript, type Reply,
} from "@/features/practice/lib/practiceFixtures.testing";
import { bundleRejectionText } from "@/features/practice/lib/fileBundle";
import type { CodeEditorProps } from "./CodeEditor";

/*
 * 작업 화면(명세 ⑭ §2 · §24 · TESTING-practice.md "작업 화면") — 레이아웃 · 색 · 클래스는 보지 않는다. 역할 · 글자 · 동작 · 보낸 요청 · 저장된 값만.
 * 편집기(CodeMirror)는 얇은 경계 `CodeEditor` 를 <textarea> 로 갈아 끼워 본다(이름 = 연 파일의 경로 · readOnly 그대로).
 */

vi.mock("@/features/practice/ui/CodeEditor", () => ({
  default: (props: CodeEditorProps) => (
    <textarea aria-label={props.label} value={props.value} readOnly={props.readOnly} data-language={props.language}
              onChange={(event) => props.onChange(event.target.value)} />
  ),
}));

import PracticeWorkspace from "./PracticeWorkspace";

// ---- 화면의 글자(TESTING-practice.md 의 표 그대로) ----
const TEXT = {
  loading: "문제를 불러오는 중…",
  notFound: "문제를 찾을 수 없습니다.",
  invalidProblem: "문제의 꼴이 틀렸습니다",
  loadFailed: "문제를 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요.",
  backLink: "주제로 돌아가기",
  submit: "제출",
  submitting: "채점 중…(길면 1분 반)",
  newFile: "새 파일",
  rename: "이름 바꾸기",
  remove: "지우기",
  revert: "시작 코드로 되돌리기",
  showSolution: "모범 답안 보기",
  toEditor: "이 제출을 편집기로",
  draftDiscarded: "임시 저장된 것이 깨져 시작 코드로 열었습니다.",
  problemChanged: "문제가 바뀌었습니다 — 쓰던 것을 그대로 두었습니다. 시작 코드와 다를 수 있습니다.",
  saveFailed: "임시 저장에 실패했습니다 — 쓰던 것은 이 화면에 남아 있지만 브라우저에 저장되지 않았습니다.",
  ownerRevoked: "주인으로 확인되지 않아 읽기 전용으로 바꿨습니다.",
  noSubmission: "먼저 제출해야 모범 답안을 볼 수 있습니다.",
  notRecorded: "기록에는 남지 않았습니다.",
  truncated: "출력이 길어 끝부분만 보입니다.",
};
const VERDICT_LABEL: Record<Verdict, string> = {
  passed: "통과", failed: "실패", incomplete: "테스트가 끝까지 돌지 않았습니다", timeout: "시간 초과",
  memory_exceeded: "메모리 초과", rejected: "러너가 제출을 거절했습니다",
};
const NOT_JUDGED_TEXT = {
  runner_busy: "다른 채점이 돌고 있습니다 — 잠시 뒤 다시 제출해 주세요.",
  runner_limit_reached: "오늘 돌릴 수 있는 채점의 수를 다 썼습니다 — 내일 다시 제출해 주세요.",
  runner_unavailable: "채점 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요.",
  runner_timeout: "채점을 기다리다 멈췄습니다 — 채점이 끝났는지 알 수 없습니다. 잠시 뒤 제출 기록에서 확인해 주세요.",
  problem_broken: "이 문제는 지금 채점할 수 없습니다 — 문제 자체에 탈이 있습니다(모범 답안이 테스트에 맞지 않음).",
  invalid_submission: "제출한 파일이 규칙에 맞지 않아 채점하지 않았습니다.",
  language_not_supported: "이 문제의 언어는 아직 채점할 수 없습니다.",
  backend_unreachable: "사이트의 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요.",
  network_error: "네트워크가 끊겼습니다 — 제출이 닿았는지 알 수 없습니다. 제출 기록에서 확인해 주세요.",
  unreadable_response: "응답을 읽을 수 없습니다 — 채점이 됐는지 알 수 없습니다. 제출 기록에서 확인해 주세요.",
  submit_failed: "제출을 처리하지 못했습니다 — 채점되지 않았습니다.",
} as const;
const BACKEND_CODE_NAMES = [
  "runner_busy", "runner_limit_reached", "runner_unavailable", "runner_timeout", "problem_broken", "invalid_submission",
  "language_not_supported", "backend_unreachable", "owner_only", "no_submission", "problem_invalid", "problem_not_found",
  "memory_exceeded", "storage_unavailable",
];

const DRAFT_KEY = `practice.draft:${PROBLEM_PATH}`;
const emptyHistory = () => ok({ problem_path: PROBLEM_PATH, submissions: [] });

// ---- 차림 ----
let unexpectedCalls: string[] = [];

beforeEach(() => {
  unexpectedCalls = [];
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

function renderWorkspace(script: PracticeRouteScript, problemPath = PROBLEM_PATH) {
  const routes = practiceRoutes(script, unexpectedCalls);
  const user = userEvent.setup();
  const view = render(<PracticeWorkspace problemPath={problemPath} />);
  return { ...routes, user, view };
}

/** 주인의 화면 — 주인 여부 · 문제 · 제출 기록(빈) 다음에 `more` 의 길 */
function renderOwner(more: PracticeRouteScript = {}, problem = problemData()) {
  return renderWorkspace({ owner: [ownerYes()], problem: [ok(problem)], submissions: [emptyHistory(), emptyHistory(), emptyHistory()], ...more });
}

function renderVisitor(more: PracticeRouteScript = {}, problem = problemData({}, false)) {
  return renderWorkspace({ owner: [ownerNo()], problem: [ok(problem)], ...more });
}

const editor = (path: string) => screen.getByRole("textbox", { name: path }) as HTMLTextAreaElement;
const findEditor = (path: string) => screen.findByRole("textbox", { name: path }) as Promise<HTMLTextAreaElement>;
const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const region = (name: string) => screen.getByRole("region", { name });
const findRegion = (name: string) => screen.findByRole("region", { name });
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const storedDraft = () => JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "null") as { version: number; contentSha: string; files: PracticeFile[] } | null;

/** 주인의 편집 단추가 선 때까지 */
const ownerReady = () => screen.findByRole("button", { name: TEXT.submit });

function typeInto(textarea: HTMLTextAreaElement, text: string) {
  fireEvent.change(textarea, { target: { value: text } });
}

async function expectAlert(text: string) {
  await waitFor(() => {
    const alerts = screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "");
    expect(alerts.some((alertText) => alertText.includes(text)), `role="alert" 가운데 "${text}" 가 없다 — ${JSON.stringify(alerts)}`).toBe(true);
  });
}
const alertTexts = () => screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "").join(" | ");

const submitBodyOf = (call: BackendCall) => JSON.parse(call.body) as SubmissionBody;

/** 단추의 이름 — aria-label 이 있으면 그것(보이는 글이 짧은 파일 이름이어도 이름은 전체 경로) */
const nameOf = (element: HTMLElement) => element.getAttribute("aria-label") ?? element.textContent ?? "";
const fileButtonNames = () => within(region("파일")).getAllByRole("button").map(nameOf);

/** 묶음의 모든 줄을 보이는 차례로 — 통과가 아닌 것이 있는 묶음은 실패 → 건너뜀이 먼저이고, 접힌 통과는 펼쳐서 그 뒤에 잇는다 */
function allGroupItems(container: HTMLElement, file: string): HTMLElement[] {
  const itemsOf = (name: string) => within(within(container).getByRole("list", { name })).getAllByRole("listitem");
  const items = itemsOf(file);
  const passedToggle = within(container).queryAllByRole("button").find((toggle) => {
    const name = toggle.getAttribute("aria-label") ?? "";
    return name.startsWith(`${file} — 통과 `) && /(펼치기|접기)$/.test(name);
  });
  if (passedToggle === undefined) return items;
  if (passedToggle.getAttribute("aria-expanded") === "false") fireEvent.click(passedToggle);
  return [...items, ...itemsOf(`${file} — 통과`)];
}

// =====================================================================================================
describe("작업 화면 — 문제를 연다", () => {
  it("문제를 그 경로로 부르고, 부르는 동안 '불러오는 중'이 보인다", async () => {
    const problem = deferred<Response>();
    const { callsOf } = renderWorkspace({ owner: [ownerNo()], problem: [() => problem.promise] });
    expect(await screen.findByRole("status")).toHaveTextContent(TEXT.loading);
    expect(callsOf("problem").map((call) => call.url.searchParams.get("path"))).toEqual([PROBLEM_PATH]);
    problem.resolve(ok(problemData({}, false)));
    await findEditor("solution.py");
  });

  it("제목 · 문제 글(마크다운으로 그린다) · 주제로 돌아가는 링크", async () => {
    renderVisitor();
    expect(await screen.findByRole("heading", { level: 1, name: "fork 의 수 세기" })).toBeVisible();
    const statement = region("문제");
    expect(within(statement).getByRole("heading", { name: "설명" })).toBeVisible();
    expect(within(statement).getByText("n 번").tagName).toBe("STRONG");
    expect(within(statement).queryByText(/\*\*n 번\*\*/)).toBeNull();
    expect(screen.getByRole("link", { name: TEXT.backLink })).toHaveAttribute("href", `/wiki/${TOPIC}`);
  });

  it("처음 연 파일은 시작 코드의 첫 파일이고, 파일 목록의 단추로 다른 파일을 연다", async () => {
    const { user } = renderVisitor();
    expect((await findEditor("solution.py")).value).toBe(STARTER_CONTENT);
    const files = region("파일");
    await user.click(within(files).getByRole("button", { name: "pkg/util.py" }));
    expect(editor("pkg/util.py").value).toBe("HELPER = 1  # 도우미\n");
    expect(editor("pkg/util.py")).toHaveAttribute("data-language", "python");
  });

  it.each([
    ["404 problem_not_found", () => fail(404, "problem_not_found")],
    ["422 invalid_path", () => fail(422, "invalid_path")],
  ] as const)("%s 이면 '문제를 찾을 수 없다'와 주제로 돌아가는 링크 — 편집기 · 단추가 없다", async (_label, reply) => {
    renderWorkspace({ owner: [ownerNo()], problem: [reply()] });
    expect(await screen.findByText(TEXT.notFound)).toBeVisible();
    expect(screen.getByRole("link", { name: TEXT.backLink })).toHaveAttribute("href", `/wiki/${TOPIC}`);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(queryButton(TEXT.submit)).toBeNull();
  });

  it("주인에게 422 problem_invalid 이면 꼴이 틀렸다는 것과 그 까닭(글자로)", async () => {
    const detail = "practice.json 의 time_limit_seconds 는 1~45 — <b>60</b>";
    renderWorkspace({ owner: [ownerYes()], problem: [fail(422, "problem_invalid", detail)], submissions: [emptyHistory()] });
    expect(await screen.findByText(new RegExp(TEXT.invalidProblem))).toBeVisible();
    expect(screen.getByText(detail, { exact: false })).toBeVisible();
    expect(document.querySelector("b")).toBeNull();
    expect(screen.queryByText(TEXT.notFound)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it.each([
    ["503 content_unavailable", () => fail(503, "content_unavailable")],
    ["fetch 의 거절", () => new TypeError("Failed to fetch")],
    ["JSON 이 아닌 몸", () => new Response("<html>", { status: 502 })],
  ] as const)("%s 이면 불러오지 못했다는 알림 — '찾을 수 없다'가 아니다", async (_label, reply) => {
    renderWorkspace({ owner: [ownerNo()], problem: [reply()] });
    await expectAlert(TEXT.loadFailed);
    expect(screen.queryByText(TEXT.notFound)).toBeNull();
  });
});

// =====================================================================================================
describe("작업 화면 — 방문자와 주인", () => {
  it("방문자는 읽기만 — 편집기는 읽기 전용 · 파일 조작 · 제출 · 기록 · 모범 답안이 없다 · 테스트가 없다", async () => {
    renderVisitor();
    expect((await findEditor("solution.py")).readOnly).toBe(true);
    await settle();
    for (const name of [TEXT.submit, TEXT.newFile, TEXT.rename, TEXT.remove, TEXT.revert, TEXT.showSolution]) {
      expect(queryButton(name), name).toBeNull();
    }
    expect(screen.queryByRole("region", { name: "테스트 파일" })).toBeNull();
    expect(screen.queryByRole("region", { name: "제출 기록" })).toBeNull();
    expect(document.body.textContent).not.toContain("테스트 표지");
  });

  it("주인 여부를 묻기 전에는 방문자의 화면이고, 참이 오면 편집기와 단추가 선다", async () => {
    const owner = deferred<Response>();
    renderWorkspace({ owner: [() => owner.promise], problem: [ok(problemData())], submissions: [emptyHistory()] });
    expect((await findEditor("solution.py")).readOnly).toBe(true);
    expect(queryButton(TEXT.submit)).toBeNull();
    expect(screen.queryByRole("region", { name: "테스트 파일" })).toBeNull();
    owner.resolve(ownerYes());
    await ownerReady();
    expect(editor("solution.py").readOnly).toBe(false);
    for (const name of [TEXT.newFile, TEXT.rename, TEXT.remove, TEXT.revert, TEXT.showSolution]) expect(button(name), name).toBeVisible();
    expect(region("제출 기록")).toBeVisible();
  });

  it.each([
    ["owner: false", () => ownerNo()],
    ["500", () => fail(500, "internal")],
    ["403", () => fail(403, "owner_only")],
    ["깨진 몸", () => new Response("not json", { status: 200 })],
    ["fetch 의 거절", () => new TypeError("Failed to fetch")],
  ] as const)("주인 여부가 %s 이면 방문자의 화면 — 문제 응답에 tests 가 실려 와도 보이지 않는다", async (_label, reply) => {
    renderWorkspace({ owner: [reply()], problem: [ok(problemData())] });
    expect((await findEditor("solution.py")).readOnly).toBe(true);
    await settle();
    expect(queryButton(TEXT.submit)).toBeNull();
    expect(screen.queryByRole("region", { name: "테스트 파일" })).toBeNull();
    expect(document.body.textContent).not.toContain("테스트 표지");
  });

  it("주인에게는 테스트 파일이 읽기 전용으로 보인다 — 열면 편집기가 읽기 전용", async () => {
    const { user } = renderOwner();
    await ownerReady();
    const tests = region("테스트 파일");
    expect(within(tests).getAllByRole("button").map(nameOf)).toEqual(expect.arrayContaining(["test_solution.py", "conftest.py"]));
    await user.click(within(tests).getByRole("button", { name: "test_solution.py" }));
    expect(editor("test_solution.py").value).toBe(TEST_CONTENT);
    expect(editor("test_solution.py").readOnly).toBe(true);
    expect(within(region("파일")).queryByRole("button", { name: "test_solution.py" }), "테스트가 내 파일에 섞였다").toBeNull();
  });

  it("제출이 owner_only 로 거절되면 방문자의 화면으로 되돌아가고 그것을 알린다", async () => {
    const { user } = renderOwner({ submit: [fail(403, "owner_only")] });
    await user.click(await ownerReady());
    await expectAlert(TEXT.ownerRevoked);
    expect(queryButton(TEXT.submit)).toBeNull();
    expect(editor("solution.py").readOnly).toBe(true);
    expect(screen.queryByRole("region", { name: "테스트 파일" })).toBeNull();
    expect(screen.queryByRole("region", { name: "제출 기록" })).toBeNull();
  });
});

// =====================================================================================================
describe("작업 화면 — 파일 조작(주인)", () => {
  it("새 파일: 물은 경로로 빈 파일을 만들고 연다", async () => {
    const { user } = renderOwner();
    await ownerReady();
    vi.spyOn(window, "prompt").mockReturnValue("pkg/helper.py");
    await user.click(button(TEXT.newFile));
    expect(within(region("파일")).getByRole("button", { name: "pkg/helper.py" })).toBeVisible();
    expect(editor("pkg/helper.py").value).toBe("");
  });

  it("새 파일을 물음에서 그만두면 아무것도 바뀌지 않는다", async () => {
    const { user } = renderOwner();
    await ownerReady();
    const before = fileButtonNames();
    vi.spyOn(window, "prompt").mockReturnValue(null);
    await user.click(button(TEXT.newFile));
    expect(fileButtonNames()).toEqual(before);
  });

  it.each([
    ["테스트와 같은 경로", "conftest.py", "test_path"],
    ["규칙에 어긋난 경로", "../x.py", "invalid_path"],
    ["있는 경로", "solution.py", "path_taken"],
  ] as const)("%s(%s)의 새 파일은 만들지 않고 까닭을 알린다 — 묶음은 그대로", async (_label, path, reason) => {
    const phrase = bundleRejectionText(reason);
    const { user } = renderOwner();
    await ownerReady();
    const before = fileButtonNames();
    vi.spyOn(window, "prompt").mockReturnValue(path);
    await user.click(button(TEXT.newFile));
    await expectAlert(phrase);
    expect(fileButtonNames()).toEqual(before);
    expect(editor("solution.py").value).toBe(STARTER_CONTENT);
  });

  it("이름 바꾸기: 연 파일의 경로를 바꾸고 편집기가 따라간다(글은 그대로)", async () => {
    const { user } = renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "print('바꾼 글')\n");
    vi.spyOn(window, "prompt").mockReturnValue("main.py");
    await user.click(button(TEXT.rename));
    expect(within(region("파일")).queryByRole("button", { name: "solution.py" })).toBeNull();
    expect(editor("main.py").value).toBe("print('바꾼 글')\n");
  });

  it("지우기: 확인을 거절하면 그대로 · 받아들이면 연 파일이 사라진다", async () => {
    const { user } = renderOwner();
    await ownerReady();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(button(TEXT.remove));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(within(region("파일")).getByRole("button", { name: "solution.py" })).toBeVisible();
    confirm.mockReturnValue(true);
    await user.click(button(TEXT.remove));
    expect(within(region("파일")).queryByRole("button", { name: "solution.py" })).toBeNull();
    expect(within(region("파일")).getByRole("button", { name: "pkg/util.py" })).toBeVisible();
  });

  it("폴더(pkg/)를 골라 지우면 그 아래 파일이 모두 사라진다", async () => {
    const { user } = renderOwner();
    await ownerReady();
    vi.spyOn(window, "prompt").mockReturnValue("pkg/second.py");
    await user.click(button(TEXT.newFile));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(within(region("파일")).getByRole("button", { name: "pkg/" }));
    await user.click(button(TEXT.remove));
    const names = fileButtonNames();
    expect(names).not.toContain("pkg/util.py");
    expect(names).not.toContain("pkg/second.py");
    expect(names).toContain("solution.py");
  });

  it("폴더(pkg/)를 골라 이름을 바꾸면 그 아래 파일이 모두 옮겨 간다", async () => {
    const { user } = renderOwner();
    await ownerReady();
    await user.click(within(region("파일")).getByRole("button", { name: "pkg/" }));
    vi.spyOn(window, "prompt").mockReturnValue("lib");
    await user.click(button(TEXT.rename));
    expect(within(region("파일")).getByRole("button", { name: "lib/util.py" })).toBeVisible();
    expect(within(region("파일")).queryByRole("button", { name: "pkg/util.py" })).toBeNull();
  });

  it("파일 하나가 256KB 를 넘게 쓰면 받지 않고 까닭을 알린다 — 편집기의 글은 앞의 것 그대로", async () => {
    renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "가".repeat(87_382));
    await expectAlert("256KB");
    expect(editor("solution.py").value).toBe(STARTER_CONTENT);
  });
});

// =====================================================================================================
describe("작업 화면 — 임시 저장", () => {
  it("쓴 것은 그 문제의 열쇠에 저장된다(판 · 파일 묶음)", async () => {
    renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "def fork_count(n):\n    return 2 ** n\n");
    await waitFor(() => {
      const draft = storedDraft();
      expect(draft?.version).toBe(1);
      expect(draft?.contentSha).toBe(CONTENT_SHA);
      expect(draft?.files.find((entry) => entry.path === "solution.py")?.content).toBe("def fork_count(n):\n    return 2 ** n\n");
    }, { timeout: 2000 });
    expect(storedDraft()?.files.map((entry) => entry.path)).not.toContain("conftest.py");
  });

  it("다시 열면(다시 그리면) 이어 쓴다", async () => {
    const first = renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "이어 쓸 글\n");
    await waitFor(() => expect(storedDraft()?.files.find((entry) => entry.path === "solution.py")?.content).toBe("이어 쓸 글\n"), { timeout: 2000 });
    first.view.unmount();

    renderOwner();
    await ownerReady();
    await waitFor(() => expect(editor("solution.py").value).toBe("이어 쓸 글\n"));
  });

  it("방문자에게는 저장된 것 대신 시작 코드가 보이고, 주인으로 확인되면 저장된 것으로 바뀐다", async () => {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "solution.py", content: "저장된 풀이\n" }] }));
    const owner = deferred<Response>();
    renderWorkspace({ owner: [() => owner.promise], problem: [ok(problemData())], submissions: [emptyHistory()] });
    expect((await findEditor("solution.py")).value).toBe(STARTER_CONTENT);
    owner.resolve(ownerYes());
    await ownerReady();
    await waitFor(() => expect(editor("solution.py").value).toBe("저장된 풀이\n"));
  });

  it("방문자의 화면에서는 저장하지 않는다", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    renderVisitor();
    await findEditor("solution.py");
    await new Promise((resolve) => setTimeout(resolve, 500));   // 저장을 늦춰 묶어도(300ms 까지) 지나가게
    expect(setItem.mock.calls.filter(([key]) => String(key).startsWith("practice.draft:"))).toEqual([]);
  });

  it("저장된 것이 깨졌으면 버리고 시작 코드로 열며 알린다", async () => {
    window.localStorage.setItem(DRAFT_KEY, "{broken");
    renderOwner();
    await ownerReady();
    await expectAlert(TEXT.draftDiscarded);
    expect(editor("solution.py").value).toBe(STARTER_CONTENT);
  });

  it("문제의 판이 바뀌었으면 쓰던 것을 그대로 두고 알린다", async () => {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "solution.py", content: "옛 판에서 쓴 풀이\n" }] }));
    renderOwner({}, problemData({ content_sha: CHANGED_SHA }));
    await ownerReady();
    await expectAlert(TEXT.problemChanged);
    expect(editor("solution.py").value).toBe("옛 판에서 쓴 풀이\n");
  });

  it("저장에 실패하면(용량) 알리고 계속 쓰게 한다 — 쓴 글은 화면에 남는다", async () => {
    renderOwner();
    await ownerReady();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    typeInto(editor("solution.py"), "저장되지 못할 글\n");
    await expectAlert(TEXT.saveFailed);
    expect(editor("solution.py").value).toBe("저장되지 못할 글\n");
    typeInto(editor("solution.py"), "저장되지 못할 글\n더 쓴다\n");
    expect(editor("solution.py").value).toBe("저장되지 못할 글\n더 쓴다\n");
  });

  it("문제마다 따로 — 다른 문제의 열쇠는 건드리지 않는다", async () => {
    const otherKey = "practice.draft:cs/os/process/practice/02-pipe";
    window.localStorage.setItem(otherKey, JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "pipe.py", content: "다른 문제" }] }));
    renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "이 문제의 글\n");
    await waitFor(() => expect(storedDraft()?.files.find((entry) => entry.path === "solution.py")?.content).toBe("이 문제의 글\n"), { timeout: 2000 });
    expect(JSON.parse(window.localStorage.getItem(otherKey)!).files).toEqual([{ path: "pipe.py", content: "다른 문제" }]);
    expect(editor("solution.py")).toBeVisible();
    expect(screen.queryByRole("button", { name: "pipe.py" })).toBeNull();
  });

  it("시작 코드로 되돌리기는 확인 뒤에만 — 거절하면 그대로, 받아들이면 시작 코드", async () => {
    const { user } = renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "버릴 글\n");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(button(TEXT.revert));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(editor("solution.py").value).toBe("버릴 글\n");
    confirm.mockReturnValue(true);
    await user.click(button(TEXT.revert));
    expect(editor("solution.py").value).toBe(STARTER_CONTENT);
    await waitFor(() => {
      const draft = storedDraft();
      expect(draft === null || draft.files.find((entry) => entry.path === "solution.py")?.content === STARTER_CONTENT).toBe(true);
    }, { timeout: 2000 });
  });
});

// =====================================================================================================
describe("작업 화면 — 제출", () => {
  it("제출하면 그 문제 경로와 일하던 파일만 보낸다 — 테스트 파일은 들지 않는다", async () => {
    const { user, callsOf } = renderOwner({ submit: [ok(verdictResult("failed"))] });
    await ownerReady();
    typeInto(editor("solution.py"), "def fork_count(n):\n    return 2 ** n\n");
    await user.click(button(TEXT.submit));
    await findRegion("채점 결과");
    const [submitCall] = callsOf("submit");
    const body = submitBodyOf(submitCall);
    expect(body.path).toBe(PROBLEM_PATH);
    expect([...body.files].sort((left, right) => left.path.localeCompare(right.path))).toEqual([
      { path: "pkg/util.py", content: "HELPER = 1  # 도우미\n" },
      { path: "solution.py", content: "def fork_count(n):\n    return 2 ** n\n" },
    ]);
    for (const test of TESTS) expect(body.files.map((entry) => entry.path)).not.toContain(test.path);
    expect(submitCall.body).not.toContain("테스트 표지");
  });

  it("도는 동안 '채점 중'이 보이고 다시 누를 수 없다 — 요청은 하나", async () => {
    const answer = deferred<Response>();
    const { user, callsOf } = renderOwner({ submit: [() => answer.promise] });
    await user.click(await ownerReady());
    expect(await screen.findByText(TEXT.submitting)).toBeVisible();
    expect(button(TEXT.submit)).toBeDisabled();
    await user.click(button(TEXT.submit));
    expect(callsOf("submit")).toHaveLength(1);
    answer.resolve(ok(verdictResult("passed")));
    await findRegion("채점 결과");
    expect(screen.queryByText(TEXT.submitting)).toBeNull();
    expect(button(TEXT.submit)).toBeEnabled();
  });

  it("판정이 나면 결과 — 판정 · 통과 수/전체 · 테스트마다 통과/실패와 메시지 · 출력 · 덮인 경로 · 걸린 시간", async () => {
    const result = verdictResult("failed", {
      tests: [
        { name: "test_solution.py::test_zero", outcome: "passed", message: null, duration_seconds: 0.01 },
        { name: "test_solution.py::test_many", outcome: "failed", message: "assert 0 == 8", duration_seconds: 0.02 },
        { name: "test_solution.py::test_big", outcome: "error", message: "NameError: x", duration_seconds: 0.03 },
      ],
      output: "== 3 tests, 1 passed ==\n끝 줄\n", overwritten_paths: ["conftest.py"], rejected_paths: ["data.bin"], duration_ms: 1234,
      reason: "tests failed",
    });
    const { user } = renderOwner({ submit: [ok(result)] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { name: VERDICT_LABEL.failed })).toBeVisible();
    expect(resultRegion).toHaveTextContent("통과 1 / 3");
    // P5(§25): 이름이 `test_solution.py::…` 라 그 파일의 묶음(list 이름 = 파일)에 든다
    const testItems = allGroupItems(resultRegion, "test_solution.py");
    expect(testItems).toHaveLength(3);
    expect(testItems[0]).toHaveTextContent("실패");
    expect(testItems[0]).toHaveTextContent("assert 0 == 8");
    expect(testItems[1]).toHaveTextContent("실패");
    expect(testItems[1]).toHaveTextContent("NameError: x");
    expect(testItems[2]).toHaveTextContent("test_solution.py::test_zero");
    expect(testItems[2]).toHaveTextContent("통과");
    expect(resultRegion).toHaveTextContent("== 3 tests, 1 passed ==");
    expect(resultRegion).toHaveTextContent("테스트가 덮어쓴 경로: conftest.py");
    expect(resultRegion).toHaveTextContent("러너가 받지 않은 경로: data.bin");
    expect(resultRegion).toHaveTextContent("까닭: tests failed");
    expect(resultRegion).toHaveTextContent("걸린 시간 1.2초");
    expect(resultRegion).not.toHaveTextContent(TEXT.truncated);
    expect(resultRegion).not.toHaveTextContent(TEXT.notRecorded);
  });

  it.each(Object.entries(VERDICT_LABEL) as [Verdict, string][])("판정 %s 는 결과의 제목 '%s'로 그린다 — 알림이 아니다", async (status, label) => {
    const { user } = renderOwner({ submit: [ok(verdictResult(status))] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { name: label })).toBeVisible();
    for (const text of Object.values(NOT_JUDGED_TEXT)) expect(alertTexts()).not.toContain(text);
  });

  it("출력이 잘렸으면 그렇다고 · recorded: false 면 '기록에는 남지 않았다'", async () => {
    const { user } = renderOwner({ submit: [ok(verdictResult("passed", { output_truncated: true, recorded: false, submission_id: null }))] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(resultRegion).toHaveTextContent(TEXT.truncated);
    expect(resultRegion).toHaveTextContent(TEXT.notRecorded);
  });

  const NOT_JUDGED_CASES: ReadonlyArray<[string, () => Reply, string]> = [
    ["429 runner_busy", () => fail(429, "runner_busy"), NOT_JUDGED_TEXT.runner_busy],
    ["429 runner_limit_reached", () => fail(429, "runner_limit_reached"), NOT_JUDGED_TEXT.runner_limit_reached],
    ["503 runner_unavailable", () => fail(503, "runner_unavailable"), NOT_JUDGED_TEXT.runner_unavailable],
    ["504 runner_timeout", () => fail(504, "runner_timeout"), NOT_JUDGED_TEXT.runner_timeout],
    ["502 problem_broken", () => fail(502, "problem_broken"), NOT_JUDGED_TEXT.problem_broken],
    ["422 invalid_submission", () => fail(422, "invalid_submission"), NOT_JUDGED_TEXT.invalid_submission],
    ["422 language_not_supported", () => fail(422, "language_not_supported"), NOT_JUDGED_TEXT.language_not_supported],
    ["503 backend_unreachable", () => fail(503, "backend_unreachable"), NOT_JUDGED_TEXT.backend_unreachable],
    ["fetch 의 거절", () => new TypeError("Failed to fetch"), NOT_JUDGED_TEXT.network_error],
    ["JSON 이 아닌 몸", () => new Response("<html>504 Gateway Time-out</html>", { status: 504 }), NOT_JUDGED_TEXT.unreadable_response],
  ];

  it.each(NOT_JUDGED_CASES)("판정이 나지 않은 %s 는 결과가 아니라 알림 — '실패'로 그리지 않는다", async (_label, reply, text) => {
    const { user } = renderOwner({ submit: [reply()] });
    await user.click(await ownerReady());
    await expectAlert(text);
    expect(screen.queryByRole("region", { name: "채점 결과" })).toBeNull();
    for (const label of Object.values(VERDICT_LABEL)) expect(screen.queryByRole("heading", { name: label })).toBeNull();
    expect(alertTexts()).not.toContain("실패");
    expect(button(TEXT.submit)).toBeEnabled();
  });

  it.each(NOT_JUDGED_CASES)("앞선 결과가 있을 때 %s 가 와도 앞선 결과를 지우지 않는다", async (_label, reply, text) => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { output: "앞선 출력 표지\n" })), reply()] });
    await user.click(await ownerReady());
    await findRegion("채점 결과");
    await user.click(button(TEXT.submit));
    await expectAlert(text);
    const resultRegion = region("채점 결과");
    expect(within(resultRegion).getByRole("heading", { name: VERDICT_LABEL.failed })).toBeVisible();
    expect(resultRegion).toHaveTextContent("앞선 출력 표지");
  });

  it("제출이 틀림(invalid_submission)의 까닭은 글자로 함께 보인다", async () => {
    const detail = "경로가 겹친다(같음 · 파일이면서 폴더 · 대소문자만 다름): a.py · A.py";
    const { user } = renderOwner({ submit: [fail(422, "invalid_submission", detail)] });
    await user.click(await ownerReady());
    await expectAlert(NOT_JUDGED_TEXT.invalid_submission);
    await expectAlert(detail);
  });

  it("backend 의 코드명은 화면 글자에 나오지 않는다", async () => {
    const replies = [fail(429, "runner_busy"), fail(503, "runner_unavailable"), fail(502, "problem_broken"), ok(verdictResult("memory_exceeded"))];
    const replyCount = replies.length;   // 가짜 경로가 replies 를 하나씩 꺼내 쓴다 — 수는 미리 센다
    const { user, callsOf } = renderOwner({ submit: replies });
    await user.click(await ownerReady());
    for (let round = 0; round < replyCount; round++) {
      if (round > 0) await user.click(button(TEXT.submit));
      await waitFor(() => {
        expect(callsOf("submit")).toHaveLength(round + 1);
        expect(screen.queryByText(TEXT.submitting)).toBeNull();
        expect(button(TEXT.submit)).toBeEnabled();
      });
      const text = document.body.textContent ?? "";
      for (const code of BACKEND_CODE_NAMES) expect(text, `${round}번째 응답 뒤`).not.toContain(code);
    }
    expect(within(region("채점 결과")).getByRole("heading", { name: VERDICT_LABEL.memory_exceeded })).toBeVisible();
  });

  it("판정이 나면 제출 기록을 다시 부른다", async () => {
    const { user, callsOf } = renderOwner({ submit: [ok(verdictResult("passed"))] });
    await user.click(await ownerReady());
    await findRegion("채점 결과");
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
  });

  it("화면을 떠난 뒤 늦게 온 답은 버린다 — 기록을 다시 부르지 않고 오류도 없다", async () => {
    const answer = deferred<Response>();
    const consoleError = vi.spyOn(console, "error");
    const { user, callsOf, view } = renderOwner({ submit: [() => answer.promise] });
    await user.click(await ownerReady());
    await screen.findByText(TEXT.submitting);
    const historyCallsBefore = callsOf("submissions").length;
    view.unmount();
    answer.resolve(ok(verdictResult("passed")));
    await settle();
    expect(callsOf("submissions")).toHaveLength(historyCallsBefore);
    expect(consoleError).not.toHaveBeenCalled();
  });
});

// =====================================================================================================
describe("작업 화면 — 글자로만(러너의 메시지 · 출력 · 파일 내용)", () => {
  const HOSTILE = {
    image: "<img src=x onerror=\"window.__hacked=1\">",
    script: "<script>window.__hacked=2</script>",
    heading: "# 제목인 척",
    link: "[누르세요](javascript:window.__hacked=3)",
  };

  it("결과의 메시지 · 출력 · 테스트 이름 · 까닭에 HTML · 마크다운이 있어도 요소로 그리지 않고 글자 그대로 보인다", async () => {
    const result = verdictResult("failed", {
      tests: [{ name: `test_x ${HOSTILE.image}`, outcome: "failed", message: `${HOSTILE.script}\n${HOSTILE.link}`, duration_seconds: 0.1 }],
      output: `${HOSTILE.heading}\n${HOSTILE.image}\n${HOSTILE.link}\n`, reason: HOSTILE.script,
    });
    const { user } = renderOwner({ submit: [ok(result)] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(resultRegion.querySelector("img, script, a, iframe")).toBeNull();
    expect(within(resultRegion).queryByRole("heading", { name: "제목인 척" })).toBeNull();
    for (const text of Object.values(HOSTILE)) expect(resultRegion.textContent).toContain(text);
    expect((window as unknown as { __hacked?: number }).__hacked).toBeUndefined();
  });

  it("모범 답안 · 지난 제출의 파일 내용도 글자로만 보인다", async () => {
    const hostileContent = `${HOSTILE.heading}\n${HOSTILE.image}\n${HOSTILE.script}\n`;
    const { user } = renderOwner({
      solution: [ok({ path: PROBLEM_PATH, content_sha: CONTENT_SHA, files: [{ path: "solution.py", content: hostileContent }] })],
    });
    await ownerReady();
    await user.click(button(TEXT.showSolution));
    const solution = await findRegion("모범 답안");
    expect(solution.querySelector("img, script, a")).toBeNull();
    expect(within(solution).queryByRole("heading", { name: "제목인 척" })).toBeNull();
    expect(solution.textContent).toContain(HOSTILE.image);
    expect(solution.textContent).toContain(HOSTILE.script);
  });
});

// =====================================================================================================
describe("작업 화면 — 제출 기록과 모범 답안(주인)", () => {
  const SUBMISSION_IDS = ["aaaaaaaa-0000-4000-8000-000000000002", "aaaaaaaa-0000-4000-8000-000000000001"];
  const history = () => ok({
    problem_path: PROBLEM_PATH,
    submissions: [submissionSummary(SUBMISSION_IDS[0], "passed", 3, 3, 2100), submissionSummary(SUBMISSION_IDS[1], "failed", 1, 3, 900)],
  });
  const SUBMITTED_FILES: PracticeFile[] = [{ path: "solution.py", content: "def fork_count(n):\n    return 2 ** n  # 지난 제출의 표지\n" }];

  function renderWithHistory(more: PracticeRouteScript = {}) {
    return renderWorkspace({ owner: [ownerYes()], problem: [ok(problemData())], submissions: [history(), history()], ...more });
  }

  it("제출 기록은 최근 것부터(받은 차례) — 판정 · 통과 수 · 걸린 시간", async () => {
    const { callsOf } = renderWithHistory();
    await ownerReady();
    const historyRegion = await findRegion("제출 기록");
    const entries = await within(historyRegion).findAllByRole("button");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent(VERDICT_LABEL.passed);
    expect(entries[0]).toHaveTextContent("통과 3 / 3");
    expect(entries[0]).toHaveTextContent("2.1초");
    expect(entries[1]).toHaveTextContent(VERDICT_LABEL.failed);
    expect(entries[1]).toHaveTextContent("통과 1 / 3");
    expect(callsOf("submissions")[0].url.searchParams.get("path")).toBe(PROBLEM_PATH);
  });

  it("한 건을 열면 그 번호로 부르고 그 결과를 '지난 제출'에 보인다", async () => {
    const detail = submissionDetail(SUBMISSION_IDS[1], "failed", SUBMITTED_FILES, { output: "지난 출력 표지\n" });
    const { user, callsOf } = renderWithHistory({ submission: [ok(detail)] });
    await ownerReady();
    const entries = await within(await findRegion("제출 기록")).findAllByRole("button");
    await user.click(entries[1]);
    const past = await findRegion("지난 제출");
    expect(callsOf("submission").map((call) => call.url.pathname)).toEqual([`/api/practice/submissions/${SUBMISSION_IDS[1]}`]);
    expect(within(past).getByRole("heading", { name: VERDICT_LABEL.failed })).toBeVisible();
    expect(past).toHaveTextContent("지난 출력 표지");
  });

  it("'이 제출을 편집기로'는 확인 뒤에만 쓰던 것을 그 제출의 파일로 바꾼다", async () => {
    const detail = submissionDetail(SUBMISSION_IDS[1], "failed", SUBMITTED_FILES);
    const { user } = renderWithHistory({ submission: [ok(detail)] });
    await ownerReady();
    typeInto(editor("solution.py"), "지금 쓰던 글\n");
    await user.click((await within(await findRegion("제출 기록")).findAllByRole("button"))[1]);
    const past = await findRegion("지난 제출");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(within(past).getByRole("button", { name: TEXT.toEditor }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(editor("solution.py").value).toBe("지금 쓰던 글\n");
    confirm.mockReturnValue(true);
    await user.click(within(past).getByRole("button", { name: TEXT.toEditor }));
    await waitFor(() => expect(editor("solution.py").value).toBe(SUBMITTED_FILES[0].content));
    expect(within(region("파일")).queryByRole("button", { name: "pkg/util.py" }), "묶음 전체가 그 제출의 것이 된다").toBeNull();
  });

  it("모범 답안: 그 경로로 불러 읽기 전용으로 보인다(편집할 곳이 없다)", async () => {
    const { user, callsOf } = renderWithHistory({
      solution: [ok({ path: PROBLEM_PATH, content_sha: CONTENT_SHA, files: [{ path: "solution.py", content: "def fork_count(n):\n    return 2 ** n  # 모범 답안 표지\n" }] })],
    });
    await user.click(await screen.findByRole("button", { name: TEXT.showSolution }));
    const solution = await findRegion("모범 답안");
    expect(callsOf("solution").map((call) => call.url.searchParams.get("path"))).toEqual([PROBLEM_PATH]);
    expect(solution).toHaveTextContent("모범 답안 표지");
    expect(within(solution).queryAllByRole("textbox").filter((box) => !(box as HTMLTextAreaElement).readOnly)).toEqual([]);
    expect(editor("solution.py").value, "모범 답안이 쓰던 것을 덮었다").toBe(STARTER_CONTENT);
  });

  it("모범 답안이 409 no_submission 이면 '먼저 제출해야 한다'", async () => {
    const { user } = renderWithHistory({ solution: [fail(409, "no_submission")] });
    await user.click(await screen.findByRole("button", { name: TEXT.showSolution }));
    await expectAlert(TEXT.noSubmission);
    expect(screen.queryByRole("region", { name: "모범 답안" })).toBeNull();
  });
});

// =====================================================================================================
// 리뷰에서 채택한 지적의 재현(P4 리뷰 1차) — 2 · 3 · 4 · 5 · 6
// =====================================================================================================
const LATER_SUBMISSION_ID = "bbbbbbbb-0000-4000-8000-000000000009";
const historyWith = (...submissions: ReturnType<typeof submissionSummary>[]) => ok({ problem_path: PROBLEM_PATH, submissions });
const ownerOnly = () => fail(403, "owner_only");
const queryRegion = (name: string) => screen.queryByRole("region", { name });
/** 기록 영역이 다 불렸을 때까지(첫 부름의 답이 그려짐) */
const historyLoaded = async () => {
  const historyRegion = await findRegion("제출 기록");
  await waitFor(() => expect(historyRegion).not.toHaveTextContent("기록을 불러오는 중…"));
  return historyRegion;
};

describe("작업 화면 — 판정을 모르는 채로 끝난 제출은 기록을 다시 부른다", () => {
  const UNKNOWN_CASES: ReadonlyArray<[string, () => Reply, string]> = [
    ["504 runner_timeout", () => fail(504, "runner_timeout"), NOT_JUDGED_TEXT.runner_timeout],
    ["fetch 의 거절(network_error)", () => new TypeError("Failed to fetch"), NOT_JUDGED_TEXT.network_error],
    ["JSON 이 아닌 몸(unreadable_response)", () => new Response("<html>504 Gateway Time-out</html>", { status: 504 }), NOT_JUDGED_TEXT.unreadable_response],
  ];

  it.each(UNKNOWN_CASES)("%s 이면 알림과 함께 기록을 한 번 다시 불러 새 줄을 보인다", async (_label, reply, text) => {
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submit: [reply()],
      submissions: [emptyHistory(), historyWith(submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3, 2500))],
    });
    await historyLoaded();
    expect(callsOf("submissions")).toHaveLength(1);
    await user.click(button(TEXT.submit));
    await expectAlert(text);
    await waitFor(() => expect(callsOf("submissions"), "모름으로 끝났는데 기록을 다시 부르지 않았다").toHaveLength(2));
    const rows = await within(region("제출 기록")).findAllByRole("button");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("통과 1 / 3");
    await settle();
    expect(callsOf("submissions"), "한 번만 다시 부른다").toHaveLength(2);
  });

  const REJECTION_CASES: ReadonlyArray<[string, () => Reply, string]> = [
    ["429 runner_busy", () => fail(429, "runner_busy"), NOT_JUDGED_TEXT.runner_busy],
    ["429 runner_limit_reached", () => fail(429, "runner_limit_reached"), NOT_JUDGED_TEXT.runner_limit_reached],
    ["503 runner_unavailable", () => fail(503, "runner_unavailable"), NOT_JUDGED_TEXT.runner_unavailable],
    ["502 problem_broken", () => fail(502, "problem_broken"), NOT_JUDGED_TEXT.problem_broken],
    ["422 invalid_submission", () => fail(422, "invalid_submission"), NOT_JUDGED_TEXT.invalid_submission],
    ["422 language_not_supported", () => fail(422, "language_not_supported"), NOT_JUDGED_TEXT.language_not_supported],
    ["503 backend_unreachable", () => fail(503, "backend_unreachable"), NOT_JUDGED_TEXT.backend_unreachable],
    ["413 request_body_too_large(submit_failed)", () => fail(413, "request_body_too_large"), NOT_JUDGED_TEXT.submit_failed],
  ];

  it.each(REJECTION_CASES)("확실히 채점되지 않은 거절 %s 에서는 기록을 다시 부르지 않는다", async (_label, reply, text) => {
    const { user, callsOf } = renderWorkspace({ owner: [ownerYes()], problem: [ok(problemData())], submit: [reply()], submissions: [emptyHistory()] });
    await historyLoaded();
    await user.click(button(TEXT.submit));
    await expectAlert(text);
    await settle();
    expect(callsOf("submissions")).toHaveLength(1);
  });
});

/** 방문자의 화면으로 돌아왔다 — 알림 · 편집과 단추 · 테스트 파일이 없다 */
async function expectRevokedToVisitor() {
  await expectAlert(TEXT.ownerRevoked);
  for (const name of [TEXT.submit, TEXT.newFile, TEXT.rename, TEXT.remove, TEXT.revert, TEXT.showSolution]) {
    expect(queryButton(name), name).toBeNull();
  }
  expect(editor("solution.py").readOnly).toBe(true);
  expect(queryRegion("테스트 파일")).toBeNull();
}

describe("작업 화면 — 제출 말고 다른 주인의 길에서 온 owner_only 도 방문자의 화면으로", () => {
  it("제출 기록(목록)이 403 owner_only 면", async () => {
    renderWorkspace({ owner: [ownerYes()], problem: [ok(problemData())], submissions: [ownerOnly()] });
    await ownerReady();
    await expectRevokedToVisitor();
  });

  it("지난 제출 한 건이 403 owner_only 면", async () => {
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [historyWith(submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3))],
      submission: [ownerOnly()],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    await expectRevokedToVisitor();
  });

  it("모범 답안이 403 owner_only 면", async () => {
    const { user } = renderOwner({ solution: [ownerOnly()] });
    await user.click(await screen.findByRole("button", { name: TEXT.showSolution }));
    await expectRevokedToVisitor();
  });
});

describe("작업 화면 — 권한이 거둬지면 주인 전용의 영역 넷(모범 답안 · 지난 제출 · 제출 기록 · 채점 결과)을 함께 거둔다", () => {
  const OWNER_ONLY_REGIONS = ["모범 답안", "지난 제출", "제출 기록", "채점 결과"];
  const FIRST_ID = "aaaaaaaa-0000-4000-8000-000000000002";
  const SECOND_ID = "aaaaaaaa-0000-4000-8000-000000000001";
  const rows = () => historyWith(submissionSummary(FIRST_ID, "passed", 3, 3), submissionSummary(SECOND_ID, "failed", 1, 3));
  const detail = () => ok(submissionDetail(FIRST_ID, "passed", [{ path: "solution.py", content: "지난 제출의 표지\n" }]));
  const solution = () => ok({ path: PROBLEM_PATH, content_sha: CONTENT_SHA, files: [{ path: "solution.py", content: "모범 답안 표지\n" }] });
  const WRITING = "쓰던 글 — 이 브라우저의 것\n";

  type User = ReturnType<typeof userEvent.setup>;
  async function openPast(user: User, index: number) {
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[index]);
  }
  async function openPastReady(user: User) {
    await openPast(user, 0);
    expect(await within(await findRegion("지난 제출")).findByText("지난 제출의 표지", { exact: false })).toBeVisible();
  }
  async function openSolution(user: User) {
    await user.click(button(TEXT.showSolution));
    expect(await findRegion("모범 답안")).toHaveTextContent("모범 답안 표지");
  }

  /** 영역 넷이 모두 사라졌다 — 쓰던 파일의 글은 읽기 전용으로 남는다 */
  async function expectOwnerOnlyRegionsGone() {
    await expectRevokedToVisitor();
    for (const name of OWNER_ONLY_REGIONS) expect(queryRegion(name), `${name} 영역이 남았다`).toBeNull();
    expect(document.body.textContent).not.toContain("모범 답안 표지");
    expect(document.body.textContent).not.toContain("지난 제출의 표지");
    expect(editor("solution.py").value, "쓰던 글은 읽기 전용으로 남는다").toBe(WRITING);
  }

  it("제출이 403 owner_only 일 때", async () => {
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [rows(), rows()], submission: [detail()], solution: [solution()],
      submit: [ok(verdictResult("failed")), ownerOnly()],
    });
    await ownerReady();
    typeInto(editor("solution.py"), WRITING);
    await openPastReady(user);
    await openSolution(user);
    await user.click(button(TEXT.submit));
    await findRegion("채점 결과");
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
    for (const name of OWNER_ONLY_REGIONS) expect(region(name), name).toBeVisible();
    await user.click(button(TEXT.submit));
    await expectOwnerOnlyRegionsGone();
  });

  it("판정 뒤 다시 부른 제출 기록이 403 owner_only 일 때", async () => {
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [rows(), ownerOnly()], submission: [detail()], solution: [solution()],
      submit: [ok(verdictResult("failed"))],
    });
    await ownerReady();
    typeInto(editor("solution.py"), WRITING);
    await openPastReady(user);
    await openSolution(user);
    await user.click(button(TEXT.submit));
    await expectOwnerOnlyRegionsGone();
  });

  it("지난 제출 한 건이 403 owner_only 일 때", async () => {
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [rows(), rows()], submission: [detail(), ownerOnly()], solution: [solution()],
      submit: [ok(verdictResult("failed"))],
    });
    await ownerReady();
    typeInto(editor("solution.py"), WRITING);
    await openPastReady(user);
    await openSolution(user);
    await user.click(button(TEXT.submit));
    await findRegion("채점 결과");
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
    await openPast(user, 1);
    await expectOwnerOnlyRegionsGone();
  });

  it("모범 답안이 403 owner_only 일 때", async () => {
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [rows(), rows()], submission: [detail()], solution: [solution(), ownerOnly()],
      submit: [ok(verdictResult("failed"))],
    });
    await ownerReady();
    typeInto(editor("solution.py"), WRITING);
    await openPastReady(user);
    await openSolution(user);
    await user.click(button(TEXT.submit));
    await findRegion("채점 결과");
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
    await user.click(button(TEXT.showSolution));
    await expectOwnerOnlyRegionsGone();
  });
});

describe("작업 화면 — 꼴을 다 갖춘 것만 결과다(깨진 성공 몸)", () => {
  const BROKEN_RESULTS: ReadonlyArray<[string, unknown]> = [
    ["status 만 있음(tests 등 없음)", { status: "failed" }],
    ["tests 가 없음", { ...verdictResult("failed"), tests: undefined }],
    ["tests 가 배열이 아님", { ...verdictResult("failed"), tests: "2 passed" }],
    ["duration_ms 가 수가 아님", { ...verdictResult("failed"), duration_ms: "1234" }],
    ["테스트 항목의 name 이 없음", { ...verdictResult("failed"), tests: [{ outcome: "passed", message: null, duration_seconds: 0.1 }] }],
    ["테스트 항목이 null", { ...verdictResult("failed"), tests: [null] }],
    ["overwritten_paths 가 없음", { ...verdictResult("failed"), overwritten_paths: undefined }],
  ];

  it.each(BROKEN_RESULTS)("제출의 200 성공 몸이 %s 이면 화면이 죽지 않고 '응답을 읽을 수 없다' — 앞선 결과는 그대로", async (_label, data) => {
    const { user } = renderOwner({ submit: [ok(verdictResult("passed", { output: "앞선 출력 표지\n" })), ok(data)] });
    await user.click(await ownerReady());
    await findRegion("채점 결과");
    await user.click(button(TEXT.submit));
    await expectAlert(NOT_JUDGED_TEXT.unreadable_response);
    const resultRegion = region("채점 결과");
    expect(within(resultRegion).getByRole("heading", { name: VERDICT_LABEL.passed })).toBeVisible();
    expect(resultRegion).toHaveTextContent("앞선 출력 표지");
  });

  const PAST_FAILED_TEXT = "지난 제출을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요.";
  const pastFiles = [{ path: "solution.py", content: "x\n" }];
  const BROKEN_DETAILS: ReadonlyArray<[string, unknown]> = [
    ["tests 가 없음", { ...submissionDetail(LATER_SUBMISSION_ID, "failed", pastFiles), tests: undefined }],
    ["files 가 없음", { ...submissionDetail(LATER_SUBMISSION_ID, "failed", pastFiles), files: undefined }],
    ["테스트 항목의 name 이 없음", submissionDetail(LATER_SUBMISSION_ID, "failed", pastFiles, { tests: [{ outcome: "failed", message: null, duration_seconds: 0.1 }] as never })],
    ["파일 항목의 content 가 없음", submissionDetail(LATER_SUBMISSION_ID, "failed", [{ path: "solution.py" }] as never)],
    ["duration_ms 가 수가 아님", submissionDetail(LATER_SUBMISSION_ID, "failed", pastFiles, { duration_ms: "900" as never })],
  ];

  it.each(BROKEN_DETAILS)("지난 제출 한 건의 몸이 %s 이면 결과로 그리지 않고 '불러오지 못했다'", async (_label, data) => {
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [historyWith(submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3))],
      submission: [ok(data)],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    await expectAlert(PAST_FAILED_TEXT);
    expect(within(region("지난 제출")).queryByRole("heading", { name: VERDICT_LABEL.failed })).toBeNull();
  });

  const HISTORY_FAILED_TEXT = "제출 기록을 불러오지 못했습니다.";
  const BROKEN_LISTS: ReadonlyArray<[string, unknown]> = [
    ["submissions 가 배열이 아님", { problem_path: PROBLEM_PATH, submissions: "none" }],
    ["passed_count 가 수가 아님", { problem_path: PROBLEM_PATH, submissions: [{ ...submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3), passed_count: "1" }] }],
    ["status 가 판정이 아님", { problem_path: PROBLEM_PATH, submissions: [{ ...submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3), status: "error" }] }],
    ["항목이 null", { problem_path: PROBLEM_PATH, submissions: [null] }],
  ];

  it.each(BROKEN_LISTS)("제출 기록의 몸이 %s 이면 줄을 그리지 않고 '불러오지 못했다'", async (_label, data) => {
    renderWorkspace({ owner: [ownerYes()], problem: [ok(problemData())], submissions: [ok(data)] });
    await ownerReady();
    const historyRegion = await historyLoaded();
    expect(historyRegion).toHaveTextContent(HISTORY_FAILED_TEXT);
    expect(within(historyRegion).queryAllByRole("button")).toEqual([]);
  });
});

describe("작업 화면 — 늦춘 저장(250ms)을 떠날 때 · 제출할 때 · 문제가 바뀔 때 마저 한다", () => {
  const SECOND_KEY = `practice.draft:${SECOND_PROBLEM_PATH}`;
  const solutionContentOf = (key: string) =>
    (JSON.parse(window.localStorage.getItem(key) ?? "null") as { files: PracticeFile[] } | null)?.files.find((entry) => entry.path === "solution.py")?.content;
  const secondProblem = () => problemData({ path: SECOND_PROBLEM_PATH, title: "pipe 잇기", starter: [{ path: "pipe.py", content: "B 의 시작 코드\n" }] });

  it("타이핑 직후 250ms 가 지나기 전에 화면을 떠나도(언마운트) 저장돼 있다", async () => {
    const { view } = renderOwner();
    await ownerReady();
    typeInto(editor("solution.py"), "떠나기 직전의 글\n");
    view.unmount();
    expect(solutionContentOf(DRAFT_KEY), "늦춰 둔 저장을 떠날 때 마저 하지 않았다").toBe("떠나기 직전의 글\n");
  });

  it("타이핑 직후 바로 제출하면 제출 몸과 저장된 값이 방금의 글이다", async () => {
    let storedWhenSubmitArrived: string | undefined;
    const { callsOf } = renderOwner({
      submit: [() => { storedWhenSubmitArrived = solutionContentOf(DRAFT_KEY); return ok(verdictResult("passed")); }],
    });
    await ownerReady();
    typeInto(editor("solution.py"), "방금의 글\n");
    fireEvent.click(button(TEXT.submit));
    expect(solutionContentOf(DRAFT_KEY), "제출할 때 늦춰 둔 저장을 마저 하지 않았다").toBe("방금의 글\n");
    await findRegion("채점 결과");
    expect(storedWhenSubmitArrived).toBe("방금의 글\n");
    expect(submitBodyOf(callsOf("submit")[0]).files.find((entry) => entry.path === "solution.py")?.content).toBe("방금의 글\n");
  });

  it("문제 A 에서 타이핑 직후 문제 B 로 바뀌면 A 의 열쇠에 A 의 글이 저장되고 B 의 열쇠는 건드리지 않는다", async () => {
    const secondDraft = JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "pipe.py", content: "B 에 저장돼 있던 글\n" }] });
    window.localStorage.setItem(SECOND_KEY, secondDraft);
    const { view } = renderWorkspace({
      owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(secondProblem())], submissions: [emptyHistory(), emptyHistory()],
    });
    await ownerReady();
    typeInto(editor("solution.py"), "A 에서 쓴 글\n");
    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    expect(solutionContentOf(DRAFT_KEY), "A 의 늦춰 둔 저장을 문제가 바뀔 때 마저 하지 않았다").toBe("A 에서 쓴 글\n");
    expect(window.localStorage.getItem(SECOND_KEY)).toBe(secondDraft);

    await waitFor(() => expect(editor("pipe.py").value).toBe("B 에 저장돼 있던 글\n"));
    await ownerReady();
    await new Promise((resolve) => setTimeout(resolve, 400));   // 늦춘 저장의 시간이 지나도
    expect(window.localStorage.getItem(SECOND_KEY), "B 의 열쇠를 건드렸다").toBe(secondDraft);
    expect(solutionContentOf(DRAFT_KEY)).toBe("A 에서 쓴 글\n");
  });

  it("A 에서 보낸 제출의 늦은 답은 B 의 화면에 그려지지 않는다(기록도 다시 부르지 않는다)", async () => {
    const answer = deferred<Response>();
    const { user, view, callsOf } = renderWorkspace({
      owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(secondProblem())], submissions: [emptyHistory(), emptyHistory()],
      submit: [() => answer.promise],
    });
    await user.click(await ownerReady());
    await screen.findByText(TEXT.submitting);
    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await findEditor("pipe.py");
    await ownerReady();
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
    answer.resolve(ok(verdictResult("passed", { problem_path: PROBLEM_PATH })));
    await settle();
    expect(queryRegion("채점 결과"), "A 의 답이 B 의 화면에 그려졌다").toBeNull();
    expect(screen.queryByText(TEXT.submitting)).toBeNull();
    expect(button(TEXT.submit)).toBeEnabled();
    expect(callsOf("submissions")).toHaveLength(2);
  });
});

describe("제출 기록 — 늦게 온 답", () => {
  it("기록 요청 둘이 겹치면 늦게 보낸 요청의 답만 그린다 — 먼저 보낸 요청의 옛 목록이 뒤늦게 와도 새 줄이 그대로 보인다", async () => {
    const firstHistory = deferred<Response>();
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submit: [ok(verdictResult("passed"))],
      submissions: [() => firstHistory.promise, historyWith(submissionSummary(LATER_SUBMISSION_ID, "passed", 3, 3, 2500))],
    });
    await user.click(await ownerReady());   // 첫 기록 요청은 아직 답하지 않았다
    await findRegion("채점 결과");
    await waitFor(() => expect(callsOf("submissions")).toHaveLength(2));
    const rows = await within(region("제출 기록")).findAllByRole("button");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("통과 3 / 3");

    firstHistory.resolve(emptyHistory());     // 먼저 보낸 요청이 옛(빈) 목록으로 뒤늦게 답한다
    await settle();
    const rowsAfter = within(region("제출 기록")).queryAllByRole("button");
    expect(rowsAfter, "먼저 보낸 기록 요청의 늦은 답이 새 목록을 덮었다").toHaveLength(1);
    expect(rowsAfter[0]).toHaveTextContent("통과 3 / 3");
  });

  type User = ReturnType<typeof userEvent.setup>;
  const REVOKE_CASES: ReadonlyArray<[string, () => PracticeRouteScript, (user: User, revokeHistory: (reply: Response) => void) => Promise<void>]> = [
    [
      "기록 목록",
      () => ({}),
      async (_user, revokeHistory) => { revokeHistory(ownerOnly()); },
    ],
    [
      "지난 제출 한 건",
      () => ({ submission: [ownerOnly()] }),
      async (user, revokeHistory) => {
        revokeHistory(historyWith(submissionSummary(LATER_SUBMISSION_ID, "failed", 1, 3)));
        await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
      },
    ],
    [
      "모범 답안",
      () => ({ solution: [ownerOnly()] }),
      async (user, revokeHistory) => {
        revokeHistory(emptyHistory());
        await historyLoaded();
        await user.click(button(TEXT.showSolution));
      },
    ],
  ];

  it.each(REVOKE_CASES)("%s 에서 owner_only 를 받아 권한이 거둬진 뒤 이미 보낸 제출의 판정이 와도 기록을 다시 부르지 않는다", async (_label, moreRoutes, revoke) => {
    const firstHistory = deferred<Response>();
    const answer = deferred<Response>();
    const { user, callsOf } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [() => firstHistory.promise],
      submit: [() => answer.promise], ...moreRoutes(),
    });
    await user.click(await ownerReady());
    await screen.findByText(TEXT.submitting);
    await revoke(user, (reply) => firstHistory.resolve(reply));
    await expectAlert(TEXT.ownerRevoked);
    const historyCallsAfterRevoke = callsOf("submissions").length;
    expect(historyCallsAfterRevoke).toBe(1);

    answer.resolve(ok(verdictResult("passed")));
    await settle();
    await settle();
    expect(callsOf("submissions"), "권한이 거둬진 뒤 판정이 왔다고 기록을 다시 불렀다").toHaveLength(historyCallsAfterRevoke);
  });
});

// =====================================================================================================
// P5(명세 ⑭ §25) — 채점 결과를 테스트 파일별로 묶는다(TESTING-practice.md 7 · 8절 "테스트 파일별 묶음")
// =====================================================================================================
describe("채점 결과 — 테스트 파일별로 묶는다", () => {
  const passedTest = (name: string): TestResult => ({ name, outcome: "passed", message: null, duration_seconds: 0.01 });
  const failedTest = (name: string, message: string): TestResult => ({ name, outcome: "failed", message, duration_seconds: 0.01 });

  /** 러너가 실제로 주는 꼴(p5 스모크의 judge 응답) — 구조와 동작의 파일이 섞여 온다 */
  const DESIGN_TESTS: TestResult[] = [
    passedTest("test_behavior::test_order_earns_one_percent_points"),
    failedTest("test_structure::test_layer_package_has_code[domain]", "domain 패키지에 코드가 없다 — 구조 표지"),
    failedTest("test_behavior::test_each_order_gets_its_own_id", "assert 1 == 2 — 동작 표지"),
    passedTest("test_structure::test_layer_dependency_direction[domain]"),
    passedTest("test_structure::test_layer_dependency_direction[api]"),
  ];

  /** 묶음의 list 하나의 줄 */
  const groupItems = allGroupItems;

  /** 접힌 묶음을 머리의 단추로 펼친다(전부 통과한 묶음은 처음엔 접혀 있다 — 아래 describe "통과한 묶음은 접는다") */
  function expandGroup(container: HTMLElement, head: string) {
    const toggle = within(container).getByRole("button", { name: head });
    expect(toggle, `${head} 는 처음에 접혀 있어야 한다`).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  }

  /** 묶음의 머리를 차례대로 본다 */
  function expectGroupHeadings(container: HTMLElement, level: number, names: string[]) {
    const headings = within(container).queryAllByRole("heading", { level });
    expect(headings, `h${level} 머리의 수`).toHaveLength(names.length);
    names.forEach((name, index) => expect(headings[index]).toHaveAccessibleName(name));
  }

  async function submitAndReadResult(tests: TestResult[], problem = problemData()) {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests }))] }, problem);
    await user.click(await ownerReady());
    return findRegion("채점 결과");
  }

  it("방금의 결과: 파일마다 머리(파일 이름 · 그 파일의 통과 수/전체) — 묶음은 처음 나온 차례, 묶음 안은 실패 → 통과(저마다 받은 차례)", async () => {
    const resultRegion = await submitAndReadResult(DESIGN_TESTS);
    expectGroupHeadings(resultRegion, 3, ["test_behavior — 통과 1 / 2", "test_structure — 통과 2 / 3"]);

    const behavior = groupItems(resultRegion, "test_behavior");
    expect(behavior).toHaveLength(2);
    expect(behavior[0]).toHaveTextContent("test_behavior::test_each_order_gets_its_own_id");
    expect(behavior[0]).toHaveTextContent("실패");
    expect(behavior[0]).toHaveTextContent("assert 1 == 2 — 동작 표지");
    expect(behavior[1]).toHaveTextContent("test_behavior::test_order_earns_one_percent_points");
    expect(behavior[1]).toHaveTextContent("통과");

    const structure = groupItems(resultRegion, "test_structure");
    expect(structure.map((item) => item.textContent)).toEqual([
      expect.stringContaining("test_structure::test_layer_package_has_code[domain]"),
      expect.stringContaining("test_structure::test_layer_dependency_direction[domain]"),
      expect.stringContaining("test_structure::test_layer_dependency_direction[api]"),
    ]);
    expect(structure[0]).toHaveTextContent("domain 패키지에 코드가 없다 — 구조 표지");

    // 전체의 수는 그대로(묶음의 수와 다른 값으로 — 머리의 글자가 이것을 대신하지 않게)
    expect(resultRegion).toHaveTextContent("통과 3 / 5");
    expect(within(resultRegion).queryByRole("list", { name: "테스트마다" }), "모두 묶였는데 묶지 않은 목록이 섰다").toBeNull();
  });

  it("지난 제출을 연 결과도 같은 규칙 — 머리는 판정의 제목(h3)보다 한 단 아래(h4)", async () => {
    const pastId = "cccccccc-0000-4000-8000-000000000001";
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [historyWith(submissionSummary(pastId, "failed", 3, 5))],
      submission: [ok(submissionDetail(pastId, "failed", [{ path: "solution.py", content: "x\n" }], { tests: DESIGN_TESTS }))],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    const past = await findRegion("지난 제출");
    await within(past).findByRole("heading", { name: VERDICT_LABEL.failed });
    expectGroupHeadings(past, 4, ["test_behavior — 통과 1 / 2", "test_structure — 통과 2 / 3"]);
    expect(groupItems(past, "test_behavior")).toHaveLength(2);
    expect(groupItems(past, "test_structure")).toHaveLength(3);
    expect(past).toHaveTextContent("통과 3 / 5");
  });

  it.each(["implementation", "design"])("문제의 갈래(kind: %s)와 상관없이 같은 묶음", async (kind) => {
    const resultRegion = await submitAndReadResult(DESIGN_TESTS, problemData({ kind }));
    expectGroupHeadings(resultRegion, 3, ["test_behavior — 통과 1 / 2", "test_structure — 통과 2 / 3"]);
  });

  it("앞부분은 처음 나온 :: 앞 — 받은 글자 그대로(.py 를 떼거나 붙이지 않는다)", async () => {
    const resultRegion = await submitAndReadResult([
      passedTest("test_api::TestOrder::test_create"),
      failedTest("test_solution.py::test_many", "assert 0 == 8"),
      passedTest("test_api::TestOrder::test_cancel"),
    ]);
    expectGroupHeadings(resultRegion, 3, ["test_api — 통과 2 / 2", "test_solution.py — 통과 0 / 1"]);
    expandGroup(resultRegion, "test_api — 통과 2 / 2");   // 전부 통과라 처음엔 접혀 있다 — 펼친 뒤 본다
    expect(groupItems(resultRegion, "test_api").map((item) => item.textContent)).toEqual([
      expect.stringContaining("test_api::TestOrder::test_create"),
      expect.stringContaining("test_api::TestOrder::test_cancel"),
    ]);
  });

  it(":: 이 없는 이름(또는 :: 앞이 빈 이름)은 묶지 않고 '테스트마다'에 한 줄씩 — 섞여 있으면 둘 다, 한 건도 빠지지 않는다", async () => {
    const tests = [
      passedTest("test_behavior::test_a"),
      failedTest("loose_test_without_separator", "느슨한 줄의 표지"),
      passedTest("test_structure::test_b"),
      passedTest("::starts_with_separator"),
      failedTest("test_behavior::test_c", "assert c"),
    ];
    const resultRegion = await submitAndReadResult(tests);
    expectGroupHeadings(resultRegion, 3, ["test_behavior — 통과 1 / 2", "test_structure — 통과 1 / 1"]);

    const loose = groupItems(resultRegion, "테스트마다");
    expect(loose.map((item) => item.textContent)).toEqual([
      expect.stringContaining("loose_test_without_separator"),
      expect.stringContaining("::starts_with_separator"),
    ]);
    expect(loose[0]).toHaveTextContent("실패");
    expect(loose[0]).toHaveTextContent("느슨한 줄의 표지");

    // 받은 수 = 그린 줄의 수 — 이름마다 정확히 한 줄(모든 묶음을 펼친 뒤 — test_structure 는 전부 통과라 접혀 있었다)
    expandGroup(resultRegion, "test_structure — 통과 1 / 1");
    const drawn =[...groupItems(resultRegion, "test_behavior"), ...groupItems(resultRegion, "test_structure"), ...loose];
    expect(drawn, "받은 테스트와 그린 줄의 수가 다르다").toHaveLength(tests.length);
    for (const test of tests) {
      expect(drawn.filter((item) => (item.textContent ?? "").includes(test.name)), test.name).toHaveLength(1);
    }
    expect(resultRegion).toHaveTextContent("통과 3 / 5");
  });

  it("하나도 묶이지 않으면 지금과 같은 꼴 — 머리 없이 '테스트마다'에 받은 차례로", async () => {
    const resultRegion = await submitAndReadResult([passedTest("first_loose"), failedTest("second_loose", "둘째 표지")]);
    expectGroupHeadings(resultRegion, 3, []);
    expect(groupItems(resultRegion, "테스트마다").map((item) => item.textContent)).toEqual([
      expect.stringContaining("first_loose"),
      expect.stringContaining("second_loose"),
    ]);
  });

  it("묶음의 머리(러너가 준 파일 이름)도 글자로만 — HTML 이 있어도 요소로 그리지 않는다", async () => {
    const hostileFile = "<img src=x onerror=\"window.__hacked=4\">";
    const resultRegion = await submitAndReadResult([passedTest(`${hostileFile}::test_a`)]);
    expectGroupHeadings(resultRegion, 3, [`${hostileFile} — 통과 1 / 1`]);
    expect(resultRegion.querySelector("img, script, a")).toBeNull();
    expect((window as unknown as { __hacked?: number }).__hacked).toBeUndefined();
  });

  it("owner_only 로 거둬지면 묶음도 채점 결과와 함께 사라진다", async () => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests: DESIGN_TESTS })), ownerOnly()] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expectGroupHeadings(resultRegion, 3, ["test_behavior — 통과 1 / 2", "test_structure — 통과 2 / 3"]);
    await user.click(button(TEXT.submit));
    await expectRevokedToVisitor();
    expect(queryRegion("채점 결과")).toBeNull();
    expect(document.body.textContent).not.toContain("test_structure");
  });
});

// =====================================================================================================
// P5 — 통과한 묶음은 접고 빈 메시지 칸은 그리지 않는다(TESTING-practice.md 7절 "테스트마다" · 8절 "접고 펴기")
// =====================================================================================================
describe("채점 결과 — 통과한 묶음은 접고, 빈 메시지 칸은 그리지 않는다", () => {
  const testOf = (name: string, outcome: string, message: string | null = null): TestResult => ({ name, outcome, message, duration_seconds: 0.01 });

  /** 실패가 맨 아래 묶음에 있는 결과 — 앞의 두 묶음은 전부 통과 */
  const BURIED_FAILURE: TestResult[] = [
    testOf("test_cost::test_a", "passed", ""),
    testOf("test_boundaries::test_b", "passed", ""),
    testOf("test_cost::test_c", "passed", ""),
    testOf("test_structure::test_d", "passed", ""),
    testOf("test_structure::test_e", "failed", "assert 묻힌 실패 표지"),
    testOf("test_boundaries::test_f", "passed", ""),
  ];
  const HEADS = ["test_cost — 통과 2 / 2", "test_boundaries — 통과 2 / 2", "test_structure — 통과 1 / 2"];

  const toggleOf = (container: HTMLElement, head: string) => within(container).getByRole("button", { name: head });
  /** 그 묶음의 list 가 문서에 없다 — 숨긴 것까지 찾아도 */
  const expectCollapsed = (container: HTMLElement, file: string, head: string) => {
    expect(toggleOf(container, head), head).toHaveAttribute("aria-expanded", "false");
    expect(within(container).queryByRole("list", { name: file, hidden: true }), `${file} 의 목록이 접혔는데 문서에 있다`).toBeNull();
  };
  const expectExpanded = (container: HTMLElement, file: string, head: string) => {
    expect(toggleOf(container, head), head).toHaveAttribute("aria-expanded", "true");
    expect(within(container).getByRole("list", { name: file }), `${file} 의 목록이 펼쳐졌는데 없다`).toBeVisible();
  };
  /** 줄 안에 글이 비거나 공백뿐인 요소 — 빈 메시지 칸(태그 · 클래스를 보지 않는다) */
  const blankElementsIn = (item: HTMLElement) =>
    [...item.querySelectorAll("*")].filter((element) => (element.textContent ?? "").trim() === "").map((element) => element.outerHTML);

  async function submitAndReadResult(tests: TestResult[], status: Verdict = "failed") {
    const { user } = renderOwner({ submit: [ok(verdictResult(status, { tests }))] });
    await user.click(await ownerReady());
    return { user, resultRegion: await findRegion("채점 결과") };
  }

  it("처음에는 전부 통과한 묶음은 접히고(목록이 문서에 없다) 실패가 있는 묶음만 펼친다 — 묶음의 차례는 처음 나온 차례 그대로", async () => {
    const { resultRegion } = await submitAndReadResult(BURIED_FAILURE);
    const headings = within(resultRegion).getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(HEADS);
    // 머리는 heading 그대로(이름도 같은 글자) · 그 안에 단추 하나
    headings.forEach((heading, index) => {
      expect(heading).toHaveAccessibleName(HEADS[index]);
      expect(within(heading).getAllByRole("button")).toHaveLength(1);
      expect(within(heading).getByRole("button")).toHaveAccessibleName(HEADS[index]);
    });
    expectCollapsed(resultRegion, "test_cost", HEADS[0]);
    expectCollapsed(resultRegion, "test_boundaries", HEADS[1]);
    expectExpanded(resultRegion, "test_structure", HEADS[2]);
    expect(resultRegion).not.toHaveTextContent("test_cost::test_a");
    expect(groupItemsOf(resultRegion, "test_structure")[0]).toHaveTextContent("assert 묻힌 실패 표지");
    expect(resultRegion).toHaveTextContent("통과 5 / 6");
  });

  const groupItemsOf = allGroupItems;

  it.each(["failed", "error", "skipped", "xfailed"])("passed 가 아닌 것(outcome %s) 하나만 있어도 그 묶음은 펼친다", async (outcome) => {
    const { resultRegion } = await submitAndReadResult([
      testOf("test_mixed::test_a", "passed"),
      testOf("test_mixed::test_b", outcome, "표지"),
      testOf("test_clean::test_c", "passed"),
    ]);
    expectExpanded(resultRegion, "test_mixed", "test_mixed — 통과 1 / 2");
    expectCollapsed(resultRegion, "test_clean", "test_clean — 통과 1 / 1");
  });

  it("누르면 그 묶음만 바뀌고(다른 묶음은 그대로) 다시 누르면 되돌아간다 — 접기와 펴기 둘 다", async () => {
    const { user, resultRegion } = await submitAndReadResult(BURIED_FAILURE);
    await user.click(toggleOf(resultRegion, HEADS[1]));
    expectExpanded(resultRegion, "test_boundaries", HEADS[1]);
    expect(groupItemsOf(resultRegion, "test_boundaries").map((item) => item.textContent)).toEqual([
      expect.stringContaining("test_boundaries::test_b"),
      expect.stringContaining("test_boundaries::test_f"),
    ]);
    expectCollapsed(resultRegion, "test_cost", HEADS[0]);
    expectExpanded(resultRegion, "test_structure", HEADS[2]);

    await user.click(toggleOf(resultRegion, HEADS[2]));   // 실패가 있는 묶음도 사람이 접을 수 있다
    expectCollapsed(resultRegion, "test_structure", HEADS[2]);
    expectExpanded(resultRegion, "test_boundaries", HEADS[1]);
    expectCollapsed(resultRegion, "test_cost", HEADS[0]);

    await user.click(toggleOf(resultRegion, HEADS[1]));
    await user.click(toggleOf(resultRegion, HEADS[2]));
    expectCollapsed(resultRegion, "test_boundaries", HEADS[1]);
    expectExpanded(resultRegion, "test_structure", HEADS[2]);
    // 차례는 접고 펴도 그대로
    expect(within(resultRegion).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(HEADS);
  });

  it("키보드로도 접고 편다(단추 요소 — Enter · Space)", async () => {
    const { user, resultRegion } = await submitAndReadResult(BURIED_FAILURE);
    toggleOf(resultRegion, HEADS[0]).focus();
    await user.keyboard("{Enter}");
    expectExpanded(resultRegion, "test_cost", HEADS[0]);
    await user.keyboard(" ");
    expectCollapsed(resultRegion, "test_cost", HEADS[0]);
  });

  it("묶지 않은 줄의 목록('테스트마다')은 전부 통과여도 접지 않는다 — 단추도 없다", async () => {
    const { resultRegion } = await submitAndReadResult([
      testOf("first_loose", "passed"),
      testOf("test_cost::test_a", "passed"),
      testOf("second_loose", "passed"),
    ], "passed");
    expect(within(resultRegion).getByRole("list", { name: "테스트마다" })).toBeVisible();
    expect(groupItemsOf(resultRegion, "테스트마다")).toHaveLength(2);
    expect(within(resultRegion).getAllByRole("button"), "단추는 묶음의 머리에만").toHaveLength(1);
    expectCollapsed(resultRegion, "test_cost", "test_cost — 통과 1 / 1");
  });

  it("한 건도 조용히 빠지지 않는다 — 접힌 채로는 머리의 m 합 + 묶지 않은 줄 = 받은 수, 모두 펼치면 받은 수 = 그린 줄의 수", async () => {
    const tests = [...BURIED_FAILURE, testOf("loose_one", "passed"), testOf("test_cost::test_g", "skipped", "건너뜀 표지")];
    const { user, resultRegion } = await submitAndReadResult(tests);
    const heads = within(resultRegion).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent ?? "");
    expect(heads).toEqual(["test_cost — 통과 2 / 3", "test_boundaries — 통과 2 / 2", "test_structure — 통과 1 / 2"]);
    const headTotal = heads.map((head) => Number(/\/ (\d+)$/.exec(head)?.[1])).reduce((sum, count) => sum + count, 0);
    expect(headTotal + groupItemsOf(resultRegion, "테스트마다").length, "머리의 m 합 + 묶지 않은 줄").toBe(tests.length);

    for (const toggle of within(resultRegion).getAllByRole("button", { expanded: false })) await user.click(toggle);
    const drawn = within(resultRegion).getAllByRole("listitem");
    expect(drawn, "모두 펼친 뒤 받은 테스트와 그린 줄의 수가 다르다").toHaveLength(tests.length);
    for (const test of tests) expect(drawn.filter((item) => (item.textContent ?? "").includes(test.name)), test.name).toHaveLength(1);
    expect(resultRegion).toHaveTextContent("통과 6 / 8");
  });

  it("전부 통과한 결과(판정 passed)는 묶음이 모두 접혀 머리들만 보인다", async () => {
    const tests = [testOf("test_cost::test_a", "passed", ""), testOf("test_boundaries::test_b", "passed"), testOf("test_cost::test_c", "passed")];
    const { resultRegion } = await submitAndReadResult(tests, "passed");
    expect(within(resultRegion).getByRole("heading", { level: 2, name: VERDICT_LABEL.passed })).toBeVisible();
    expect(within(resultRegion).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent))
      .toEqual(["test_cost — 통과 2 / 2", "test_boundaries — 통과 1 / 1"]);
    expect(within(resultRegion).getAllByRole("button", { expanded: false })).toHaveLength(2);
    expect(within(resultRegion).queryAllByRole("listitem", { hidden: true }), "접혔는데 줄이 문서에 있다").toEqual([]);
    expect(resultRegion).toHaveTextContent("통과 3 / 3");
  });

  it("다시 제출해 새 결과가 오면 처음 상태가 그 결과에 다시 적용된다 — 같은 파일 이름 · 같은 submission_id(null)여도 앞서 펴고 접은 것이 남지 않는다", async () => {
    const unrecorded = (output: string) => ok(verdictResult("failed", { tests: BURIED_FAILURE, output, recorded: false, submission_id: null }));
    const { user } = renderOwner({ submit: [unrecorded("첫 결과 표지\n"), unrecorded("둘째 결과 표지\n")] });
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    await waitFor(() => expect(resultRegion).toHaveTextContent("첫 결과 표지"));
    await user.click(toggleOf(resultRegion, HEADS[0]));   // 통과한 묶음을 펴고
    await user.click(toggleOf(resultRegion, HEADS[2]));   // 실패가 있는 묶음을 접는다
    expectExpanded(resultRegion, "test_cost", HEADS[0]);
    expectCollapsed(resultRegion, "test_structure", HEADS[2]);

    await user.click(button(TEXT.submit));
    await waitFor(() => expect(region("채점 결과")).toHaveTextContent("둘째 결과 표지"));
    const nextRegion = region("채점 결과");
    expectCollapsed(nextRegion, "test_cost", HEADS[0]);
    expectCollapsed(nextRegion, "test_boundaries", HEADS[1]);
    expectExpanded(nextRegion, "test_structure", HEADS[2]);
  });

  it("지난 제출도 같은 규칙(머리 h4) — 다른 지난 제출을 열면 처음 상태가 그 결과에 다시 적용된다", async () => {
    const firstId = "dddddddd-0000-4000-8000-000000000002";
    const secondId = "dddddddd-0000-4000-8000-000000000001";
    const pastFiles = [{ path: "solution.py", content: "x\n" }];
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())],
      submissions: [historyWith(submissionSummary(firstId, "failed", 5, 6), submissionSummary(secondId, "failed", 5, 6))],
      submission: [
        ok(submissionDetail(firstId, "failed", pastFiles, { tests: BURIED_FAILURE, output: "첫 지난 제출 표지\n" })),
        ok(submissionDetail(secondId, "failed", pastFiles, { tests: BURIED_FAILURE, output: "둘째 지난 제출 표지\n" })),
      ],
    });
    await ownerReady();
    const rows = await within(await historyLoaded()).findAllByRole("button");
    await user.click(rows[0]);
    const past = await findRegion("지난 제출");
    await waitFor(() => expect(past).toHaveTextContent("첫 지난 제출 표지"));
    expect(within(past).getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(HEADS);
    expectCollapsed(past, "test_cost", HEADS[0]);
    expectExpanded(past, "test_structure", HEADS[2]);
    await user.click(toggleOf(past, HEADS[0]));
    await user.click(toggleOf(past, HEADS[2]));
    expectExpanded(past, "test_cost", HEADS[0]);
    expectCollapsed(past, "test_structure", HEADS[2]);

    await user.click(within(region("제출 기록")).getAllByRole("button")[1]);
    await waitFor(() => expect(region("지난 제출")).toHaveTextContent("둘째 지난 제출 표지"));
    const nextPast = region("지난 제출");
    expectCollapsed(nextPast, "test_cost", HEADS[0]);
    expectCollapsed(nextPast, "test_boundaries", HEADS[1]);
    expectExpanded(nextPast, "test_structure", HEADS[2]);
  });

  // ---- 리뷰(P5 화면 · 실제 브라우저)의 반영: 묶음의 이름은 어떤 글자든 같은 규칙 ----
  /** 자바스크립트 객체의 내장 이름 — 리뷰어의 재현(`review/p5-front/run/proto.cjs`)이 쓴 이름 그대로 */
  const PROTOTYPE_NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];

  it("묶음의 이름이 Object.prototype 의 이름이어도 전부 통과면 접혀 있고(aria-expanded=\"false\" · 목록 없음) 누르면 그 묶음만 펴진다", async () => {
    const tests = [...PROTOTYPE_NAMES, "test_ok"].map((file) => testOf(`${file}::test_a`, "passed"));
    const { user, resultRegion } = await submitAndReadResult(tests, "passed");
    const heads = [...PROTOTYPE_NAMES, "test_ok"].map((file) => `${file} — 통과 1 / 1`);
    expect(within(resultRegion).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(heads);
    for (const file of [...PROTOTYPE_NAMES, "test_ok"]) expectCollapsed(resultRegion, file, `${file} — 통과 1 / 1`);
    expect(within(resultRegion).queryAllByRole("listitem", { hidden: true }), "접혔는데 줄이 문서에 있다").toEqual([]);

    await user.click(toggleOf(resultRegion, "toString — 통과 1 / 1"));
    expectExpanded(resultRegion, "toString", "toString — 통과 1 / 1");
    for (const file of ["__proto__", "constructor", "hasOwnProperty", "valueOf", "test_ok"]) expectCollapsed(resultRegion, file, `${file} — 통과 1 / 1`);
    await user.click(toggleOf(resultRegion, "__proto__ — 통과 1 / 1"));
    expectExpanded(resultRegion, "__proto__", "__proto__ — 통과 1 / 1");
    await user.click(toggleOf(resultRegion, "__proto__ — 통과 1 / 1"));
    expectCollapsed(resultRegion, "__proto__", "__proto__ — 통과 1 / 1");
  });

  it.each(PROTOTYPE_NAMES)("묶음 %s 에 통과가 아닌 것이 하나 있으면 처음부터 펼친다(aria-expanded=\"true\")", async (file) => {
    const { resultRegion } = await submitAndReadResult([
      testOf(`${file}::test_a`, "passed"),
      testOf(`${file}::test_b`, "failed", "내장 이름 묶음의 실패 표지"),
      testOf("test_ok::test_c", "passed"),
    ]);
    expectExpanded(resultRegion, file, `${file} — 통과 1 / 2`);
    expect(groupItemsOf(resultRegion, file)[0]).toHaveTextContent("내장 이름 묶음의 실패 표지");
    expectCollapsed(resultRegion, "test_ok", "test_ok — 통과 1 / 1");
  });

  it("이상한 꼴의 이름(같은 이름 둘 · :: 만 · :: 로 시작 · 빈 이름 · a:::b · 줄바꿈 · 3,000자)에서도 한 건도 빠지지 않는다 — key 경고도 없다", async () => {
    const consoleError = vi.spyOn(console, "error");
    const longGrouped = `long::${"x".repeat(3000)}`;
    const longLoose = "y".repeat(3000);
    const tests = [
      testOf("dup::same", "passed"),
      testOf("dup::same", "failed", "같은 이름 둘째 표지"),
      testOf("::", "passed"),
      testOf("::starts_with_separator", "passed"),
      testOf("", "failed", "빈 이름 표지"),
      testOf("a:::b", "passed"),
      testOf("multi\nline::test_x", "passed"),
      testOf("nl::first line\nsecond line", "passed"),
      testOf(longGrouped, "passed"),
      testOf(longLoose, "passed"),
    ];
    const { user, resultRegion } = await submitAndReadResult(tests);

    // 묶음: dup(2) · a(1 — 처음 :: 앞) · multi\nline(1) · nl(1) · long(1) / 묶지 않음: "::" · "::starts…" · "" · y×3000
    const heads = within(resultRegion).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent ?? "");
    expect(heads).toEqual(["dup — 통과 1 / 2", "a — 통과 1 / 1", "multi\nline — 통과 1 / 1", "nl — 통과 1 / 1", "long — 통과 1 / 1"]);
    const loose = groupItemsOf(resultRegion, "테스트마다");
    expect(loose, "묶지 않은 줄").toHaveLength(4);
    expect(loose[2]).toHaveTextContent("빈 이름 표지");
    expect(loose[3].textContent).toContain(longLoose);
    const headTotal = heads.map((head) => Number(/\/ (\d+)$/.exec(head)?.[1])).reduce((sum, count) => sum + count, 0);
    expect(headTotal + loose.length, "접힌 채로 머리의 m 합 + 묶지 않은 줄").toBe(tests.length);

    for (const toggle of within(resultRegion).getAllByRole("button", { expanded: false })) await user.click(toggle);
    const drawn = within(resultRegion).getAllByRole("listitem");
    expect(drawn, "모두 펼친 뒤 받은 테스트와 그린 줄의 수가 다르다").toHaveLength(tests.length);
    const dupItems = groupItemsOf(resultRegion, "dup");
    expect(dupItems, "같은 이름 둘이 두 줄로 그려지지 않았다").toHaveLength(2);
    expect(dupItems[0]).toHaveTextContent("같은 이름 둘째 표지");
    expect(dupItems[1]).toHaveTextContent("통과");
    expect(groupItemsOf(resultRegion, "a")[0]).toHaveTextContent("a:::b");
    expect(drawn.filter((item) => (item.textContent ?? "").includes(longGrouped))).toHaveLength(1);
    expect(drawn.filter((item) => (item.textContent ?? "").includes("second line"))).toHaveLength(1);

    const keyWarnings = consoleError.mock.calls.map((call) => call.map(String).join(" ")).filter((text) => /key/i.test(text));
    expect(keyWarnings, "React 의 key 경고 — 줄이 겹치거나 사라질 수 있다").toEqual([]);
  });

  /** 메시지가 없음 · 빈 글자 · 공백뿐 — 줄에 빈 칸을 그리지 않는다 */
  const EMPTY_MESSAGES: ReadonlyArray<[string, string | null]> = [["null", null], ["빈 글자", ""], ["공백뿐", "  \n\t "]];

  it.each(EMPTY_MESSAGES)("메시지가 %s 이면 묶인 줄 · 묶지 않은 줄 모두 메시지 칸을 그리지 않는다 — 통과 · 실패 둘 다", async (_label, message) => {
    const { resultRegion } = await submitAndReadResult([
      testOf("test_group::test_passed", "passed", message),
      testOf("test_group::test_failed", "failed", message),
      testOf("loose_passed", "passed", message),
      testOf("loose_failed", "failed", message),
    ]);
    const items = [...groupItemsOf(resultRegion, "test_group"), ...groupItemsOf(resultRegion, "테스트마다")];
    expect(items).toHaveLength(4);
    for (const item of items) expect(blankElementsIn(item), `${item.textContent} 에 빈 칸`).toEqual([]);
  });

  it("메시지가 있으면 지금처럼 글자로 — 빈 메시지 줄과 섞여도 글이 있는 줄만 메시지를 갖는다", async () => {
    const { resultRegion } = await submitAndReadResult([
      testOf("test_group::test_empty", "passed", ""),
      testOf("test_group::test_failed", "failed", "assert 남는 메시지 표지"),
      testOf("loose_failed", "failed", "  앞뒤 공백도 그대로 표지  "),
    ]);
    const [failedItem, emptyItem] = groupItemsOf(resultRegion, "test_group");
    expect(blankElementsIn(emptyItem)).toEqual([]);
    expect(failedItem).toHaveTextContent("assert 남는 메시지 표지");
    expect(blankElementsIn(failedItem)).toEqual([]);
    const [looseItem] = groupItemsOf(resultRegion, "테스트마다");
    expect(looseItem.textContent).toContain("  앞뒤 공백도 그대로 표지  ");
  });

  it("지난 제출의 줄도 빈 메시지 칸을 그리지 않는다", async () => {
    const pastId = "eeeeeeee-0000-4000-8000-000000000001";
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [historyWith(submissionSummary(pastId, "failed", 2, 3))],
      submission: [ok(submissionDetail(pastId, "failed", [{ path: "solution.py", content: "x\n" }], {
        tests: [testOf("test_group::test_a", "passed", ""), testOf("test_group::test_b", "failed", "  "), testOf("loose_c", "passed", "")],
      }))],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    const past = await findRegion("지난 제출");
    const items = await waitFor(() => [...groupItemsOf(past, "test_group"), ...groupItemsOf(past, "테스트마다")]);
    expect(items).toHaveLength(3);
    for (const item of items) expect(blankElementsIn(item), `${item.textContent} 에 빈 칸`).toEqual([]);
  });
});

// =====================================================================================================
// P5(명세 ⑭ §25) — 모범 답안과 나란히 보기(TESTING-practice.md 7 · 8절 "모범 답안과 나란히")
// =====================================================================================================
describe("모범 답안과 나란히 보기", () => {
  const SIDE = "모범 답안과 나란히";
  const MINE = "내 파일";
  const THEIRS = "모범 답안 파일";
  const TOGGLE = "나란히 보기";
  const MODEL_SOLUTION = "def fork_count(n):\n    return 2 ** n  # 모범 답안 표지\n";
  const solutionWith = (files: PracticeFile[]) => ok({ path: PROBLEM_PATH, content_sha: CONTENT_SHA, files });
  /** 시작 코드(solution.py · pkg/util.py)와 견줄 모범 답안 — 대문자로 시작하는 경로 · 폴더 안의 경로 · 같은 것 · 다른 것 */
  const MODEL_FILES: PracticeFile[] = [
    { path: "solution.py", content: MODEL_SOLUTION },
    { path: "pkg/util.py", content: "HELPER = 1  # 도우미\n" },
    { path: "domain/order.py", content: "class Order:  # 도메인 표지\n    pass\n" },
    { path: "README.md", content: "# 읽어 보기 표지\n" },
  ];

  type User = ReturnType<typeof userEvent.setup>;
  async function openSideBySide(user: User) {
    await user.click(await screen.findByRole("button", { name: TEXT.showSolution }));
    const solution = await findRegion("모범 답안");
    const toggle = within(solution).getByRole("button", { name: TOGGLE });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    return findRegion(SIDE);
  }

  /** 경로마다의 단추를 차례대로 본다(이름 = `<경로> — <표시>`) */
  function expectRows(names: string[]) {
    const rows = within(region(SIDE)).getAllByRole("button");
    expect(rows.map(nameOf), "경로의 줄").toHaveLength(names.length);
    names.forEach((name, index) => expect(rows[index]).toHaveAccessibleName(name));
  }
  const sideRow = (name: string) => within(region(SIDE)).getByRole("button", { name });

  it("모범 답안 영역의 '나란히 보기'를 켜면 나란히 보기가 더해지고(읽기 전용 목록은 그대로) 다시 누르면 접힌다", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
    await openSideBySide(user);
    const solution = region("모범 답안");
    expect(region(SIDE)).toBeVisible();
    expect(solution).toHaveTextContent("읽어 보기 표지");
    const toggle = within(solution).getByRole("button", { name: TOGGLE });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(queryRegion(SIDE)).toBeNull();
    expect(region("모범 답안"), "지금의 읽기 전용 보기는 남는다").toHaveTextContent("도메인 표지");
  });

  it("나란히 보기는 모범 답안 영역 밖, 작업 화면의 맨 아래 — 다른 영역이 모두 문서 차례로 그 앞에 온다", async () => {
    const pastId = "eeeeeeee-0000-4000-8000-000000000001";
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submit: [ok(verdictResult("failed"))],
      submissions: [historyWith(submissionSummary(pastId, "failed", 1, 2)), historyWith(submissionSummary(pastId, "failed", 1, 2))],
      submission: [ok(submissionDetail(pastId, "failed", [{ path: "solution.py", content: "지난 제출 표지\n" }]))],
      solution: [solutionWith(MODEL_FILES)],
    });
    await user.click(await ownerReady());
    await findRegion("채점 결과");
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    await findRegion("지난 제출");
    const side = await openSideBySide(user);

    expect(region("모범 답안").contains(side), "나란히 보기가 모범 답안 영역 안에 있다").toBe(false);
    const others = screen.getAllByRole("region").filter((element) => element !== side && !side.contains(element));
    expect(others.map((element) => element.getAttribute("aria-label"))).toEqual(
      expect.arrayContaining(["문제", "파일", "테스트 파일", "제출 기록", "편집기", "채점 결과", "지난 제출", "모범 답안"]),
    );
    for (const other of others) {
      const position = other.compareDocumentPosition(side);
      expect(position & Node.DOCUMENT_POSITION_FOLLOWING, `${other.getAttribute("aria-label")} 영역이 나란히 보기 뒤에 있다`).toBeTruthy();
      expect(position & Node.DOCUMENT_POSITION_CONTAINED_BY, `${other.getAttribute("aria-label")} 영역이 나란히 보기를 품는다`).toBeFalsy();
    }
  });

  describe("켜면 그 영역이 보이게 스크롤한다", () => {
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    afterEach(() => {
      if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    it("scrollIntoView 가 있으면 나란히 보기 영역에 부른다", async () => {
      const scrollIntoView = vi.fn();
      Object.defineProperty(Element.prototype, "scrollIntoView", { value: scrollIntoView, configurable: true, writable: true });
      const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
      const side = await openSideBySide(user);
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(scrollIntoView.mock.contexts, "나란히 보기 영역에 부르지 않았다").toContain(side);
    });

    it("scrollIntoView 가 없는 환경에서도 깨지지 않고 영역이 선다", async () => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      const consoleError = vi.spyOn(console, "error");
      const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
      expect(await openSideBySide(user)).toBeVisible();
      expect(consoleError).not.toHaveBeenCalled();
    });
  });

  it("모범 답안의 '닫기'를 누르면 나란히 보기도 사라지고, 다시 열면 꺼진 상태로 시작한다", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES), solutionWith(MODEL_FILES)] });
    await openSideBySide(user);
    await user.click(within(region("모범 답안")).getByRole("button", { name: "닫기" }));
    expect(queryRegion("모범 답안")).toBeNull();
    expect(queryRegion(SIDE), "모범 답안을 닫았는데 나란히 보기가 남았다").toBeNull();

    await user.click(button(TEXT.showSolution));
    const solution = await findRegion("모범 답안");
    expect(within(solution).getByRole("button", { name: TOGGLE })).toHaveAttribute("aria-pressed", "false");
    expect(queryRegion(SIDE)).toBeNull();
  });

  it("열린 채 '모범 답안 보기'를 다시 눌러 새로 불러와도 꺼진 상태로 시작한다", async () => {
    const { user, callsOf } = renderOwner({ solution: [solutionWith(MODEL_FILES), solutionWith(MODEL_FILES)] });
    await openSideBySide(user);
    await user.click(button(TEXT.showSolution));
    await waitFor(() => expect(callsOf("solution")).toHaveLength(2));
    const solution = await findRegion("모범 답안");
    await waitFor(() => expect(within(solution).getByRole("button", { name: TOGGLE })).toHaveAttribute("aria-pressed", "false"));
    expect(queryRegion(SIDE), "새로 불러왔는데 켜짐이 남았다").toBeNull();
  });

  it("두 쪽의 파일 경로를 합쳐 파일 트리의 차례로 — 경로마다 글자의 표시(내 것에만 · 모범 답안에만 · 같음 · 다름) · 테스트 파일은 들지 않는다", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
    await ownerReady();
    vi.spyOn(window, "prompt").mockReturnValue("notes.py");
    await user.click(button(TEXT.newFile));
    await openSideBySide(user);
    expectRows([
      "README.md — 모범 답안에만",
      "domain/order.py — 모범 답안에만",
      "notes.py — 내 것에만",
      "pkg/util.py — 같음",
      "solution.py — 다름",
    ]);
    const rowNames = within(region(SIDE)).getAllByRole("button").map(nameOf).join(" | ");
    for (const test of TESTS) expect(rowNames).not.toContain(test.path);
  });

  it("같음은 글자 그대로 같을 때만 — 끝 줄바꿈 하나만 달라도 다름", async () => {
    const { user } = renderOwner({
      solution: [solutionWith([{ path: "solution.py", content: STARTER_CONTENT }, { path: "pkg/util.py", content: "HELPER = 1  # 도우미" }])],
    });
    await openSideBySide(user);
    expectRows(["pkg/util.py — 다름", "solution.py — 같음"]);
  });

  it("처음에는 첫 경로를 고른 채 두 칸에 나란히 — 경로를 고르면 그 경로의 두 내용, 없는 쪽은 '없음'", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
    await ownerReady();
    vi.spyOn(window, "prompt").mockReturnValue("notes.py");
    await user.click(button(TEXT.newFile));
    typeInto(editor("notes.py"), "내 메모 표지\n");
    await openSideBySide(user);

    expect(sideRow("README.md — 모범 답안에만")).toHaveAttribute("aria-pressed", "true");
    expect(region(MINE)).toHaveTextContent("없음");
    expect(region(THEIRS)).toHaveTextContent("읽어 보기 표지");
    expect(region(THEIRS)).not.toHaveTextContent("없음");

    await user.click(sideRow("notes.py — 내 것에만"));
    expect(sideRow("notes.py — 내 것에만")).toHaveAttribute("aria-pressed", "true");
    expect(sideRow("README.md — 모범 답안에만")).toHaveAttribute("aria-pressed", "false");
    expect(region(MINE)).toHaveTextContent("내 메모 표지");
    expect(region(MINE)).not.toHaveTextContent("없음");
    expect(region(THEIRS)).toHaveTextContent("없음");

    await user.click(sideRow("solution.py — 다름"));
    expect(region(MINE)).toHaveTextContent("# 시작 코드");
    expect(region(MINE)).not.toHaveTextContent("모범 답안 표지");
    expect(region(THEIRS)).toHaveTextContent("모범 답안 표지");
    expect(region(THEIRS)).not.toHaveTextContent("# 시작 코드");
  });

  it("왼쪽은 지난 제출이 아니라 쓰던 묶음 — 편집기에서 고치면(타이핑 · 지우기) 왼쪽과 표시가 따라 바뀐다", async () => {
    const pastId = "dddddddd-0000-4000-8000-000000000001";
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemData())], submissions: [historyWith(submissionSummary(pastId, "failed", 1, 2))],
      submission: [ok(submissionDetail(pastId, "failed", [{ path: "solution.py", content: "지난 제출의 글 표지\n" }]))],
      solution: [solutionWith(MODEL_FILES)],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    await within(await findRegion("지난 제출")).findByText("지난 제출의 글 표지", { exact: false });
    await openSideBySide(user);

    await user.click(sideRow("solution.py — 다름"));
    expect(region(MINE)).toHaveTextContent("# 시작 코드");
    expect(region(MINE), "왼쪽이 지난 제출이다").not.toHaveTextContent("지난 제출의 글 표지");

    typeInto(editor("solution.py"), MODEL_SOLUTION);
    await waitFor(() => expect(sideRow("solution.py — 같음")).toHaveAttribute("aria-pressed", "true"));
    expect(region(MINE)).toHaveTextContent("모범 답안 표지");

    vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(within(region("파일")).getByRole("button", { name: "pkg/util.py" }));
    await user.click(button(TEXT.remove));
    await waitFor(() => expect(sideRow("pkg/util.py — 모범 답안에만")).toBeVisible());
  });

  it("읽기 전용 — 편집할 곳이 없고, 켜고 고르는 것이 쓰던 묶음 · 임시 저장 · 편집기에 연 파일을 바꾸지 않는다", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] });
    await ownerReady();
    typeInto(editor("solution.py"), "쓰던 글\n");
    await waitFor(() => expect(storedDraft()?.files.find((entry) => entry.path === "solution.py")?.content).toBe("쓰던 글\n"), { timeout: 2000 });
    const storedBefore = window.localStorage.getItem(DRAFT_KEY);
    const filesBefore = fileButtonNames();

    const side = await openSideBySide(user);
    for (const row of within(side).getAllByRole("button")) await user.click(row);
    expect(within(side).queryAllByRole("textbox")).toEqual([]);
    expect(side.querySelector("[contenteditable='true'], textarea, input")).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 400));   // 늦춘 저장의 시간이 지나도
    expect(window.localStorage.getItem(DRAFT_KEY), "임시 저장이 바뀌었다").toBe(storedBefore);
    expect(fileButtonNames(), "쓰던 묶음이 바뀌었다").toEqual(filesBefore);
    expect(editor("solution.py").value).toBe("쓰던 글\n");
    expect(screen.queryByRole("textbox", { name: "README.md" }), "고른 경로가 편집기에 열렸다").toBeNull();
  });

  it("두 쪽의 파일 내용은 글자로만 — HTML 이 있어도 요소로 그리지 않는다", async () => {
    const hostile = "<img src=x onerror=\"window.__hacked=5\">\n<script>window.__hacked=6</script>\n# 제목인 척\n";
    const { user } = renderOwner({ solution: [solutionWith([{ path: "solution.py", content: `모범 ${hostile}` }])] });
    await ownerReady();
    typeInto(editor("solution.py"), `내 것 ${hostile}`);
    const side = await openSideBySide(user);
    await user.click(sideRow("solution.py — 다름"));
    expect(side.querySelector("img, script, a, iframe")).toBeNull();
    expect(within(side).queryByRole("heading", { name: "제목인 척" })).toBeNull();
    expect(region(MINE).textContent).toContain("<img src=x onerror=\"window.__hacked=5\">");
    expect(region(THEIRS).textContent).toContain("<script>window.__hacked=6</script>");
    expect((window as unknown as { __hacked?: number }).__hacked).toBeUndefined();
  });

  it.each(["implementation", "design"])("문제의 갈래(kind: %s)와 상관없이 같은 화면", async (kind) => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)] }, problemData({ kind }));
    await openSideBySide(user);
    expectRows([
      "README.md — 모범 답안에만",
      "domain/order.py — 모범 답안에만",
      "pkg/util.py — 같음",
      "solution.py — 다름",
    ]);
  });

  it("owner_only 로 거둬지면 나란히 보기도 모범 답안과 함께 사라진다", async () => {
    const { user } = renderOwner({ solution: [solutionWith(MODEL_FILES)], submit: [ownerOnly()] });
    await openSideBySide(user);
    await user.click(button(TEXT.submit));
    await expectRevokedToVisitor();
    expect(queryRegion(SIDE)).toBeNull();
    expect(queryButton(TOGGLE)).toBeNull();
    expect(document.body.textContent).not.toContain("읽어 보기 표지");
  });

  it("모범 답안이 409 no_submission 이면 나란히 보기의 단추도 없다", async () => {
    const { user } = renderOwner({ solution: [fail(409, "no_submission")] });
    await user.click(await screen.findByRole("button", { name: TEXT.showSolution }));
    await expectAlert(TEXT.noSubmission);
    expect(queryButton(TOGGLE)).toBeNull();
    expect(queryRegion(SIDE)).toBeNull();
  });

  it("방문자에게는 나란히 보기가 없다", async () => {
    renderVisitor();
    await findEditor("solution.py");
    await settle();
    expect(queryButton(TOGGLE)).toBeNull();
    expect(queryRegion(SIDE)).toBeNull();
  });
});

// =====================================================================================================
// P7 — JavaScript · TypeScript 문제(TESTING-practice.md 7절 "판정의 까닭" · 8절 "파일" 의 새 파일 물음)
// =====================================================================================================

/** 러너의 판정 까닭(러너 README "응답" 표의 `reason` 낱말 전부)마다의 글 — 화면은 `까닭: <글>` 로 그리고 낱말은 내지 않는다.
 *  P7-2b: 문구는 문제의 언어에 묶이지 않는다(결과를 그리는 곳은 문제의 언어를 모른다 — Python · Node · JVM 어디서 와도 맞는 한 문장) */
const REASON_TEXT = {
  build_failed: "빌드 단계(컴파일 · 타입 검사)가 실패해 테스트를 돌리지 못했습니다 — 출력에서 컴파일러의 글을 확인해 주세요.",
  tool_failed: "테스트는 모두 통과했지만 테스트 도구가 오류로 끝나 통과로 치지 않았습니다 — 출력에서 오류를 확인해 주세요.",
  no_result: "테스트의 결과를 받지 못했습니다 — 테스트가 끝까지 돌지 않았거나 결과 파일이 깨졌습니다.",
  no_tests: "돈 테스트가 하나도 없습니다.",
  duplicate_tests: "같은 이름의 테스트 결과가 두 번 나왔습니다.",
  missing_tests: "돌아야 할 테스트 가운데 결과에 없는 것이 있습니다.",
  unexpected_tests: "문제에 없는 이름의 테스트가 결과에 있습니다.",
  skipped: "건너뛴 테스트가 있습니다 — 건너뛴 것은 통과로 치지 않습니다.",
} as const;
type RunnerReason = keyof typeof REASON_TEXT;
const RUNNER_REASONS = Object.keys(REASON_TEXT) as RunnerReason[];

/** TypeScript 의 타입 검사가 실패한 러너의 답(README: `incomplete` + `build_failed` · 결과 파일 없음 · `output` 에 컴파일러의 글) */
const COMPILER_OUTPUT = "solution.ts(2,3): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const buildFailedResult = () => verdictResult("incomplete", { reason: "build_failed", tests: [], output: COMPILER_OUTPUT, runtime: "runc" });

describe("판정의 까닭 — 러너의 낱말을 문장으로", () => {
  const PAST_ID = "ffffffff-0000-4000-8000-000000000001";
  const pastFiles = [{ path: "solution.ts", content: "export const x: number = \"a\";\n" }];

  /** 방금의 결과 영역 */
  async function submittedResultWith(reason: string | null, overrides: Parameters<typeof verdictResult>[1] = {}) {
    const { user } = renderOwner({ submit: [ok(verdictResult("incomplete", { reason, ...overrides }))] }, problemInLanguage("typescript"));
    await user.click(await ownerReady());
    return findRegion("채점 결과");
  }

  /** 지난 제출을 다시 연 결과 영역 */
  async function pastResultWith(reason: string | null, overrides: Parameters<typeof verdictResult>[1] = {}) {
    const { user } = renderWorkspace({
      owner: [ownerYes()], problem: [ok(problemInLanguage("typescript"))], submissions: [historyWith(submissionSummary(PAST_ID, "incomplete", 0, 0))],
      submission: [ok(submissionDetail(PAST_ID, "incomplete", pastFiles, { reason, ...overrides }))],
    });
    await ownerReady();
    await user.click((await within(await historyLoaded()).findAllByRole("button"))[0]);
    const past = await findRegion("지난 제출");
    await within(past).findByRole("heading", { name: VERDICT_LABEL.incomplete });
    return past;
  }

  const RESULT_PATHS = [["방금의 결과", submittedResultWith], ["지난 제출", pastResultWith]] as const;

  describe.each(RESULT_PATHS)("%s", (_label, resultWith) => {
    it.each(RUNNER_REASONS)("까닭 %s 는 문장으로 그리고 낱말은 보이지 않는다", async (reason) => {
      const resultRegion = await resultWith(reason);
      expect(resultRegion).toHaveTextContent(`까닭: ${REASON_TEXT[reason]}`);
      expect(resultRegion.textContent, `러너의 낱말 ${reason} 이 화면에 그대로 나왔다`).not.toContain(reason);
    });

    it("모르는 낱말(러너가 새로 더한 까닭)은 버리지 않고 낱말 그대로 보인다", async () => {
      const resultRegion = await resultWith("a_reason_added_later");
      expect(resultRegion).toHaveTextContent("까닭: a_reason_added_later");
    });

    it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])("자바스크립트 객체의 내장 이름(%s)도 모르는 낱말 — 그 낱말 그대로", async (reason) => {
      const consoleError = vi.spyOn(console, "error");
      const resultRegion = await resultWith(reason);
      expect(resultRegion).toHaveTextContent(`까닭: ${reason}`);
      expect(resultRegion.textContent).not.toContain("function");
      expect(consoleError).not.toHaveBeenCalled();
    });

    it("reason 이 null 이면 까닭의 줄이 없다", async () => {
      const resultRegion = await resultWith(null);
      expect(resultRegion).not.toHaveTextContent("까닭");
    });

    it("build_failed 의 컴파일러 글(output)이 글자 그대로 보인다 — 테스트가 없어도", async () => {
      const resultRegion = await resultWith("build_failed", { tests: [], output: COMPILER_OUTPUT });
      expect(resultRegion.textContent).toContain(COMPILER_OUTPUT);
      expect(within(resultRegion).queryByRole("list", { name: "테스트마다" }), "테스트가 0개인데 테스트의 줄이 섰다").toBeNull();
      expect(resultRegion).not.toHaveTextContent("통과 0 / 0");
    });
  });

  it("tool_failed — 테스트는 모두 통과로 왔어도 판정은 '끝까지 돌지 않았다'와 그 까닭(통과로 그리지 않는다)", async () => {
    const tests: TestResult[] = [
      { name: "solution.test.mjs::adds", outcome: "passed", message: null, duration_seconds: 0.01 },
      { name: "solution.test.mjs::outer::inner", outcome: "passed", message: null, duration_seconds: 0.01 },
    ];
    const { user } = renderOwner({ submit: [ok(verdictResult("incomplete", { reason: "tool_failed", tests, output: "# fail 1\n" }))] }, problemInLanguage("javascript"));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { level: 2, name: VERDICT_LABEL.incomplete })).toBeVisible();
    expect(within(resultRegion).queryByRole("heading", { level: 2, name: VERDICT_LABEL.passed })).toBeNull();
    expect(resultRegion).toHaveTextContent("통과 2 / 2");
    expect(resultRegion).toHaveTextContent(`까닭: ${REASON_TEXT.tool_failed}`);
  });

  it("TypeScript 의 build_failed — 러너의 답 그대로(테스트 0개 · 컴파일러의 글)를 방금의 결과로 그린다", async () => {
    const { user } = renderOwner({ submit: [ok(buildFailedResult())] }, problemInLanguage("typescript"));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { level: 2, name: VERDICT_LABEL.incomplete })).toBeVisible();
    expect(resultRegion).toHaveTextContent(`까닭: ${REASON_TEXT.build_failed}`);
    expect(resultRegion.textContent).toContain("error TS2322: Type 'string' is not assignable to type 'number'.");
    expect(resultRegion.textContent).not.toContain("build_failed");
  });

  // ---- P7-2b — Java · Kotlin 의 까닭: 같은 문구(언어마다 다른 문장을 두지 않는다) ----

  /** 한 언어 · 한 도구에만 맞는 말 — 까닭의 문구에 들면 다른 언어의 문제에서 틀린 말이 된다 */
  const LANGUAGE_BOUND_WORDS = ["TypeScript", "타입 검사만", "describe", "after 훅", "pytest", "node", "javac", "kotlinc", "JUnit"];

  it.each(RUNNER_REASONS)("까닭 %s 의 문구에는 한 언어 · 도구에만 맞는 말이 없다", async (reason) => {
    const resultRegion = await submittedResultWith(reason);
    const reasonLine = within(resultRegion).getByText(/^까닭: /);
    for (const word of LANGUAGE_BOUND_WORDS) {
      expect(reasonLine.textContent, `까닭 ${reason} 의 문구에 "${word}" 가 들었다 — 문제의 언어에 묶인 말`).not.toContain(word);
    }
  });

  /** Kotlin 의 컴파일 실패(README: `incomplete` + `build_failed` · 결과 파일 없음 · `output` 에 kotlinc 의 글) */
  const KOTLIN_COMPILER_OUTPUT = "lru/LruCache.kt:5:16: error: return type mismatch: expected 'Int', actual 'String'.\n";
  const JAVA_COMPILER_OUTPUT = "lru/LruCache.java:5: error: incompatible types: String cannot be converted to int\n        return \"0\";\n               ^\n1 error\n";

  it.each([
    ["java", JAVA_COMPILER_OUTPUT, "error: incompatible types: String cannot be converted to int"],
    ["kotlin", KOTLIN_COMPILER_OUTPUT, "error: return type mismatch: expected 'Int', actual 'String'."],
  ] as const)("%s 의 build_failed — 같은 문구와 컴파일러의 글(테스트 0개)", async (language, output, compilerLine) => {
    const { user } = renderOwner({ submit: [ok(verdictResult("incomplete", { reason: "build_failed", tests: [], output, runtime: "runc" }))] }, problemInLanguage(language));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { level: 2, name: VERDICT_LABEL.incomplete })).toBeVisible();
    expect(resultRegion).toHaveTextContent(`까닭: ${REASON_TEXT.build_failed}`);
    expect(resultRegion.textContent).toContain(compilerLine);
    expect(resultRegion.textContent).not.toContain("TypeScript");
    expect(resultRegion.textContent).not.toContain("build_failed");
    expect(resultRegion).not.toHaveTextContent("통과 0 / 0");
  });

  it.each(["java", "kotlin"] as const)("%s 의 tool_failed — 테스트는 모두 통과로 왔어도 '끝까지 돌지 않았다'와 같은 문구(describe · after 훅의 말이 없다)", async (language) => {
    const tests: TestResult[] = [
      { name: "lru.LruCacheTest::capacityIsThree()", outcome: "passed", message: null, duration_seconds: 0.01 },
      { name: "lru.LruCacheTest::Eviction::evictsOldest()", outcome: "passed", message: null, duration_seconds: 0.01 },
    ];
    const { user } = renderOwner({ submit: [ok(verdictResult("incomplete", { reason: "tool_failed", tests, output: "JUnit 런처가 0 이 아닌 코드로 끝났다\n" }))] }, problemInLanguage(language));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    expect(within(resultRegion).getByRole("heading", { level: 2, name: VERDICT_LABEL.incomplete })).toBeVisible();
    expect(within(resultRegion).queryByRole("heading", { level: 2, name: VERDICT_LABEL.passed })).toBeNull();
    expect(resultRegion).toHaveTextContent("통과 2 / 2");
    expect(resultRegion).toHaveTextContent(`까닭: ${REASON_TEXT.tool_failed}`);
    expect(resultRegion.textContent).not.toContain("describe");
    expect(resultRegion.textContent).not.toContain("after 훅");
  });
});

describe("채점 결과 — JVM(Java · Kotlin)의 테스트 이름도 처음 :: 앞으로 묶는다", () => {
  const passedTest = (name: string): TestResult => ({ name, outcome: "passed", message: null, duration_seconds: 0.01 });
  const failedTest = (name: string, message: string): TestResult => ({ name, outcome: "failed", message, duration_seconds: 0.01 });

  /** 러너 README 의 꼴: `<최상위 테스트 클래스의 온전한 이름>::<중첩 클래스들>::<테스트 이름>` — 매개변수의 타입 · `[번호]` · Kotlin 의 공백 든 이름 그대로 */
  const JVM_TESTS: TestResult[] = [
    passedTest("lru.LruCacheTest::Eviction::evictsOldest()"),
    failedTest("lru.LruCacheTest::valued(int)[1]", "expected: <1> but was: <0> — 매개변수 표지"),
    failedTest("lru.LruCacheTest::GetIsNotARead::get moves the key to most recent()", "expected: <[b, a]> but was: <[a, b]> — Kotlin 표지"),
    passedTest("lru.HelperTest::works()"),
    passedTest("lru.LruCacheTest::valued(int)[2]"),
  ];

  it.each(["java", "kotlin"] as const)("%s 문제: 묶음의 제목은 클래스의 온전한 이름(lru.LruCacheTest) · 줄의 글에 중첩 클래스와 메서드가 그대로 보인다", async (language) => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests: JVM_TESTS }))] }, problemInLanguage(language));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");

    const headings = within(resultRegion).queryAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["lru.LruCacheTest — 통과 2 / 4", "lru.HelperTest — 통과 1 / 1"]);

    const lruItems = allGroupItems(resultRegion, "lru.LruCacheTest");
    expect(lruItems.map((item) => item.textContent)).toEqual([
      expect.stringContaining("lru.LruCacheTest::valued(int)[1]"),
      expect.stringContaining("lru.LruCacheTest::GetIsNotARead::get moves the key to most recent()"),
      expect.stringContaining("lru.LruCacheTest::Eviction::evictsOldest()"),
      expect.stringContaining("lru.LruCacheTest::valued(int)[2]"),
    ]);
    expect(lruItems[0]).toHaveTextContent("expected: <1> but was: <0> — 매개변수 표지");
    expect(lruItems[1]).toHaveTextContent("expected: <[b, a]> but was: <[a, b]> — Kotlin 표지");

    // 전부 통과한 클래스는 접혀 있다 — 펼치면 그 줄이 있다
    const helperToggle = within(resultRegion).getByRole("button", { name: "lru.HelperTest — 통과 1 / 1" });
    expect(helperToggle).toHaveAttribute("aria-expanded", "false");
    expect(within(resultRegion).queryByRole("list", { name: "lru.HelperTest" })).toBeNull();
    fireEvent.click(helperToggle);
    expect(within(within(resultRegion).getByRole("list", { name: "lru.HelperTest" })).getAllByRole("listitem").map((item) => item.textContent))
      .toEqual([expect.stringContaining("lru.HelperTest::works()")]);

    // 묶음이 클래스 이름을 쪼개지 않았다(점 · 괄호 · 중첩 이름으로 묶음이 생기지 않는다) · 묶지 않은 줄이 없다
    expect(within(resultRegion).queryByRole("list", { name: "lru" })).toBeNull();
    expect(within(resultRegion).queryByRole("list", { name: "테스트마다" })).toBeNull();
    expect(resultRegion).toHaveTextContent("통과 3 / 5");
  });
});

describe("채점 결과 — Go 의 테스트 이름도 처음 :: 앞으로 묶는다", () => {
  /** 러너 README 의 꼴: `<패키지의 import 경로>::<조각>::<조각>…` — 하위 테스트 이름 안의 `:` 는 `\:` 로, `\` 는 `\\` 로 적혀 온다 */
  const GO_TESTS: TestResult[] = [
    { name: "lru::TestCacheEvicts", outcome: "failed", message: null, duration_seconds: 0.01 },
    { name: "lru::TestCacheEvicts::capacity_one", outcome: "failed", message: "용량 1 — 하위 테스트 표지", duration_seconds: 0.01 },
    { name: "lru/store::TestOpen", outcome: "passed", message: null, duration_seconds: 0.01 },
    { name: String.raw`lru::TestKeys::page\:\:home`, outcome: "passed", message: null, duration_seconds: 0.01 },
  ];

  it("묶음의 제목은 패키지(lru · lru/store) · 줄의 글에 하위 테스트와 \\: 가 든 이름이 글자 그대로 보인다", async () => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests: GO_TESTS }))] }, problemInLanguage("go"));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");

    const headings = within(resultRegion).queryAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["lru — 통과 1 / 3", "lru/store — 통과 1 / 1"]);
    const lruItems = allGroupItems(resultRegion, "lru");
    expect(lruItems.map((item) => item.textContent)).toEqual([
      expect.stringContaining("lru::TestCacheEvicts"),
      expect.stringContaining("lru::TestCacheEvicts::capacity_one"),
      expect.stringContaining(String.raw`lru::TestKeys::page\:\:home`),
    ]);
    expect(lruItems[1]).toHaveTextContent("용량 1 — 하위 테스트 표지");
    expect(within(resultRegion).queryByRole("list", { name: "테스트마다" })).toBeNull();
    expect(resultRegion).toHaveTextContent("통과 2 / 4");
  });
});

describe("채점 결과 — Rust 의 테스트 이름도 처음 :: 앞으로 묶는다", () => {
  /** 러너 README 의 꼴: `<테스트 파일 이름>::<모듈>::<함수>` */
  const RUST_TESTS: TestResult[] = [
    { name: "cache::evicts_the_oldest", outcome: "failed", message: "src/cache.rs:40:9: not yet implemented", duration_seconds: 0.01 },
    { name: "list::empty", outcome: "passed", message: null, duration_seconds: 0.01 },
    { name: "cache::eviction::capacity_one", outcome: "passed", message: null, duration_seconds: 0.01 },
  ];

  it("묶음의 제목은 테스트 파일(cache · list) · 줄의 글에 모듈과 함수가 그대로 보인다", async () => {
    const { user } = renderOwner({ submit: [ok(verdictResult("failed", { tests: RUST_TESTS }))] }, problemInLanguage("rust"));
    await user.click(await ownerReady());
    const resultRegion = await findRegion("채점 결과");
    const headings = within(resultRegion).queryAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["cache — 통과 1 / 2", "list — 통과 1 / 1"]);
    const cacheItems = allGroupItems(resultRegion, "cache");
    expect(cacheItems.map((item) => item.textContent)).toEqual([
      expect.stringContaining("cache::evicts_the_oldest"),
      expect.stringContaining("cache::eviction::capacity_one"),
    ]);
    expect(cacheItems[0]).toHaveTextContent("src/cache.rs:40:9: not yet implemented");
    expect(within(resultRegion).queryByRole("list", { name: "테스트마다" })).toBeNull();
  });
});

describe("새 파일의 물음 — 문제의 언어에 맞는 경로를 예로 든다", () => {
  /** java · kotlin 의 예는 러너의 JVM 거절 규칙(확장자를 뗀 이름이 `Test` 로 시작하거나 `Test` · `Tests` 로 끝나는 `.java` · `.kt`)에,
   *  go 의 예는 러너의 Go 거절 규칙(`*_test.go` · `go.work` · 폴더 `vendor` 등)에,
   *  rust 의 예는 러너의 Rust 거절 규칙(폴더 `tests` · 루트의 `build.rs` · `Cargo.toml` 등)에 걸리지 않는 이름 · cobol 은 모르는 언어 */
  const NEW_FILE_EXAMPLES = [
    ["python", "pkg/helper.py"],
    ["javascript", "lib/helper.mjs"],
    ["typescript", "lib/helper.ts"],
    ["java", "lru/Helper.java"],
    ["kotlin", "lru/Helper.kt"],
    ["go", "helper.go"],
    ["rust", "src/helper.rs"],
    ["cobol", "lib/helper"],
  ] as const;

  const problemOf = (language: string) =>
    language === "javascript" || language === "typescript" || language === "java" || language === "kotlin" || language === "go" || language === "rust"
      ? problemInLanguage(language) : problemData({ language });

  it.each(NEW_FILE_EXAMPLES)("%s 문제의 새 파일 물음은 '새 파일의 경로(예: %s)'", async (language, example) => {
    const { user } = renderOwner({}, problemOf(language));
    await ownerReady();
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    await user.click(button(TEXT.newFile));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(prompt).toHaveBeenCalledWith(`새 파일의 경로(예: ${example})`, "");
  });

  it.each([
    ["javascript", "solution.mjs"],
    ["typescript", "solution.ts"],
    ["java", "lru/LruCache.java"],
    ["kotlin", "lru/LruCache.kt"],
    ["go", "cache.go"],
    ["rust", "src/cache.rs"],
  ] as const)("%s 문제의 편집기는 그 언어로 연다(CodeEditor 의 language)", async (language, file) => {
    renderOwner({}, problemInLanguage(language));
    await ownerReady();
    expect(editor(file)).toHaveAttribute("data-language", language);
  });

  it("다른 언어의 문제로 옮기면(python → typescript) 편집기의 언어와 새 파일의 예가 따라 바뀐다", async () => {
    const { user, view } = renderWorkspace({
      owner: [ownerYes(), ownerYes()],
      problem: [ok(problemData()), ok(problemInLanguage("typescript", { path: SECOND_PROBLEM_PATH, title: "더하기(TS)" }))],
      submissions: [emptyHistory(), emptyHistory()],
    });
    await ownerReady();
    expect(editor("solution.py")).toHaveAttribute("data-language", "python");

    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await findEditor("solution.ts");
    await ownerReady();
    expect(editor("solution.ts")).toHaveAttribute("data-language", "typescript");
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    await user.click(button(TEXT.newFile));
    expect(prompt).toHaveBeenCalledWith("새 파일의 경로(예: lib/helper.ts)", "");
  });

  it("java 문제에서 kotlin 문제로 옮기면 편집기의 언어와 새 파일의 예가 따라 바뀐다(lru/Helper.java → lru/Helper.kt)", async () => {
    const { user, view } = renderWorkspace({
      owner: [ownerYes(), ownerYes()],
      problem: [ok(problemInLanguage("java")), ok(problemInLanguage("kotlin", { path: SECOND_PROBLEM_PATH, title: "LRU(Kotlin)" }))],
      submissions: [emptyHistory(), emptyHistory()],
    });
    await ownerReady();
    expect(editor("lru/LruCache.java")).toHaveAttribute("data-language", "java");
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    await user.click(button(TEXT.newFile));
    expect(prompt).toHaveBeenLastCalledWith("새 파일의 경로(예: lru/Helper.java)", "");

    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await findEditor("lru/LruCache.kt");
    await ownerReady();
    expect(editor("lru/LruCache.kt")).toHaveAttribute("data-language", "kotlin");
    await user.click(button(TEXT.newFile));
    expect(prompt).toHaveBeenLastCalledWith("새 파일의 경로(예: lru/Helper.kt)", "");
  });
});

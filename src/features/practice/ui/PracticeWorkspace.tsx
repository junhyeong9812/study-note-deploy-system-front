"use client";
/** 작업 화면 — 문제 글 | 파일 탭과 편집기 | 결과(채점 · 의견 · 지난 제출 · 모범 답안)와 제출 기록(명세 ⑭ §24 "자리"). 계약: `TESTING-practice.md` "작업 화면".
 *  배치는 css 가 정한다: 칸은 언제나 같은 자리에 하나씩 있고, 폭 · 결과가 있음(`data-results`) · 좁은 화면에서 보는 것(`data-view`)은 css 의 격자만 바꾼다 —
 *  편집기를 다시 만들지 않으므로 쓰던 코드 · 커서 · 되돌리기 이력 · 스크롤이 남는다.
 *  방문자는 읽기만 하고, `/api/owner` 가 참일 때만 편집 · 파일 조작 · 임시 저장 · 제출 · 기록 · 모범 답안이 선다(방문자는 그 길을 부르지도 않는다). */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Chevron from "@/shared/ui/Chevron";
import buttons from "@/shared/ui/button.module.css";
import Markdown from "@/features/wiki/ui/Markdown";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { bundleRejectionText, createFile, deletePath, renamePath, writeFile, type BundleChange } from "@/features/practice/lib/fileBundle";
import {
  draftChoiceOf, dropLeftover, isDraftKeyOf, keepTabDraft, openTabDraft, storedDraftRaw, syncTabDraft, takeLeftover, takeStoredDraft,
  type DraftChoice, type DraftNotice, type TabDraft, type TabDraftStep, type TabDraftTake,
} from "@/features/practice/lib/draftStorage";
import { errorCodeOf, successDataOf } from "@/features/practice/lib/practiceEnvelope";
import { topicPathOf } from "@/features/practice/lib/practicePaths";
import {
  UNKNOWN_OUTCOME_REASONS, isSubmissionDetail, isSubmissionSummary, notJudgedText, runSubmissionEffect, startSubmission, submissionTransition,
  type SubmissionEffect, type SubmissionEvent, type SubmissionNotice, type SubmissionState,
} from "@/features/practice/lib/submissionFlow";
import {
  type PracticeApiResponse, type PracticeFile, type ProblemData, type SubmissionDetailData, type SubmissionResultData, type SubmissionSummary,
} from "@/features/practice/lib/practiceContract";
import CodeEditor from "./CodeEditor";
import PracticeDock, { resultNoteOf, type PracticeView } from "./PracticeDock";
import SubmissionReview from "./SubmissionReview";
import {
  PastSubmission, SideBySide, SolutionView, SubmissionHistory, SubmissionResult, type HistoryLoad, type PastLoad, type SolutionLoad,
} from "./SubmissionViews";
import styles from "./PracticeWorkspace.module.css";

export interface PracticeWorkspaceProps { problemPath: string }

type ProblemLoad =
  | { kind: "loading" }
  | { kind: "ready"; problem: ProblemData }
  | { kind: "not_found" }
  | { kind: "invalid"; detail: string | null }
  | { kind: "failed" };

/** 고른 것 — 이름 바꾸기 · 지우기의 대상. 테스트 파일은 고를 수만 있고 바꿀 수 없다 */
type Selection = { kind: "file" | "folder" | "test"; path: string } | null;
/** 편집기에 연 파일 */
type OpenFile = { kind: "file" | "test"; path: string } | null;

/** 임시 저장을 늦춰 묶는 시간 — 타이핑마다 localStorage 에 쓰지 않게(300ms 안) */
const SAVE_DELAY_MS = 250;
/** 확인 창이 닫힌 뒤 저장소를 다시 읽기까지 — 창이 떠 있던 사이 다른 탭이 쓴 글은 창이 닫힌 뒤의 할 일로 이 탭에 닿아, 바로 읽으면 옛 글이다.
 *  부하가 있는 Chromium 에서 잰 가장 늦은 `storage` 사건이 82ms 였다. 타이머와 그 할 일의 차례는 정해진 것이 없어 0 으로 두지 않는다 */
const CHOICE_DELAY_MS = 250;

const DRAFT_NOTICE_TEXT: Record<DraftNotice, string> = {
  draft_discarded: "임시 저장된 것이 깨져 시작 코드로 열었습니다.",
  problem_changed: "문제가 바뀌었습니다 — 쓰던 것을 그대로 두었습니다. 시작 코드와 다를 수 있습니다.",
};
const SAVE_FAILED_TEXT = "임시 저장에 실패했습니다 — 쓰던 것은 이 화면에 남아 있지만 브라우저에 저장되지 않았습니다.";
/** 두 탭의 코드 가운데 고르기 — 확인 창은 무엇을 버리는지 말한다 */
const CONFLICT_ACTIONS = {
  take: "다른 탭의 코드 가져오기", takeConfirm: "이 탭에서 쓰던 코드를 버리고 다른 탭의 코드로 바꿀까요?",
  other: "이 탭의 코드로 저장", otherConfirm: "다른 탭의 코드를 덮고 이 탭의 코드로 저장할까요? 덮은 코드는 되살릴 수 없습니다.",
};
const DRAFT_CHOICE_TEXT: Record<DraftChoice, { notice: string; take: string; takeConfirm: string; other: string; otherConfirm: string }> = {
  conflict: { notice: "다른 탭에서 이 문제의 코드를 저장했습니다. 고르기 전에는 두 코드를 모두 남겨 둡니다.", ...CONFLICT_ACTIONS },
  unedited_conflict: { notice: "다른 탭에서 이 문제의 코드를 저장했습니다.", ...CONFLICT_ACTIONS },
  leftover: {
    notice: "다른 탭에서 고르지 않은 코드가 남아 있습니다.",
    take: "남은 코드 가져오기", takeConfirm: "이 탭에서 쓰던 코드를 버리고 남은 코드로 바꿀까요?",
    other: "남은 코드 지우기", otherConfirm: "남은 코드를 지울까요? 지우면 되살릴 수 없습니다.",
  },
};
const SUBMITTING_TEXT = "채점 중…(길면 1분 반)";
const OWNER_ONLY_TEXT = "제출은 이 사이트의 주인만 할 수 있습니다";
const OWNER_REVOKED_TEXT = "주인으로 확인되지 않아 읽기 전용으로 바꿨습니다.";

/** 새 파일 물음의 예 — 문제의 언어를 따른다. JS · TS 의 예는 러너의 Node 거절 규칙(`*.test.*` · `test.*` · 폴더 `test` 등)에,
 *  Java · Kotlin 의 예는 러너의 JVM 거절 규칙(확장자를 뗀 이름이 `Test` 로 시작하거나 `Test` · `Tests` 로 끝남 등)에,
 *  Go 의 예는 러너의 Go 거절 규칙(`*_test.go` · `go.work` · 폴더 `vendor` 등)에,
 *  Rust 의 예는 러너의 Rust 거절 규칙(폴더 `tests` · 루트의 `build.rs` · `Cargo.toml` 등)에 걸리지 않는 이름 */
function newFileExampleOf(language: string): string {
  if (language === "python") return "pkg/helper.py";
  if (language === "javascript") return "lib/helper.mjs";
  if (language === "typescript") return "lib/helper.ts";
  if (language === "java") return "lru/Helper.java";
  if (language === "kotlin") return "lru/Helper.kt";
  if (language === "go") return "helper.go";
  if (language === "rust") return "src/helper.rs";
  return "lib/helper";
}

/** 탭마다 다르기만 하면 되는 값 — `crypto.randomUUID` 는 https 와 localhost 밖(LAN 의 http 주소)에 없다 */
const newTabId = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** 문제 응답의 해석 — 없는 문제와 꼴이 틀린 경로는 같은 "찾을 수 없음", 그 밖의 실패는 "불러오지 못함"(모름) */
function problemLoadOf(response: PracticeApiResponse): ProblemLoad {
  const body = response.body as { success?: unknown; data?: ProblemData; error?: { code?: unknown; detail?: unknown } } | null;
  if (typeof body !== "object" || body === null) return { kind: "failed" };
  const isSuccessStatus = response.status >= 200 && response.status < 300;
  if (isSuccessStatus && body.success === true && Array.isArray(body.data?.starter)) return { kind: "ready", problem: body.data };
  const code = body.success === false ? body.error?.code : undefined;
  if (code === "problem_not_found" || code === "invalid_path") return { kind: "not_found" };
  if (code === "problem_invalid") return { kind: "invalid", detail: typeof body.error?.detail === "string" ? body.error.detail : null };
  return { kind: "failed" };
}

/** 제출 기록의 목록 — 줄마다 칸을 다 갖췄을 때만. 받은 차례(최근 것부터) 그대로 둔다 */
function submissionListOf(response: PracticeApiResponse): SubmissionSummary[] | null {
  const submissions = successDataOf(response)?.submissions;
  return Array.isArray(submissions) && submissions.every(isSubmissionSummary) ? submissions : null;
}

/** 한 건 — 결과의 칸 + 낸 파일을 다 갖췄을 때만(그렇지 않은 것은 결과로 그리지 않는다) */
function submissionDetailOf(response: PracticeApiResponse): SubmissionDetailData | null {
  const data = successDataOf(response);
  return isSubmissionDetail(data) ? data : null;
}

function solutionLoadOf(response: PracticeApiResponse): SolutionLoad {
  if (errorCodeOf(response) === "no_submission") return { kind: "no_submission" };
  const files = successDataOf(response)?.files;
  return Array.isArray(files) ? { kind: "ready", files: files as PracticeFile[] } : { kind: "failed" };
}

/** 문제 글의 첫 줄이 제목과 같은 `# 제목` 이면 뺀다 — 화면의 h1 과 같은 제목이 두 번 서지 않게 */
function statementOf(problem: ProblemData): string {
  const [firstLine, ...rest] = problem.problem_md.split("\n");
  return firstLine.trim() === `# ${problem.title}` ? rest.join("\n") : problem.problem_md;
}

/** 파일 경로에서 폴더 경로들(`a/b/c.py` → `a` · `a/b`) — 폴더는 파일 경로로만 있다 */
function foldersOf(files: readonly PracticeFile[]): string[] {
  const folders = new Set<string>();
  for (const file of files) {
    const segments = file.path.split("/");
    for (let depth = 1; depth < segments.length; depth++) folders.add(segments.slice(0, depth).join("/"));
  }
  return [...folders].sort();
}

/** 파일 탭 — 경로 순(기본 sort 는 `<` 비교와 같은 차례). 보이는 글은 파일 이름만, 같은 이름이 다른 폴더에도 있으면 경로 전체 */
function fileTabsOf(files: readonly PracticeFile[]): { path: string; name: string }[] {
  const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  const names = files.map((file) => nameOf(file.path));
  return files.map((file) => file.path).sort().map((path) => {
    const name = nameOf(path);
    return { path, name: names.filter((other) => other === name).length > 1 ? path : name };
  });
}

/** 묶음이 바뀐 뒤에도 앞의 그 파일인 것 — `all` 글 고치기 · 새 파일, `others` 하나를 지우거나 이름을 바꿈(연 파일은 남는다), `none` 통째로 바꿈 */
type KeptFiles = "all" | "others" | "none";

export default function PracticeWorkspace({ problemPath }: PracticeWorkspaceProps) {
  const [load, setLoad] = useState<ProblemLoad>({ kind: "loading" });
  // 묻기 전 · 묻지 못함 = 방문자(닫힌 쪽)
  const [owner, setOwner] = useState(false);
  /** 주인 여부의 답이 왔다 — 오기 전에는 "주인만 할 수 있습니다"를 말하지 않는다 */
  const [ownerAnswered, setOwnerAnswered] = useState(false);
  /** 좁은 화면에서 보는 것 — 사람이 막대를 누르거나 그 칸을 만질 때만 바뀐다(넓은 화면에서도 기억해, 폭이 줄면 만지던 칸이 보인다) */
  const [view, setView] = useState<PracticeView>("problem");
  const resultsRef = useRef<HTMLDivElement>(null);
  /** 결과 칸에서 맨 위에 보일 것 — 사람이 누른 때(제출 · 기록의 줄 · 모범 답안 보기)마다 새 값 */
  const [revealed, setRevealed] = useState<{ part: "result" | "past" | "solution" } | null>(null);
  const [files, setFiles] = useState<PracticeFile[]>([]);
  /** 경로가 같은 파일이 앞의 그 파일이 아닐 수 있게 된 때(이름 바꾸기 · 지우기 · 묶음 바꾸기)마다 하나씩 — 편집기가 떠난 파일의 이력을 버린다 */
  const [bundleVersion, setBundleVersion] = useState(0);
  /** 묶음이 통째로 바뀔 때마다 하나씩 — 연 파일의 경로와 글이 그대로여도 이력을 새로 시작한다 */
  const [wholeBundleVersion, setWholeBundleVersion] = useState(0);
  const [openFile, setOpenFile] = useState<OpenFile>(null);
  /** 지금 연 파일 — 늦춰서 하는 고르기가 누른 때가 아니라 하는 때의 것을 보게 */
  const openFileRef = useRef<OpenFile>(null);
  openFileRef.current = openFile;
  const [selection, setSelection] = useState<Selection>(null);
  /** 어긴 조작의 까닭 — 같은 까닭이 또 나도 다시 그리게(편집기의 글을 앞의 것으로 되돌린다) 매번 새 값 */
  const [rejection, setRejection] = useState<{ text: string; count: number } | null>(null);
  const [draftNotice, setDraftNotice] = useState<DraftNotice | null>(null);
  /** 임시 저장을 연 문제 — 연 뒤에야 주인의 편집 · 제출이 선다(그 전에 쓴 글이 저장된 묶음에 덮이지 않게) */
  const [draftOpenedFor, setDraftOpenedFor] = useState<ProblemData | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  /** 이 탭의 임시 저장 — 무엇을 어디에 쓸지는 `draftStorage` 가 정한다. 그리는 것은 물을 것(`draftChoice`)뿐 */
  const tabDraftRef = useRef<TabDraft | null>(null);
  const [draftChoice, setDraftChoice] = useState<DraftChoice | null>(null);
  const applyDraftStep = useCallback(({ tab, saved }: TabDraftStep) => {
    tabDraftRef.current = tab;
    setDraftChoice(draftChoiceOf(tab));
    if (saved !== null) setSaveFailed(!saved);
  }, []);

  // ---- 제출: `submissionFlow` 의 상태 전이를 그린다(퀴즈와 같은 꼴) ----
  const [submission, setSubmission] = useState<SubmissionState>(startSubmission);
  const submissionRef = useRef(submission);
  /** 지금 흐름의 표 — 문제가 바뀌거나 화면이 사라지면 바뀌어, 그 전에 나간 제출 · 기록 · 지난 제출 · 모범 답안의 답을 버린다 */
  const flowRef = useRef<object | null>(null);

  // ---- 제출 기록 · 지난 제출 · 모범 답안(주인에게만) ----
  const [history, setHistory] = useState<HistoryLoad>({ kind: "loading" });
  const [past, setPast] = useState<PastLoad | null>(null);
  /** 마지막으로 연 지난 제출의 번호 — 빨리 여러 건을 누르면 마지막 것의 답만 그린다 */
  const pastRequestRef = useRef<string | null>(null);
  const [solution, setSolution] = useState<SolutionLoad | null>(null);
  /** 모범 답안과 나란히 보기가 켜졌다 — 모범 답안을 새로 부르거나 닫으면 끈다(새 모범 답안은 꺼진 채로 시작) */
  const [sideBySide, setSideBySide] = useState(false);
  /** 제출 말고 다른 주인의 길(기록 목록 · 지난 제출 한 건 · 모범 답안)이 `owner_only` 로 거절했다 */
  const [readRevoked, setReadRevoked] = useState(false);
  /** 기록을 부르는 문제 경로 — 판정 뒤 다시 부를 때 쓴다 */
  const historyPathRef = useRef<string | null>(null);
  /** 마지막으로 보낸 기록 요청 — 겹치면 그 답만 그린다(먼저 보낸 요청의 옛 목록이 새 목록을 덮지 않게) */
  const historyRequestRef = useRef<object | null>(null);
  /** `readRevoked` 를 ref 로도 — 거둬진 뒤 늦게 온 제출의 답이 기록을 다시 부르지 않게 */
  const readRevokedRef = useRef(false);
  const revokeRead = () => { readRevokedRef.current = true; setReadRevoked(true); };

  function loadHistory(flow: object, path: string) {
    const request = {};
    historyRequestRef.current = request;
    const isLatest = () => flowRef.current === flow && historyRequestRef.current === request;
    browserPracticeApi.loadSubmissions(path).then(
      (response) => {
        if (!isLatest()) return;
        if (errorCodeOf(response) === "owner_only") { revokeRead(); return; }
        const submissions = submissionListOf(response);
        setHistory(submissions === null ? { kind: "failed" } : { kind: "ready", submissions });
      },
      () => { if (isLatest()) setHistory({ kind: "failed" }); },
    );
  }

  // 아래 두 함수는 ref 와 setState 만 쓴다 — 어느 그리기의 것을 불러도 같게 돈다
  function runSubmissionEffects(flow: object, effects: SubmissionEffect[]) {
    for (const effect of effects) {
      void runSubmissionEffect(effect, browserPracticeApi).then((event) => {
        if (flowRef.current === flow) dispatchSubmissionInFlow(flow, event);
      });
    }
  }

  function dispatchSubmissionInFlow(flow: object, event: SubmissionEvent) {
    const before = submissionRef.current;
    const step = submissionTransition(before, event);
    submissionRef.current = step.state;
    setSubmission(step.state);
    runSubmissionEffects(flow, step.effects);
    // 판정이 났다 — 기록에 새 줄이 생겼으니 다시 부른다.
    // 판정을 모르는 채로 끝났다 — 제출이 닿아 기록됐을 수 있으니 한 번 다시 부른다(확실히 채점되지 않은 거절은 기록에 없다).
    // 어느 길에서든 권한이 거둬진 뒤에는 부르지 않는다
    const revoked = step.state.ownerRevoked || readRevokedRef.current;
    const judged = step.state.result !== null && step.state.result !== before.result;
    const endedUnknown = before.phase === "submitting" && step.state.phase === "idle" && step.state.notice !== null
      && UNKNOWN_OUTCOME_REASONS.includes(step.state.notice.reason);
    if ((judged || endedUnknown) && !revoked && historyPathRef.current !== null) loadHistory(flow, historyPathRef.current);
  }

  const problem = load.kind === "ready" ? load.problem : null;
  /** 주인으로 확인됐고 그 문제의 임시 저장을 열었으며, 어느 주인의 길도 owner_only 로 거절하지 않았다 — 거절되면 이 화면에서는 방문자로 되돌아간다 */
  const ownerConfirmed = owner && problem !== null && draftOpenedFor === problem;
  const ownerRevoked = submission.ownerRevoked || readRevoked;
  const isOwner = ownerConfirmed && !ownerRevoked;
  const tests = isOwner && problem?.tests ? problem.tests : [];

  // 문제와 주인 여부를 함께 묻는다 — 문제가 바뀌거나 화면이 사라진 뒤의 답은 버린다
  useEffect(() => {
    let current = true;
    setLoad({ kind: "loading" });
    setOwner(false);
    setOwnerAnswered(false);
    setView("problem");
    setRevealed(null);
    // 제출의 흐름도 문제마다 새로 — 앞 문제의 결과 · 늦게 온 답이 이 문제에 붙지 않게
    const flow = {};
    flowRef.current = flow;
    submissionRef.current = startSubmission();
    setSubmission(submissionRef.current);
    historyPathRef.current = null;
    historyRequestRef.current = null;
    pastRequestRef.current = null;
    setHistory({ kind: "loading" });
    setPast(null);
    setSolution(null);
    setSideBySide(false);
    setReadRevoked(false);
    readRevokedRef.current = false;
    browserPracticeApi.loadProblem(problemPath).then(
      (response) => {
        if (!current) return;
        const next = problemLoadOf(response);
        setLoad(next);
        if (next.kind === "ready") {
          setFiles(next.problem.starter);
          const first = next.problem.starter[0]?.path;
          setOpenFile(first === undefined ? null : { kind: "file", path: first });
          setSelection(first === undefined ? null : { kind: "file", path: first });
        }
      },
      () => { if (current) setLoad({ kind: "failed" }); },
    );
    browserPracticeApi.checkOwner().then((isOwner) => {
      if (!current) return;
      setOwner(isOwner);
      setOwnerAnswered(true);
    });
    return () => {
      current = false;
      if (flowRef.current === flow) flowRef.current = null;
    };
  }, [problemPath]);

  // 주인으로 확인된 뒤에만 임시 저장을 연다 — 그 전과 방문자에게는 시작 코드
  useEffect(() => {
    if (!owner || problem === null) return;
    const { opening, tab } = openTabDraft(browserStorage(), problem, newTabId());
    applyDraftStep({ tab, saved: null });
    setFiles(opening.files);
    setDraftNotice(opening.notice);
    setDraftOpenedFor(problem);
    // 방문자로 보던 파일이 저장된 묶음에도 있으면 그대로, 없으면 첫 파일
    const keep = (previous: { kind: string; path: string } | null) =>
      previous?.kind === "file" && opening.files.some((file) => file.path === previous.path);
    const first = opening.files[0]?.path;
    setOpenFile((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
    setSelection((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
  }, [owner, problem, applyDraftStep]);

  // 주인으로 확인되고 임시 저장을 연 뒤에 기록을 부른다 — 방문자는 이 길을 부르지 않는다
  useEffect(() => {
    const flow = flowRef.current;
    if (!ownerConfirmed || problem === null || flow === null) return;
    historyPathRef.current = problem.path;
    loadHistory(flow, problem.path);
    // loadHistory 는 ref 와 setState 만 쓴다 — 문제 · 주인 여부가 바뀔 때만 다시 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerConfirmed, problem]);

  // 누른 것이 결과 칸의 맨 위에 오게 — 늦게 온 답이 옮기지 않게 누른 때 한 번만(자리는 css 가 칸의 높이만큼 미리 잡는다)
  useEffect(() => {
    const results = resultsRef.current;
    if (revealed === null || results === null) return;
    results.scrollTop = results.querySelector<HTMLElement>(`[data-part="${revealed.part}"]`)?.offsetTop ?? 0;
  }, [revealed]);
  // 연 파일의 탭이 탭 줄의 밖에 있으면(파일이 많거나 좁은 화면) 보이게 — 탭 줄만 옆으로 민다
  const tabsRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const tabs = tabsRef.current;
    const tab = tabs?.querySelector<HTMLElement>("[aria-current]");
    if (!tabs || !tab) return;
    const [start, end] = [tab.offsetLeft, tab.offsetLeft + tab.offsetWidth];
    if (start < tabs.scrollLeft) tabs.scrollLeft = start;
    else if (end > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = end - tabs.clientWidth;
  }, [openFile, files.length]);
  const showInResults = (part: "result" | "past" | "solution") => { setView("results"); setRevealed({ part }); };

  // ---- 임시 저장: 주인이 바꾼 것만, 늦춰 묶어서 ----
  const pendingSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingSave = () => {
    if (pendingSave.current !== null) clearTimeout(pendingSave.current);
    pendingSave.current = null;
  };
  const flushSave = useCallback(() => {
    if (pendingSave.current === null || tabDraftRef.current === null) return;
    cancelPendingSave();
    applyDraftStep(syncTabDraft(browserStorage(), tabDraftRef.current, true));
  }, [applyDraftStep]);

  useEffect(() => {
    // 떠날 때(다른 화면 · 다른 문제 · 탭을 닫음) 늦춰 둔 저장을 마저 한다
    window.addEventListener("pagehide", flushSave);
    return () => { window.removeEventListener("pagehide", flushSave); flushSave(); };
  }, [flushSave, problem]);

  /** 확인을 받고 아직 하지 않은 고르기 */
  const pendingChoice = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 다른 탭의 저장을 안다 — 이 탭이 쓰는 중이 아니어도. 뒤로 가기로 되살아난 화면(pageshow)은 그동안의 사건을 받지 못해 다시 본다
  useEffect(() => {
    if (!isOwner || problem === null) return;
    const syncWithOtherTabs = () => {
      if (tabDraftRef.current !== null) applyDraftStep(syncTabDraft(browserStorage(), tabDraftRef.current, false));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || isDraftKeyOf(problem.path, event.key)) syncWithOtherTabs();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", syncWithOtherTabs);
    syncWithOtherTabs();   // 임시 저장을 연 뒤 여기까지 오는 사이의 저장
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", syncWithOtherTabs);
      // 문제가 바뀌거나 화면이 사라지거나 주인 확인이 거둬지면 미뤄 둔 고르기도 하지 않는다
      if (pendingChoice.current !== null) clearTimeout(pendingChoice.current);
      pendingChoice.current = null;
    };
  }, [isOwner, problem, applyDraftStep]);

  /** 화면의 묶음을 바꾼다. `kept` 는 이력을 남길 파일 */
  const showFiles = (next: PracticeFile[], { kept }: { kept: KeptFiles }) => {
    if (kept !== "all") setBundleVersion((version) => version + 1);
    if (kept === "none") setWholeBundleVersion((version) => version + 1);
    setFiles(next);
    setRejection(null);
  };

  /** 주인의 조작으로 묶음이 바뀐다 — 화면에 곧바로, 저장은 늦춰서 */
  const changeFiles = (next: PracticeFile[], keeps: { kept: KeptFiles }) => {
    showFiles(next, keeps);
    if (tabDraftRef.current !== null) tabDraftRef.current = { ...tabDraftRef.current, files: next, edited: true };
    cancelPendingSave();
    pendingSave.current = setTimeout(flushSave, SAVE_DELAY_MS);
  };

  /** 조작의 결과를 묶음에 — 어기면 묶음은 그대로이고 까닭만 알린다 */
  const applyChange = (change: BundleChange, keeps: { kept: KeptFiles }): change is { ok: true; files: PracticeFile[] } => {
    if (change.ok) {
      changeFiles(change.files, keeps);
      return true;
    }
    setRejection((previous) => ({ text: bundleRejectionText(change.reason), count: (previous?.count ?? 0) + 1 }));
    return false;
  };

  if (load.kind !== "ready") return <WorkspaceFallback problemPath={problemPath} load={load} />;
  const readyProblem = load.problem;

  const editable = isOwner && openFile?.kind === "file";
  const openContent = openFile === null ? null
    : (openFile.kind === "test" ? tests : files).find((file) => file.path === openFile.path)?.content ?? null;

  const editContent = (value: string) => {
    if (!editable || openFile === null) return;
    applyChange(writeFile(files, openFile.path, value, tests), { kept: "all" });
  };

  const createNewFile = () => {
    const answer = window.prompt(`새 파일의 경로(예: ${newFileExampleOf(readyProblem.language)})`, selection?.kind === "folder" ? `${selection.path}/` : "");
    if (answer === null) return;
    const path = answer.trim();
    if (applyChange(createFile(files, path, tests), { kept: "all" })) {
      setOpenFile({ kind: "file", path });
      setSelection({ kind: "file", path });
    }
  };

  const renameSelected = () => {
    if (selection === null || selection.kind === "test") return;
    const answer = window.prompt("새 경로", selection.path);
    if (answer === null) return;
    const to = answer.trim();
    if (!applyChange(renamePath(files, selection.path, to, tests), { kept: "others" })) return;
    const moved = (path: string) => (path === selection.path || path.startsWith(`${selection.path}/`) ? to + path.slice(selection.path.length) : path);
    setSelection({ kind: selection.kind, path: to });
    setOpenFile((previous) => (previous?.kind === "file" ? { kind: "file", path: moved(previous.path) } : previous));
  };

  const deleteSelected = () => {
    if (selection === null || selection.kind === "test") return;
    const label = selection.kind === "folder" ? `폴더 ${selection.path}/ 와 그 아래 파일 전부` : selection.path;
    if (!window.confirm(`${label} 을(를) 지울까요?`)) return;
    const change = deletePath(files, selection.path);
    if (!applyChange(change, { kept: "others" }) || !change.ok) return;
    const remaining = change.files;
    setOpenFile((previous) => {
      if (previous?.kind !== "file" || remaining.some((file) => file.path === previous.path)) return previous;
      return remaining[0] ? { kind: "file", path: remaining[0].path } : null;
    });
    setSelection(null);
  };

  const revertToStarter = () => {
    if (!window.confirm("쓰던 것을 버리고 시작 코드로 되돌릴까요?")) return;
    changeFiles(readyProblem.starter, { kept: "none" });
    setDraftNotice(null);
    const first = readyProblem.starter[0]?.path;
    setOpenFile(first === undefined ? null : { kind: "file", path: first });
    setSelection(first === undefined ? null : { kind: "file", path: first });
  };

  /** 통째로 바뀐 묶음에서 열 파일 — 열려 있던 경로가 있으면 그대로, 없으면 첫 파일 */
  const openFileAmong = (next: readonly PracticeFile[]) => {
    const current = openFileRef.current;
    const keep = current?.kind === "file" && next.some((file) => file.path === current.path);
    const nextOpen: OpenFile = keep ? current : next[0] === undefined ? null : { kind: "file", path: next[0].path };
    setOpenFile(nextOpen);
    setSelection(nextOpen);
  };

  /** 다른 탭의 글 · 남은 글을 가져온 결과를 그린다 — 가져오지 못했으면 쓰던 묶음 그대로 */
  const showTaken = (step: TabDraftTake) => {
    applyDraftStep(step);
    if (step.taken === null) return;
    cancelPendingSave();
    showFiles(step.taken.files, { kept: "none" });
    setDraftNotice(step.taken.notice);
    openFileAmong(step.taken.files);
  };

  /** 두 코드 가운데 고른다 — 확인 창이 떠 있던 사이의 저장까지 보게, 확인 뒤 잠시 두었다가 그때의 저장소와 이 탭의 글로 한다 */
  const chooseDraft = (choice: DraftChoice, action: "take" | "other") => {
    if (pendingChoice.current !== null) return;
    flushSave();   // 창이 떠 있는 동안 밀린 저장이 닫히자마자 옛 글을 보고 쓰지 않게
    if (tabDraftRef.current === null) return;
    const storage = browserStorage();
    const askedRaw = storedDraftRaw(storage, tabDraftRef.current.problemPath);
    const askedKey = tabDraftRef.current.leftoverKeys[0];
    const text = DRAFT_CHOICE_TEXT[choice];
    if (!window.confirm(action === "take" ? text.takeConfirm : text.otherConfirm)) return;
    pendingChoice.current = setTimeout(() => {
      pendingChoice.current = null;
      const tab = tabDraftRef.current;
      if (tab === null) return;
      if (choice === "leftover") {
        if (action === "take") showTaken(takeLeftover(storage, tab, askedKey));
        else applyDraftStep(dropLeftover(storage, tab, askedKey));
      } else if (action === "take") showTaken(takeStoredDraft(storage, tab));
      else applyDraftStep(keepTabDraft(storage, tab, askedRaw));
    }, CHOICE_DELAY_MS);
  };

  /** 일하던 파일만 낸다 — 테스트 파일은 묶음에 없다(`fileBundle` 이 테스트 경로를 받지 않는다) */
  const submitFiles = () => {
    flushSave();
    const flow = flowRef.current;
    if (flow === null) return;
    showInResults("result");
    dispatchSubmissionInFlow(flow, { type: "submit_requested", body: { path: readyProblem.path, files } });
  };
  const submitting = submission.phase === "submitting";

  const openPast = (submissionId: string) => {
    const flow = flowRef.current;
    if (flow === null) return;
    pastRequestRef.current = submissionId;
    showInResults("past");
    setPast({ kind: "loading", submissionId });
    const isLatest = () => flowRef.current === flow && pastRequestRef.current === submissionId;
    browserPracticeApi.loadSubmission(submissionId).then(
      (response) => {
        if (!isLatest()) return;
        if (errorCodeOf(response) === "owner_only") { revokeRead(); return; }
        const detail = submissionDetailOf(response);
        setPast(detail === null ? { kind: "failed", submissionId } : { kind: "ready", submissionId, detail });
      },
      () => { if (isLatest()) setPast({ kind: "failed", submissionId }); },
    );
  };

  const closePast = () => { pastRequestRef.current = null; setPast(null); };

  /** 쓰던 묶음 전체를 그 제출의 파일로 — 확인 뒤에만(쓰던 것은 사라진다) */
  const pastToEditor = (detail: SubmissionDetailData) => {
    if (!window.confirm("쓰던 것을 버리고 이 제출의 파일로 바꿀까요?")) return;
    changeFiles(detail.files, { kept: "none" });
    setDraftNotice(null);
    openFileAmong(detail.files);
    setView("code");
  };

  const showSolution = () => {
    const flow = flowRef.current;
    if (flow === null) return;
    showInResults("solution");
    setSolution({ kind: "loading" });
    setSideBySide(false);
    browserPracticeApi.loadSolution(readyProblem.path).then(
      (response) => {
        if (flowRef.current !== flow) return;
        if (errorCodeOf(response) === "owner_only") { revokeRead(); return; }
        setSolution(solutionLoadOf(response));
      },
      () => { if (flowRef.current === flow) setSolution({ kind: "failed" }); },
    );
  };

  const isSelected = (kind: NonNullable<Selection>["kind"], path: string) => selection?.kind === kind && selection.path === path;

  /** 그 제출에 대한 Claude 의 의견 — 가리킬 번호가 없거나 러너가 거절한 제출에는 두지 않는다. 제출마다 새 칸(`key`)이라 옮긴 뒤 온 답은 버려진다 */
  const reviewOf = (result: SubmissionResultData, Heading: "h2" | "h3") =>
    result.submission_id === null || result.status === "rejected" ? null : (
      <SubmissionReview key={result.submission_id} submissionId={result.submission_id} passed={result.status === "passed"}
                        Heading={Heading} onOwnerOnly={revokeRead} />
    );
  /** 지난 제출로 연 것이 방금 채점한 그 제출이면 의견은 채점 결과 아래에 이미 있다 — 같은 단추를 둘 두지 않는다 */
  const pastReview = past?.kind === "ready" && past.detail.submission_id !== submission.result?.submission_id ? reviewOf(past.detail, "h3") : null;

  const closeSolution = () => { setSolution(null); setSideBySide(false); };

  const hasResults = submission.notice !== null || (isOwner && (submitting || submission.result !== null || past !== null || solution !== null));
  const shownView: PracticeView = view === "results" && !hasResults ? "code" : view;
  /** 칸을 만지거나 초점이 들면 그 칸이 "보던 것" — 넓은 화면에서 쓰다가 폭이 줄어도 쓰던 칸이 보인다 */
  const watch = (target: PracticeView) => ({ onFocusCapture: () => setView(target), onPointerDownCapture: () => setView(target) });
  const openTab = (kind: "file" | "test", path: string) => { setOpenFile({ kind, path }); setSelection({ kind, path }); };
  const folders = foldersOf(files);
  const manyFolders = isOwner && folders.length > 1;
  // 폴더는 이름 바꾸기 · 지우기의 대상으로 고른다 — 방문자에게는 고를 까닭이 없다
  const folderButtons = isOwner && folders.map((path) => (
    <button key={path} type="button" className={styles.folder} aria-pressed={isSelected("folder", path)}
            onClick={() => setSelection({ kind: "folder", path })}>
      {path}/
    </button>
  ));
  const openPath = openFile !== null && (
    <p className={styles.openPath}>{openFile.path}{!editable && <>{" "}<span className={styles.quiet}>읽기 전용</span></>}</p>
  );
  const cannotChange = selection === null || selection.kind === "test";

  return (
    <>
    <div className={styles.workspace} data-view={shownView} data-results={hasResults ? "" : undefined}>
      <WorkspaceHead problemPath={problemPath} title={readyProblem.title}>
        {isOwner ? (
          <div className={styles.headActions}>
            <button type="button" className={buttons.secondary} onClick={showSolution} disabled={solution?.kind === "loading"}>모범 답안 보기</button>
            <button type="button" className={`${buttons.primary} ${styles.submit}`} onClick={submitFiles} disabled={submitting}>제출</button>
          </div>
        ) : ownerAnswered && !(owner && !ownerRevoked) && <p className={styles.headNote}>{OWNER_ONLY_TEXT}</p>}
      </WorkspaceHead>

      <section aria-label="문제" className={styles.statement} {...watch("problem")}>
        <Markdown markdown={statementOf(readyProblem)} docPath={`${readyProblem.path}/problem.md`} />
      </section>

      <div className={styles.editor} {...watch("code")}>
        <section aria-label="파일" className={styles.files}>
          <ul ref={tabsRef} className={styles.tabs}>
            {fileTabsOf(files).map(({ path, name }) => (
              <li key={path}>
                <button type="button" aria-label={path} aria-pressed={isSelected("file", path)}
                        aria-current={openFile?.kind === "file" && openFile.path === path ? "true" : undefined}
                        onClick={() => openTab("file", path)}>
                  {name}
                </button>
              </li>
            ))}
          </ul>
          {/* 폴더가 많아도 조작 단추는 스크롤 없이 보이게 앞에 둔다. 단추의 자리(DOM)는 그대로라 초점을 잃지 않는다 */}
          <div className={styles.tools} data-many={manyFolders ? "" : undefined}>
            {!editable && !manyFolders && openPath}
            {!manyFolders && folderButtons}
            {isOwner && (
              <>
                <button type="button" className={styles.tool} onClick={createNewFile}>새 파일</button>
                <button type="button" className={styles.tool} onClick={renameSelected} disabled={cannotChange}>이름 바꾸기</button>
                <button type="button" className={styles.tool} onClick={deleteSelected} disabled={cannotChange}>지우기</button>
                <button type="button" className={styles.tool} onClick={revertToStarter}>시작 코드로 되돌리기</button>
              </>
            )}
            {manyFolders && folderButtons}
          </div>
          {/* 탭에는 파일 이름뿐이라, 폴더가 둘 이상이면 어느 폴더의 것인지 제 줄에 적는다 */}
          {manyFolders && openPath}
        </section>

        {tests.length > 0 && (
          <section aria-label="테스트 파일" className={styles.tests}>
            <h2 className={styles.testsTitle}>테스트 파일 <span className={styles.quiet}>(읽기 전용 · 제출에 들지 않음)</span></h2>
            <ul>
              {tests.map((test) => (
                <li key={test.path}>
                  <button type="button" className={styles.testFile} aria-pressed={isSelected("test", test.path)}
                          aria-current={openFile?.kind === "test" && openFile.path === test.path ? "true" : undefined}
                          onClick={() => openTab("test", test.path)}>
                    {test.path}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="편집기" className={styles.editorPanel}>
          {openFile !== null && openContent !== null
            ? (
              <div className={styles.editorBox}>
                <CodeEditor label={openFile.path} value={openContent} onChange={editContent}
                            readOnly={!editable} language={readyProblem.language} bundleVersion={bundleVersion} wholeBundleVersion={wholeBundleVersion} />
              </div>
            )
            : <p className={`${styles.quiet} ${styles.noFile}`}>열린 파일이 없습니다 — 파일 목록에서 고르거나 새 파일을 만드세요.</p>}
          {/* 알림은 편집기 아래에 — 쓰는 중에 와도 쓰던 줄을 밀어내지 않는다 */}
          {rejection && <p role="alert" className={styles.notice}>{rejection.text}</p>}
          {isOwner && draftNotice && <p role="alert" className={styles.notice}>{DRAFT_NOTICE_TEXT[draftNotice]}</p>}
          {ownerRevoked && <p role="alert" className={styles.notice}>{OWNER_REVOKED_TEXT}</p>}
        </section>
      </div>

      {hasResults && (
        <div ref={resultsRef} className={styles.results} {...watch("results")}>
          <div data-part="result">
            {submitting && (
              <div className={styles.busy}>
                <p role="status">{SUBMITTING_TEXT}</p>
                <span aria-hidden="true" className={styles.busyStrip} />
              </div>
            )}
            {submission.notice !== null && <NotJudgedNotice notice={submission.notice} />}
            {/* 채점 결과도 주인 전용 — 거둬지면 모범 답안 · 지난 제출 · 제출 기록과 함께 사라진다 */}
            {isOwner && submission.result !== null && (
              <>
                <SubmissionResult result={submission.result} previous={submitting || submission.notice !== null} />
                {reviewOf(submission.result, "h2")}
              </>
            )}
          </div>
          {isOwner && past !== null && (
            <div data-part="past" className={styles.opened}>
              <PastSubmission past={past} review={pastReview} onToEditor={pastToEditor} onClose={closePast} />
            </div>
          )}
          {isOwner && solution !== null && (
            <div data-part="solution" className={styles.opened}>
              <SolutionView solution={solution} sideBySide={sideBySide} onToggleSideBySide={() => setSideBySide(!sideBySide)} onClose={closeSolution} />
            </div>
          )}
        </div>
      )}

      {isOwner && (
        <div className={styles.history} {...watch(hasResults ? "results" : "code")}>
          <SubmissionHistory history={history} openedId={past?.submissionId ?? null} onOpen={openPast} />
        </div>
      )}

      {/* 저장되지 않는 것과 고를 것은 어느 칸을 보든 알아야 한다 — 칸들 아래의 제 줄에 */}
      {isOwner && (saveFailed || draftChoice !== null) && (
        <div className={styles.saveNotices}>
          {saveFailed && <p role="alert" className={`${styles.notice} ${styles.saveFailed}`}>{SAVE_FAILED_TEXT}</p>}
          {draftChoice !== null && (
            <div className={`${styles.notice} ${styles.draftChoice}`}>
              <p role="alert">{DRAFT_CHOICE_TEXT[draftChoice].notice}</p>
              <button type="button" className={styles.action} onClick={() => chooseDraft(draftChoice, "take")}>{DRAFT_CHOICE_TEXT[draftChoice].take}</button>
              <button type="button" className={styles.action} onClick={() => chooseDraft(draftChoice, "other")}>{DRAFT_CHOICE_TEXT[draftChoice].other}</button>
            </div>
          )}
        </div>
      )}
      <PracticeDock view={shownView} fileCount={files.length} onPick={setView}
                    resultNote={hasResults ? resultNoteOf(submission) : null} />
    </div>

    {/* 나란히 보기 — 칸들의 높이(한 화면)를 건드리지 않게 작업 화면의 격자 밖, 맨 아래에 전체 폭으로. 왼쪽 = 지금 쓰던 묶음 */}
    {isOwner && sideBySide && solution?.kind === "ready" && <SideBySide mine={files} theirs={solution.files} />}
    </>
  );
}

/** 판정이 나지 않은 것(한도 · 시간 초과 · 러너 오류 등) — "실패"가 아니라 알림. 앞선 결과는 그대로 둔다 */
function NotJudgedNotice({ notice }: { notice: SubmissionNotice }) {
  return (
    <p role="alert" className={styles.notice}>
      {notJudgedText(notice.reason)}
      {notice.reason === "invalid_submission" && notice.detail !== null && <>{" "}<span className={styles.detail}>{notice.detail}</span></>}
    </p>
  );
}

/** 맨 위 — 주제로 돌아가는 링크와 제목, 오른쪽에 제출 · 모범 답안(`children`) */
function WorkspaceHead({ problemPath, title, children }: { problemPath: string; title: string | null; children?: ReactNode }) {
  const topic = topicPathOf(problemPath);
  return (
    <div className={styles.head}>
      <Link href={topic === null ? "/" : `/wiki/${topic}`} className={styles.back}><Chevron className={styles.backMark} />주제로 돌아가기</Link>
      {title !== null && <h1 className={styles.title}>{title}</h1>}
      {children}
    </div>
  );
}

/** 문제를 그리기 전의 화면 — 부르는 중 · 찾을 수 없음 · 꼴이 틀림 · 불러오지 못함 */
function WorkspaceFallback({ problemPath, load }: { problemPath: string; load: Exclude<ProblemLoad, { kind: "ready" }> }) {
  return (
    <div className={styles.workspace}>
      <WorkspaceHead problemPath={problemPath} title={null} />
      <div className={styles.fallback}>
        {load.kind === "loading" && <p role="status" className={styles.quiet}>문제를 불러오는 중…</p>}
        {load.kind === "not_found" && <p>문제를 찾을 수 없습니다.</p>}
        {load.kind === "invalid" && <p>문제의 꼴이 틀렸습니다{load.detail !== null && ` — ${load.detail}`}</p>}
        {load.kind === "failed" && <p role="alert" className={styles.notice}>문제를 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요.</p>}
      </div>
    </div>
  );
}

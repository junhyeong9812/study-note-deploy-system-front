"use client";
/** 작업 화면 — 문제 글 · 파일 트리 · 편집기 · 제출과 결과 · 제출 기록 · 모범 답안(명세 ⑭ §24 "자리"). 계약: `TESTING-practice.md` "작업 화면".
 *  방문자는 읽기만 하고, `/api/owner` 가 참일 때만 편집 · 파일 조작 · 임시 저장 · 제출 · 기록 · 모범 답안이 선다(방문자는 그 길을 부르지도 않는다). */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Markdown from "@/features/wiki/ui/Markdown";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { bundleRejectionText, createFile, deletePath, renamePath, writeFile, type BundleChange } from "@/features/practice/lib/fileBundle";
import { openDraft, saveDraft, type DraftNotice } from "@/features/practice/lib/draftStorage";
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

const DRAFT_NOTICE_TEXT: Record<DraftNotice, string> = {
  draft_discarded: "임시 저장된 것이 깨져 시작 코드로 열었습니다.",
  problem_changed: "문제가 바뀌었습니다 — 쓰던 것을 그대로 두었습니다. 시작 코드와 다를 수 있습니다.",
};
const SAVE_FAILED_TEXT = "임시 저장에 실패했습니다 — 쓰던 것은 이 화면에 남아 있지만 브라우저에 저장되지 않았습니다.";
const SUBMITTING_TEXT = "채점 중…(길면 1분 반)";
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
  return [...folders];
}

/** 트리의 줄 — 폴더와 파일을 경로 순으로 섞어 들여쓰기로 보인다 */
function treeEntriesOf(files: readonly PracticeFile[]): { kind: "file" | "folder"; path: string; depth: number; name: string }[] {
  const entries = [
    ...foldersOf(files).map((path) => ({ kind: "folder" as const, path })),
    ...files.map((file) => ({ kind: "file" as const, path: file.path })),
  ];
  return entries
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
    .map((entry) => {
      const segments = entry.path.split("/");
      return { ...entry, depth: segments.length - 1, name: segments[segments.length - 1] };
    });
}

export default function PracticeWorkspace({ problemPath }: PracticeWorkspaceProps) {
  const [load, setLoad] = useState<ProblemLoad>({ kind: "loading" });
  // 묻기 전 · 묻지 못함 = 방문자(닫힌 쪽)
  const [owner, setOwner] = useState(false);
  const [files, setFiles] = useState<PracticeFile[]>([]);
  const [openFile, setOpenFile] = useState<OpenFile>(null);
  const [selection, setSelection] = useState<Selection>(null);
  /** 어긴 조작의 까닭 — 같은 까닭이 또 나도 다시 그리게(편집기의 글을 앞의 것으로 되돌린다) 매번 새 값 */
  const [rejection, setRejection] = useState<{ text: string; count: number } | null>(null);
  const [draftNotice, setDraftNotice] = useState<DraftNotice | null>(null);
  /** 임시 저장을 연 문제 — 연 뒤에야 주인의 편집 · 제출이 선다(그 전에 쓴 글이 저장된 묶음에 덮이지 않게) */
  const [draftOpenedFor, setDraftOpenedFor] = useState<ProblemData | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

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
    browserPracticeApi.checkOwner().then((isOwner) => { if (current) setOwner(isOwner); });
    return () => {
      current = false;
      if (flowRef.current === flow) flowRef.current = null;
    };
  }, [problemPath]);

  // 주인으로 확인된 뒤에만 임시 저장을 연다 — 그 전과 방문자에게는 시작 코드
  useEffect(() => {
    if (!owner || problem === null) return;
    const opening = openDraft(browserStorage(), problem);
    setFiles(opening.files);
    setDraftNotice(opening.notice);
    setDraftOpenedFor(problem);
    // 방문자로 보던 파일이 저장된 묶음에도 있으면 그대로, 없으면 첫 파일
    const keep = (previous: { kind: string; path: string } | null) =>
      previous?.kind === "file" && opening.files.some((file) => file.path === previous.path);
    const first = opening.files[0]?.path;
    setOpenFile((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
    setSelection((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
  }, [owner, problem]);

  // 주인으로 확인되고 임시 저장을 연 뒤에 기록을 부른다 — 방문자는 이 길을 부르지 않는다
  useEffect(() => {
    const flow = flowRef.current;
    if (!ownerConfirmed || problem === null || flow === null) return;
    historyPathRef.current = problem.path;
    loadHistory(flow, problem.path);
    // loadHistory 는 ref 와 setState 만 쓴다 — 문제 · 주인 여부가 바뀔 때만 다시 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerConfirmed, problem]);

  // ---- 임시 저장: 주인이 바꾼 것만, 늦춰 묶어서 ----
  const pendingSave = useRef<{ timer: ReturnType<typeof setTimeout>; files: PracticeFile[] } | null>(null);
  const flushSave = useCallback(() => {
    const pending = pendingSave.current;
    if (pending === null || problem === null) return;
    clearTimeout(pending.timer);
    pendingSave.current = null;
    setSaveFailed(!saveDraft(browserStorage(), problem.path, problem.content_sha, pending.files));
  }, [problem]);

  useEffect(() => {
    // 떠날 때(다른 화면 · 탭을 닫음) 늦춰 둔 저장을 마저 한다
    window.addEventListener("pagehide", flushSave);
    return () => { window.removeEventListener("pagehide", flushSave); flushSave(); };
  }, [flushSave]);

  /** 주인의 조작으로 묶음이 바뀐다 — 화면에 곧바로, 저장은 늦춰서 */
  const changeFiles = (next: PracticeFile[]) => {
    setFiles(next);
    setRejection(null);
    if (pendingSave.current !== null) clearTimeout(pendingSave.current.timer);
    pendingSave.current = { files: next, timer: setTimeout(flushSave, SAVE_DELAY_MS) };
  };

  /** 조작의 결과를 묶음에 — 어기면 묶음은 그대로이고 까닭만 알린다 */
  const applyChange = (change: BundleChange): change is { ok: true; files: PracticeFile[] } => {
    if (change.ok) {
      changeFiles(change.files);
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
    applyChange(writeFile(files, openFile.path, value, tests));
  };

  const createNewFile = () => {
    const answer = window.prompt(`새 파일의 경로(예: ${newFileExampleOf(readyProblem.language)})`, selection?.kind === "folder" ? `${selection.path}/` : "");
    if (answer === null) return;
    const path = answer.trim();
    if (applyChange(createFile(files, path, tests))) {
      setOpenFile({ kind: "file", path });
      setSelection({ kind: "file", path });
    }
  };

  const renameSelected = () => {
    if (selection === null || selection.kind === "test") return;
    const answer = window.prompt("새 경로", selection.path);
    if (answer === null) return;
    const to = answer.trim();
    if (!applyChange(renamePath(files, selection.path, to, tests))) return;
    const moved = (path: string) => (path === selection.path || path.startsWith(`${selection.path}/`) ? to + path.slice(selection.path.length) : path);
    setSelection({ kind: selection.kind, path: to });
    setOpenFile((previous) => (previous?.kind === "file" ? { kind: "file", path: moved(previous.path) } : previous));
  };

  const deleteSelected = () => {
    if (selection === null || selection.kind === "test") return;
    const label = selection.kind === "folder" ? `폴더 ${selection.path}/ 와 그 아래 파일 전부` : selection.path;
    if (!window.confirm(`${label} 을(를) 지울까요?`)) return;
    const change = deletePath(files, selection.path);
    if (!applyChange(change) || !change.ok) return;
    const remaining = change.files;
    setOpenFile((previous) => {
      if (previous?.kind !== "file" || remaining.some((file) => file.path === previous.path)) return previous;
      return remaining[0] ? { kind: "file", path: remaining[0].path } : null;
    });
    setSelection(null);
  };

  const revertToStarter = () => {
    if (!window.confirm("쓰던 것을 버리고 시작 코드로 되돌릴까요?")) return;
    changeFiles(readyProblem.starter);
    setDraftNotice(null);
    const first = readyProblem.starter[0]?.path;
    setOpenFile(first === undefined ? null : { kind: "file", path: first });
    setSelection(first === undefined ? null : { kind: "file", path: first });
  };

  /** 일하던 파일만 낸다 — 테스트 파일은 묶음에 없다(`fileBundle` 이 테스트 경로를 받지 않는다) */
  const submitFiles = () => {
    flushSave();
    const flow = flowRef.current;
    if (flow !== null) dispatchSubmissionInFlow(flow, { type: "submit_requested", body: { path: readyProblem.path, files } });
  };
  const submitting = submission.phase === "submitting";

  const openPast = (submissionId: string) => {
    const flow = flowRef.current;
    if (flow === null) return;
    pastRequestRef.current = submissionId;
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
    changeFiles(detail.files);
    setDraftNotice(null);
    const keep = openFile?.kind === "file" && detail.files.some((file) => file.path === openFile.path);
    const first = detail.files[0]?.path;
    const next: OpenFile = keep ? openFile : first === undefined ? null : { kind: "file", path: first };
    setOpenFile(next);
    setSelection(next);
  };

  const showSolution = () => {
    const flow = flowRef.current;
    if (flow === null) return;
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

  return (
    <>
    <div className={styles.workspace}>
      <WorkspaceHead problemPath={problemPath} title={readyProblem.title} />

      <section aria-label="문제" className={styles.statement}>
        <Markdown markdown={statementOf(readyProblem)} docPath={`${readyProblem.path}/problem.md`} />
      </section>

      <div className={styles.tree}>
        <section aria-label="파일" className={styles.panel}>
          <h2 className={styles.panelTitle}>파일</h2>
          {isOwner && (
            <div className={styles.actions}>
              <button type="button" className={styles.action} onClick={createNewFile}>새 파일</button>
              <button type="button" className={styles.action} onClick={renameSelected} disabled={selection === null || selection.kind === "test"}>이름 바꾸기</button>
              <button type="button" className={styles.action} onClick={deleteSelected} disabled={selection === null || selection.kind === "test"}>지우기</button>
              <button type="button" className={styles.action} onClick={revertToStarter}>시작 코드로 되돌리기</button>
            </div>
          )}
          <ul className={styles.entries}>
            {treeEntriesOf(files).map((entry) => (
              <li key={`${entry.kind}:${entry.path}`}>
                {entry.kind === "folder" ? (
                  <button type="button" className={styles.entry} style={{ paddingLeft: `calc(${entry.depth} * var(--space-3) + var(--space-2))` }}
                          aria-label={`${entry.path}/`} aria-pressed={isSelected("folder", entry.path)}
                          onClick={() => setSelection({ kind: "folder", path: entry.path })}>
                    {entry.name}/
                  </button>
                ) : (
                  <button type="button" className={styles.entry} style={{ paddingLeft: `calc(${entry.depth} * var(--space-3) + var(--space-2))` }}
                          aria-label={entry.path} aria-pressed={isSelected("file", entry.path)}
                          aria-current={openFile?.kind === "file" && openFile.path === entry.path ? "true" : undefined}
                          onClick={() => { setOpenFile({ kind: "file", path: entry.path }); setSelection({ kind: "file", path: entry.path }); }}>
                    {entry.name}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        {tests.length > 0 && (
          <section aria-label="테스트 파일" className={styles.panel}>
            <h2 className={styles.panelTitle}>테스트 파일 <span className={styles.quiet}>(읽기 전용 · 제출에 들지 않음)</span></h2>
            <ul className={styles.entries}>
              {tests.map((test) => (
                <li key={test.path}>
                  <button type="button" className={styles.entry} aria-pressed={isSelected("test", test.path)}
                          aria-current={openFile?.kind === "test" && openFile.path === test.path ? "true" : undefined}
                          onClick={() => { setOpenFile({ kind: "test", path: test.path }); setSelection({ kind: "test", path: test.path }); }}>
                    {test.path}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isOwner && <SubmissionHistory history={history} openedId={past?.submissionId ?? null} onOpen={openPast} />}
      </div>

      <div className={styles.editor}>
      <section aria-label="편집기" className={styles.editorPanel}>
        {rejection && <p role="alert" className={styles.notice}>{rejection.text}</p>}
        {isOwner && draftNotice && <p role="alert" className={styles.notice}>{DRAFT_NOTICE_TEXT[draftNotice]}</p>}
        {isOwner && saveFailed && <p role="alert" className={styles.notice}>{SAVE_FAILED_TEXT}</p>}
        {openFile !== null && openContent !== null
          ? (
            <>
              <p className={styles.openPath}>
                {openFile.path}{!editable && <span className={styles.quiet}> · 읽기 전용</span>}
              </p>
              <div className={styles.editorBox}>
                <CodeEditor label={openFile.path} value={openContent} onChange={editContent}
                            readOnly={!editable} language={readyProblem.language} />
              </div>
            </>
          )
          : <p className={styles.quiet}>열린 파일이 없습니다 — 파일 목록에서 고르거나 새 파일을 만드세요.</p>}
      </section>

      {ownerRevoked && <p role="alert" className={styles.notice}>{OWNER_REVOKED_TEXT}</p>}
      {isOwner && (
        <div className={styles.submitBar}>
          <button type="button" className={styles.submit} onClick={submitFiles} disabled={submitting}>제출</button>
          {submitting && <p role="status" className={styles.quiet}>{SUBMITTING_TEXT}</p>}
          <button type="button" className={styles.action} onClick={showSolution} disabled={solution?.kind === "loading"}>모범 답안 보기</button>
        </div>
      )}
      {submission.notice !== null && <NotJudgedNotice notice={submission.notice} />}
      {/* 채점 결과도 주인 전용 — 거둬지면 모범 답안 · 지난 제출 · 제출 기록과 함께 사라진다 */}
      {isOwner && submission.result !== null && (
        <div className={styles.feedback}>
          <SubmissionResult result={submission.result} />
          {reviewOf(submission.result, "h2")}
        </div>
      )}
      </div>

      {isOwner && (past !== null || solution !== null) && (
        <div className={styles.reviews}>
          {past !== null && <PastSubmission past={past} review={pastReview} onToEditor={pastToEditor} onClose={closePast} />}
          {solution !== null && (
            <SolutionView solution={solution} sideBySide={sideBySide} onToggleSideBySide={() => setSideBySide(!sideBySide)} onClose={closeSolution} />
          )}
        </div>
      )}
    </div>

    {/* 나란히 보기 — 세 칸의 높이(넓은 화면의 한 화면)를 건드리지 않게 작업 화면의 grid 밖, 맨 아래에 전체 폭으로. 왼쪽 = 지금 쓰던 묶음 */}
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

/** 맨 위 — 주제로 돌아가는 링크와 제목 */
function WorkspaceHead({ problemPath, title }: { problemPath: string; title: string | null }) {
  const topic = topicPathOf(problemPath);
  return (
    <div className={styles.head}>
      <Link href={topic === null ? "/" : `/wiki/${topic}`} className={styles.back}>주제로 돌아가기</Link>
      {title !== null && <h1 className={styles.title}>{title}</h1>}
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

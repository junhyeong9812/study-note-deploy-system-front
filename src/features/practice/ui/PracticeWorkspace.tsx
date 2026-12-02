"use client";
/** 작업 화면 — 문제 글 · 파일 트리 · 편집기(명세 ⑭ §24 "자리"). 계약: `TESTING-practice.md` "작업 화면".
 *  방문자는 읽기만 하고, `/api/owner` 가 참일 때만 편집 · 파일 조작 · 임시 저장이 선다. */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Markdown from "@/features/wiki/ui/Markdown";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { bundleRejectionText, createFile, deletePath, renamePath, writeFile, type BundleChange } from "@/features/practice/lib/fileBundle";
import { openDraft, saveDraft, type DraftNotice } from "@/features/practice/lib/draftStorage";
import { topicPathOf } from "@/features/practice/lib/practicePaths";
import type { PracticeApiResponse, PracticeFile, ProblemData } from "@/features/practice/lib/practiceContract";
import CodeEditor from "./CodeEditor";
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
  const [saveFailed, setSaveFailed] = useState(false);

  const problem = load.kind === "ready" ? load.problem : null;
  const tests = owner && problem?.tests ? problem.tests : [];

  // 문제와 주인 여부를 함께 묻는다 — 문제가 바뀌거나 화면이 사라진 뒤의 답은 버린다
  useEffect(() => {
    let current = true;
    setLoad({ kind: "loading" });
    setOwner(false);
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
    return () => { current = false; };
  }, [problemPath]);

  // 주인으로 확인된 뒤에만 임시 저장을 연다 — 그 전과 방문자에게는 시작 코드
  useEffect(() => {
    if (!owner || problem === null) return;
    const opening = openDraft(browserStorage(), problem);
    setFiles(opening.files);
    setDraftNotice(opening.notice);
    // 방문자로 보던 파일이 저장된 묶음에도 있으면 그대로, 없으면 첫 파일
    const keep = (previous: { kind: string; path: string } | null) =>
      previous?.kind === "file" && opening.files.some((file) => file.path === previous.path);
    const first = opening.files[0]?.path;
    setOpenFile((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
    setSelection((previous) => (keep(previous) ? previous : first === undefined ? null : { kind: "file", path: first }));
  }, [owner, problem]);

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

  const editable = owner && openFile?.kind === "file";
  const openContent = openFile === null ? null
    : (openFile.kind === "test" ? tests : files).find((file) => file.path === openFile.path)?.content ?? null;

  const editContent = (value: string) => {
    if (!editable || openFile === null) return;
    applyChange(writeFile(files, openFile.path, value, tests));
  };

  const createNewFile = () => {
    const answer = window.prompt("새 파일의 경로(예: pkg/helper.py)", selection?.kind === "folder" ? `${selection.path}/` : "");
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

  const isSelected = (kind: NonNullable<Selection>["kind"], path: string) => selection?.kind === kind && selection.path === path;

  return (
    <div className={styles.workspace}>
      <WorkspaceHead problemPath={problemPath} title={readyProblem.title} />

      <section aria-label="문제" className={styles.statement}>
        <Markdown markdown={statementOf(readyProblem)} docPath={`${readyProblem.path}/problem.md`} />
      </section>

      <div className={styles.tree}>
        <section aria-label="파일" className={styles.panel}>
          <h2 className={styles.panelTitle}>파일</h2>
          {owner && (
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
      </div>

      <section aria-label="편집기" className={styles.editor}>
        {rejection && <p role="alert" className={styles.notice}>{rejection.text}</p>}
        {owner && draftNotice && <p role="alert" className={styles.notice}>{DRAFT_NOTICE_TEXT[draftNotice]}</p>}
        {owner && saveFailed && <p role="alert" className={styles.notice}>{SAVE_FAILED_TEXT}</p>}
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
    </div>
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

/** 임시 저장 — 쓰던 묶음을 localStorage 에 문제 경로마다 둔다(명세 ⑭ §24 "임시 저장"). 계약: `TESTING-practice.md` "임시 저장".
 *  여러 탭에서 같은 문제를 쓰면 다른 탭이 저장한 글을 모르고 덮지 않는다 — 충돌한 탭의 글은 사람이 고를 때까지 따로 둔 자리에 간다.
 *  단순화: 읽기와 쓰기가 두 탭에서 같은 순간(밀리초)에 겹치면 막지 못한다 — 그렇게 잃는 일이 실제로 생기면 `navigator.locks` 로 한 탭씩 쓰게 한다. */
import type { PracticeFile } from "./practiceContract";
import { pathProblem } from "./fileBundle";

export const DRAFT_KEY_PREFIX = "practice.draft:";
/** 충돌한 탭이 제 글을 따로 두는 자리 — `practice.draft-kept:<문제 경로>#<탭마다 다른 값>`(경로에는 `#` 가 올 수 없다) */
export const KEPT_KEY_PREFIX = "practice.draft-kept:";
export const DRAFT_VERSION = 1;

/** 저장의 꼴 — `{"version":1,"contentSha":"<읽은 판>","files":[{"path","content"}]}` */
export interface StoredDraft { version: number; contentSha: string; files: PracticeFile[] }

export type DraftNotice = "problem_changed" | "draft_discarded";
export interface DraftOpening { files: PracticeFile[]; restored: boolean; notice: DraftNotice | null }

export function draftKeyOf(problemPath: string): string {
  return `${DRAFT_KEY_PREFIX}${problemPath}`;
}

const keptPrefixOf = (problemPath: string) => `${KEPT_KEY_PREFIX}${problemPath}#`;

/** 그 문제의 저장에 쓰는 열쇠인가 — 다른 탭의 `storage` 사건을 가릴 때 */
export function isDraftKeyOf(problemPath: string, key: string): boolean {
  return key === draftKeyOf(problemPath) || key.startsWith(keptPrefixOf(problemPath));
}

/** 저장된 글을 꼴대로 읽는다 — 하나라도 어긋나면 null(깨짐). 경로 규칙까지 본다: 깨진 경로가 편집기 · 제출로 새지 않게 */
function parseDraft(raw: string): StoredDraft | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const draft = value as { version?: unknown; contentSha?: unknown; files?: unknown };
  if (draft.version !== DRAFT_VERSION || typeof draft.contentSha !== "string" || !Array.isArray(draft.files)) return null;
  const files: PracticeFile[] = [];
  for (const entry of draft.files as unknown[]) {
    if (typeof entry !== "object" || entry === null) return null;
    const { path, content } = entry as { path?: unknown; content?: unknown };
    if (typeof path !== "string" || typeof content !== "string" || pathProblem(path) !== null) return null;
    files.push({ path, content });
  }
  return { version: DRAFT_VERSION, contentSha: draft.contentSha, files };
}

/** 저장소를 막아 둔 브라우저면 없는 것으로 본다 — 시작 코드로 쓰게 한다 */
function readRaw(storage: Storage | null, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

function readDraft(storage: Storage | null, key: string): StoredDraft | null {
  const raw = readRaw(storage, key);
  return raw === null ? null : parseDraft(raw);
}

/** 막힌 저장소에서도 던지지 않는다 — 화면은 이미 제 묶음으로 쓰고 있어 그대로 둔다 */
function removeKey(storage: Storage | null, key: string): void {
  try { storage?.removeItem(key); } catch { /* 위와 같다 */ }
}

const versionNoticeOf = (draft: StoredDraft, contentSha: string): DraftNotice | null => (draft.contentSha === contentSha ? null : "problem_changed");

/** 문제를 열 때의 묶음 — 저장된 것이 없으면 시작 코드 · 깨졌으면 지우고 시작 코드(알림) · 판이 다르면 쓰던 것 그대로(알림) */
export function openDraft(storage: Storage | null, problem: { path: string; content_sha: string; starter: PracticeFile[] }): DraftOpening {
  const starter: DraftOpening = { files: problem.starter, restored: false, notice: null };
  if (storage === null) return starter;
  const raw = readRaw(storage, draftKeyOf(problem.path));
  if (raw === null) return starter;
  const draft = parseDraft(raw);
  if (draft === null) {
    clearDraft(storage, problem.path);
    return { ...starter, notice: "draft_discarded" };
  }
  // 판이 바뀌었어도 쓰던 것을 버리지 않는다 — 시작 코드가 달라졌을 수 있다는 것만 알린다
  return { files: draft.files, restored: true, notice: versionNoticeOf(draft, problem.content_sha) };
}

/** 저장 — 성공하면 true, 저장소가 없거나 던지면(용량) false(던지지 않는다 — 화면이 알리고 계속 쓰게 한다) */
export function saveDraft(storage: Storage | null, problemPath: string, contentSha: string, files: readonly PracticeFile[]): boolean {
  return writeDraft(storage, draftKeyOf(problemPath), contentSha, files) !== null;
}

/** 쓴 글 그대로를 돌려준다(뒤에 다른 탭이 바꿨는지 견준다) — 쓰지 못했으면 null */
function writeDraft(storage: Storage | null, key: string, contentSha: string, files: readonly PracticeFile[]): string | null {
  if (storage === null) return null;
  const draft: StoredDraft = { version: DRAFT_VERSION, contentSha, files: files.map(({ path, content }) => ({ path, content })) };
  const raw = JSON.stringify(draft);
  try {
    storage.setItem(key, raw);
    return raw;
  } catch {
    return null;
  }
}

/** 지운다 — 던지지 않는다 */
export function clearDraft(storage: Storage | null, problemPath: string): void {
  removeKey(storage, draftKeyOf(problemPath));
}

// ---- 여러 탭 — 아래의 함수는 받은 `TabDraft` 를 바꾸지 않고 새것을 돌려준다 ----

/** 한 탭이 연 문제 하나의 임시 저장 */
export interface TabDraft {
  problemPath: string;
  contentSha: string;
  /** 충돌한 동안 이 탭의 글을 두는 열쇠 */
  keptKey: string;
  /** 지금 이 탭의 묶음(아직 저장하지 않은 편집까지) */
  files: readonly PracticeFile[];
  /** 이 탭이 마지막으로 읽었거나 쓴 글 — 충돌한 동안에는 충돌하기 전의 것 */
  seenRaw: string | null;
  /** 저장할 만한 편집이 있었다 — 연 그대로면 따로 두지 않는다 */
  edited: boolean;
  /** 다른 탭이 저장한 글과 다르다 — 사람이 고르기를 기다린다 */
  conflicted: boolean;
  /** 문제를 열 때 남아 있던, 다른 탭이 고르지 않은 글(그 탭은 닫혔거나 아직 충돌 중이다) — 앞에서부터 하나씩 묻는다 */
  leftoverKeys: readonly string[];
}

/** 한 걸음의 결과 — `saved` 는 이 탭의 글이 저장됐는가, 쓰지 않아 알 수 없으면 null */
export interface TabDraftStep { tab: TabDraft; saved: boolean | null }
/** 다른 글을 가져온 결과 — 가져올 글이 없어졌거나 깨졌으면 `taken` 은 null 이고 이 탭의 묶음은 그대로다 */
export interface TabDraftTake extends TabDraftStep { taken: { files: PracticeFile[]; notice: DraftNotice | null } | null }

/** 사람에게 물을 것 — 충돌이 먼저다(남은 글을 가져와도 충돌한 채로는 저장할 수 없다).
 *  편집하지 않은 탭의 충돌(`unedited_conflict`)은 이 탭의 글을 따로 두지 않아 알림의 글이 다르다 */
export type DraftChoice = "conflict" | "unedited_conflict" | "leftover";
export function draftChoiceOf(tab: TabDraft): DraftChoice | null {
  if (tab.conflicted) return tab.edited ? "conflict" : "unedited_conflict";
  return tab.leftoverKeys.length > 0 ? "leftover" : null;
}

/** 경로와 글이 모두 같은가 — 차례는 보지 않는다 */
function hasSameFiles(first: readonly PracticeFile[], second: readonly PracticeFile[]): boolean {
  return first.length === second.length
    && first.every(({ path, content }) => second.some((other) => other.path === path && other.content === content));
}

/** 이 탭이 모르는 글이 저장돼 있고 그 파일들이 이 탭의 것과도 다르다 — 없어졌거나 깨진 것은 잃을 것이 없어 충돌이 아니다.
 *  이미 충돌했으면 저장된 글이 알던 글로 돌아와도 풀지 않는다 — 사람이 아직 고르지 않았다 */
function isConflict(storedRaw: string | null, tab: TabDraft): boolean {
  if (storedRaw === null || (storedRaw === tab.seenRaw && !tab.conflicted)) return false;
  const stored = parseDraft(storedRaw);
  return stored !== null && !hasSameFiles(stored.files, tab.files);
}

/** 물을 만한 남은 글만 — 저장된 글(`savedFiles`)과 같은 것과 깨진 것은 지운다 */
function unansweredLeftovers(storage: Storage | null, keys: readonly string[], savedFiles: readonly PracticeFile[]): string[] {
  return keys.filter((key) => {
    const leftover = readDraft(storage, key);
    if (leftover !== null && !hasSameFiles(leftover.files, savedFiles)) return true;
    removeKey(storage, key);
    return false;
  });
}

function keptKeysOf(storage: Storage | null, problemPath: string): string[] {
  try {
    return Array.from({ length: storage?.length ?? 0 }, (_, index) => storage?.key(index) ?? "")
      .filter((key) => key.startsWith(keptPrefixOf(problemPath)));
  } catch {
    return [];
  }
}

/** 문제를 열 때 — `openDraft` 의 묶음과, 이 탭이 이어 갈 것. `tabId` 는 탭마다 다른 값 */
export function openTabDraft(storage: Storage | null, problem: { path: string; content_sha: string; starter: PracticeFile[] }, tabId: string): { opening: DraftOpening; tab: TabDraft } {
  // 묶음보다 먼저 읽는다 — 그 사이 다른 탭이 저장하면 모르는 글로 남아 충돌로 드러난다
  const seenRaw = readRaw(storage, draftKeyOf(problem.path));
  const opening = openDraft(storage, problem);
  const leftoverKeys = unansweredLeftovers(storage, keptKeysOf(storage, problem.path), opening.files);
  return {
    opening,
    tab: {
      problemPath: problem.path, contentSha: problem.content_sha, keptKey: `${keptPrefixOf(problem.path)}${tabId}`,
      files: opening.files, seenRaw, edited: false, conflicted: false, leftoverKeys,
    },
  };
}

/** 저장소와 맞춘다 — 이 탭이 저장할 때(`editPending`)와 다른 탭의 저장을 알게 됐을 때.
 *  충돌이면 이 탭의 글은 따로 둔 자리로 가고(다른 탭이 지웠으면 다시 두고), 충돌이 아니거나 저절로 풀렸으면 제자리로 간다 */
export function syncTabDraft(storage: Storage | null, tab: TabDraft, editPending: boolean): TabDraftStep {
  const storedRaw = readRaw(storage, draftKeyOf(tab.problemPath));
  const known = { ...tab, leftoverKeys: tab.leftoverKeys.filter((key) => readRaw(storage, key) !== null) };
  if (isConflict(storedRaw, known)) {
    const saved = known.edited ? writeDraft(storage, known.keptKey, known.contentSha, known.files) !== null : null;
    return { tab: { ...known, conflicted: true }, saved };
  }
  if (editPending || (known.conflicted && known.edited)) return writeTabDraft(storage, known);
  return { tab: { ...known, seenRaw: storedRaw ?? known.seenRaw, conflicted: false }, saved: null };
}

/** 이 탭의 글을 제자리에 쓴다 — 따로 둔 것은 쓴 뒤에만 지운다 */
function writeTabDraft(storage: Storage | null, tab: TabDraft): TabDraftStep {
  const raw = writeDraft(storage, draftKeyOf(tab.problemPath), tab.contentSha, tab.files);
  if (raw === null) return { tab, saved: false };
  removeKey(storage, tab.keptKey);
  return { tab: { ...tab, seenRaw: raw, edited: true, conflicted: false }, saved: true };
}

/** 저장된 글과 같아진 남은 글은 더 묻지 않는다 — 저장에 성공했을 때만 */
function withoutAnsweredLeftovers(storage: Storage | null, step: TabDraftStep): TabDraftStep {
  if (step.saved !== true || step.tab.conflicted) return step;
  return { ...step, tab: { ...step.tab, leftoverKeys: unansweredLeftovers(storage, step.tab.leftoverKeys, step.tab.files) } };
}

/** 사람에게 물은 글 — 충돌이면 다른 탭이 저장한 것, 남은 코드면 맨 앞의 것. 묻기 전에 읽어 두고 고른 뒤에 견준다 */
export interface AskedDraft { key: string; raw: string | null }
export function askedDraftOf(storage: Storage | null, tab: TabDraft, choice: DraftChoice): AskedDraft {
  const key = choice === "leftover" ? tab.leftoverKeys[0] : draftKeyOf(tab.problemPath);
  return { key, raw: readRaw(storage, key) };
}

/** 물은 뒤에 다른 글이 왔다 — 사람이 모르는 글이라 덮거나 지우지 않는다. 없어진 것은 잃을 것이 없다 */
function hasUnaskedDraft(storage: Storage | null, asked: AskedDraft): boolean {
  const raw = readRaw(storage, asked.key);
  return raw !== null && raw !== asked.raw;
}

/** 이 탭의 코드로 저장 — 물은 글만 덮는다. 그 뒤에 온 글은 충돌로 남긴다 */
export function keepTabDraft(storage: Storage | null, tab: TabDraft, asked: AskedDraft): TabDraftStep {
  return withoutAnsweredLeftovers(storage, hasUnaskedDraft(storage, asked) ? syncTabDraft(storage, tab, true) : writeTabDraft(storage, tab));
}

/** 다른 탭의 코드 가져오기 — 지금 저장된 가장 새 글로. 그것이 없어졌거나 깨졌으면 이 탭의 글을 저장하고 충돌을 끝낸다 */
export function takeStoredDraft(storage: Storage | null, tab: TabDraft): TabDraftTake {
  const storedRaw = readRaw(storage, draftKeyOf(tab.problemPath));
  const stored = storedRaw === null ? null : parseDraft(storedRaw);
  if (stored === null) return { ...withoutAnsweredLeftovers(storage, writeTabDraft(storage, tab)), taken: null };
  removeKey(storage, tab.keptKey);
  return {
    tab: {
      ...tab, files: stored.files, seenRaw: storedRaw, edited: false, conflicted: false,
      leftoverKeys: unansweredLeftovers(storage, tab.leftoverKeys, stored.files),
    },
    saved: true,   // 화면의 글이 곧 저장된 글이다 — 앞의 저장 실패 알림을 거둔다
    taken: { files: stored.files, notice: versionNoticeOf(stored, tab.contentSha) },
  };
}

/** 남은 코드 가져오기 — 물은 것으로(그 뒤에 더 쓴 글이 있으면 그것으로) 바꾸고 저장한다. 저장하지 못했으면 남은 글도 지우지 않는다 */
export function takeLeftover(storage: Storage | null, tab: TabDraft, asked: AskedDraft): TabDraftTake {
  const leftover = readDraft(storage, asked.key);
  if (leftover === null) return { ...withoutLeftover(storage, tab, asked.key), taken: null };
  const step = syncTabDraft(storage, { ...tab, files: leftover.files, edited: true }, true);
  return { ...withoutAnsweredLeftovers(storage, step), taken: { files: leftover.files, notice: versionNoticeOf(leftover, tab.contentSha) } };
}

/** 남은 코드 지우기 — 물은 글만. 그 사이 그 탭이 더 썼으면 그대로 두고, 치웠어도 다음 것을 대신 지우지 않는다 */
export function dropLeftover(storage: Storage | null, tab: TabDraft, asked: AskedDraft): TabDraftStep {
  return hasUnaskedDraft(storage, asked) ? { tab, saved: null } : withoutLeftover(storage, tab, asked.key);
}

function withoutLeftover(storage: Storage | null, tab: TabDraft, leftoverKey: string): TabDraftStep {
  removeKey(storage, leftoverKey);
  return { tab: { ...tab, leftoverKeys: tab.leftoverKeys.filter((key) => key !== leftoverKey) }, saved: null };
}

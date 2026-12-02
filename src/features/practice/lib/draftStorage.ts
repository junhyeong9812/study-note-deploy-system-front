/** 임시 저장 — 쓰던 묶음을 localStorage 에 문제 경로마다 둔다(명세 ⑭ §24 "임시 저장"). 계약: `TESTING-practice.md` "임시 저장".
 *  단순화: 여러 탭에서 같은 문제를 쓰면 마지막에 저장한 탭이 이긴다 — 탭 사이를 맞추려면 `storage` 사건으로 다른 탭의 저장을 알린다. */
import type { PracticeFile } from "./practiceContract";
import { pathProblem } from "./fileBundle";

export const DRAFT_KEY_PREFIX = "practice.draft:";
export const DRAFT_VERSION = 1;

/** 저장의 꼴 — `{"version":1,"contentSha":"<읽은 판>","files":[{"path","content"}]}` */
export interface StoredDraft { version: number; contentSha: string; files: PracticeFile[] }

export type DraftNotice = "problem_changed" | "draft_discarded";
export interface DraftOpening { files: PracticeFile[]; restored: boolean; notice: DraftNotice | null }

export function draftKeyOf(problemPath: string): string {
  return `${DRAFT_KEY_PREFIX}${problemPath}`;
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

/** 문제를 열 때의 묶음 — 저장된 것이 없으면 시작 코드 · 깨졌으면 지우고 시작 코드(알림) · 판이 다르면 쓰던 것 그대로(알림) */
export function openDraft(storage: Storage | null, problem: { path: string; content_sha: string; starter: PracticeFile[] }): DraftOpening {
  const starter: DraftOpening = { files: problem.starter, restored: false, notice: null };
  if (storage === null) return starter;
  const key = draftKeyOf(problem.path);
  let raw: string | null;
  try { raw = storage.getItem(key); } catch { return starter; }   // 저장소를 막아 둔 브라우저 — 시작 코드로 쓰게 한다
  if (raw === null) return starter;
  const draft = parseDraft(raw);
  if (draft === null) {
    clearDraft(storage, problem.path);
    return { ...starter, notice: "draft_discarded" };
  }
  // 판이 바뀌었어도 쓰던 것을 버리지 않는다 — 시작 코드가 달라졌을 수 있다는 것만 알린다
  return { files: draft.files, restored: true, notice: draft.contentSha === problem.content_sha ? null : "problem_changed" };
}

/** 저장 — 성공하면 true, 저장소가 없거나 던지면(용량) false(던지지 않는다 — 화면이 알리고 계속 쓰게 한다) */
export function saveDraft(storage: Storage | null, problemPath: string, contentSha: string, files: readonly PracticeFile[]): boolean {
  if (storage === null) return false;
  const draft: StoredDraft = { version: DRAFT_VERSION, contentSha, files: files.map(({ path, content }) => ({ path, content })) };
  try {
    storage.setItem(draftKeyOf(problemPath), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** 지운다 — 던지지 않는다 */
export function clearDraft(storage: Storage | null, problemPath: string): void {
  try { storage?.removeItem(draftKeyOf(problemPath)); } catch { /* 막힌 저장소 — 화면은 이미 시작 코드로 쓰고 있어 그대로 둔다 */ }
}

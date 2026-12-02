/** 임시 저장 — 쓰던 묶음을 localStorage 에 문제 경로마다 둔다(명세 ⑭ §24 "임시 저장").
 *  뼈대(P4-1) — 몸은 구현 워커가 쓴다. 계약: `TESTING-practice.md` "임시 저장". */
import type { PracticeFile } from "./practiceContract";

export const DRAFT_KEY_PREFIX = "practice.draft:";
export const DRAFT_VERSION = 1;

/** 저장의 꼴 — `{"version":1,"contentSha":"<읽은 판>","files":[{"path","content"}]}` */
export interface StoredDraft { version: number; contentSha: string; files: PracticeFile[] }

export type DraftNotice = "problem_changed" | "draft_discarded";
export interface DraftOpening { files: PracticeFile[]; restored: boolean; notice: DraftNotice | null }

export function draftKeyOf(problemPath: string): string { void problemPath; throw new Error("P4"); }

/** 문제를 열 때의 묶음 — 저장된 것이 없으면 시작 코드 · 깨졌으면 지우고 시작 코드(알림) · 판이 다르면 쓰던 것 그대로(알림) */
export function openDraft(storage: Storage | null, problem: { path: string; content_sha: string; starter: PracticeFile[] }): DraftOpening {
  void storage; void problem; throw new Error("P4");
}

/** 저장 — 성공하면 true, 저장소가 없거나 던지면 false(던지지 않는다) */
export function saveDraft(storage: Storage | null, problemPath: string, contentSha: string, files: readonly PracticeFile[]): boolean {
  void storage; void problemPath; void contentSha; void files; throw new Error("P4");
}

/** 지운다 — 던지지 않는다 */
export function clearDraft(storage: Storage | null, problemPath: string): void { void storage; void problemPath; throw new Error("P4"); }

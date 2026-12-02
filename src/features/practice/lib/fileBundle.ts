/** 파일 묶음(브라우저 안의 작업물) — 순수 조작. 경로의 규칙과 상한을 backend 와 같은 눈으로 미리 본다(명세 ⑭ §24 "파일 묶음").
 *  뼈대(P4-1) — 몸은 구현 워커가 쓴다. 계약: `TESTING-practice.md` "파일 묶음". */
import type { PracticeFile } from "./practiceContract";

/** 상한 — 파일 수와 합은 테스트 파일과 합쳐 센다(backend `SubmissionFiles` 와 같은 눈) · 바이트는 UTF-8 */
export const BUNDLE_LIMITS = { maxFiles: 200, maxFileBytes: 262_144, maxTotalBytes: 2_097_152, maxDepth: 32 } as const;

/** 조작을 하지 못한 까닭 — 화면의 문구는 `bundleRejectionText` */
export type BundleRejection =
  | "invalid_path" | "path_taken" | "file_folder_conflict" | "test_path"
  | "too_many_files" | "file_too_large" | "bundle_too_large" | "not_found";

/** 조작의 결과 — 어기면 묶음은 그대로이고(받은 배열을 바꾸지 않는다) 까닭만 돌려준다 */
export type BundleChange = { ok: true; files: PracticeFile[] } | { ok: false; reason: BundleRejection };


/** 경로가 규칙에 맞으면 null, 아니면 `invalid_path` */
export function pathProblem(path: string): BundleRejection | null { void path; throw new Error("P4"); }

/** 빈 파일 하나를 만든다 */
export function createFile(files: readonly PracticeFile[], path: string, tests: readonly PracticeFile[]): BundleChange {
  void files; void path; void tests; throw new Error("P4");
}

/** 파일 하나의 글을 바꾼다 */
export function writeFile(files: readonly PracticeFile[], path: string, content: string, tests: readonly PracticeFile[]): BundleChange {
  void files; void path; void content; void tests; throw new Error("P4");
}

/** 파일 또는 폴더(그 아래의 파일 전부)의 경로를 바꾼다 */
export function renamePath(files: readonly PracticeFile[], from: string, to: string, tests: readonly PracticeFile[]): BundleChange {
  void files; void from; void to; void tests; throw new Error("P4");
}

/** 파일 또는 폴더(그 아래의 파일 전부)를 지운다 */
export function deletePath(files: readonly PracticeFile[], path: string): BundleChange {
  void files; void path; throw new Error("P4");
}

/** 까닭의 문구(화면의 글자) */
export function bundleRejectionText(reason: BundleRejection): string { void reason; throw new Error("P4"); }

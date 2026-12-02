/** 파일 묶음(브라우저 안의 작업물) — 순수 조작. 경로의 규칙과 상한을 backend 와 같은 눈으로 미리 본다(명세 ⑭ §24 "파일 묶음").
 *  계약: `TESTING-practice.md` "파일 묶음".
 *  단순화: 폴더는 파일 경로로만 있다(빈 폴더를 둘 수 없다) — 빈 폴더가 필요해지면 묶음에 폴더 목록을 따로 둔다. */
import type { PracticeFile } from "./practiceContract";

/** 상한 — 파일 수와 합은 테스트 파일과 합쳐 센다(backend `SubmissionFiles` 와 같은 눈) · 바이트는 UTF-8 */
export const BUNDLE_LIMITS = { maxFiles: 200, maxFileBytes: 262_144, maxTotalBytes: 2_097_152, maxDepth: 32 } as const;

/** 조작을 하지 못한 까닭 — 화면의 문구는 `bundleRejectionText` */
export type BundleRejection =
  | "invalid_path" | "path_taken" | "file_folder_conflict" | "test_path"
  | "too_many_files" | "file_too_large" | "bundle_too_large" | "not_found";

/** 조작의 결과 — 어기면 묶음은 그대로이고(받은 배열을 바꾸지 않는다) 까닭만 돌려준다 */
export type BundleChange = { ok: true; files: PracticeFile[] } | { ok: false; reason: BundleRejection };

/** 경로 조각 — backend `PracticePath.isSegment` 와 같다(`.` 으로 시작하면 `.` · `..` · 숨김이 모두 걸린다) */
const SEGMENT = /^[A-Za-z0-9._-]+$/;

const utf8 = new TextEncoder();
const byteLengthOf = (content: string) => utf8.encode(content).byteLength;

const rejected = (reason: BundleRejection): BundleChange => ({ ok: false, reason });

/** 경로가 규칙에 맞으면 null, 아니면 `invalid_path` */
export function pathProblem(path: string): BundleRejection | null {
  const segments = path.split("/");
  if (segments.length > BUNDLE_LIMITS.maxDepth) return "invalid_path";
  return segments.every((segment) => SEGMENT.test(segment) && !segment.startsWith(".")) ? null : "invalid_path";
}

/** 한 실행 폴더에서 두 경로가 부딪히는 꼴 — backend `PracticePath.collides` 처럼 대소문자를 가리지 않는다 */
function collisionOf(first: string, second: string): "same" | "file_folder" | null {
  const left = first.toLowerCase();
  const right = second.toLowerCase();
  if (left === right) return "same";
  return left.startsWith(`${right}/`) || right.startsWith(`${left}/`) ? "file_folder" : null;
}

/** 새 경로들이 테스트 · 남은 파일과 겹치는지 — 테스트와의 겹침이 먼저다(어차피 덮인다는 까닭이 더 정확하다) */
function placementProblem(newPaths: readonly string[], others: readonly PracticeFile[], tests: readonly PracticeFile[]): BundleRejection | null {
  for (const newPath of newPaths) {
    if (tests.some((test) => collisionOf(newPath, test.path) !== null)) return "test_path";
  }
  for (const newPath of newPaths) {
    for (const other of others) {
      const collision = collisionOf(newPath, other.path);
      if (collision === "same") return "path_taken";
      if (collision === "file_folder") return "file_folder_conflict";
    }
  }
  return null;
}

/** 크기의 상한 — 바뀐 파일 하나와, 테스트와 합친 전체 */
function sizeProblem(files: readonly PracticeFile[], changedContent: string, tests: readonly PracticeFile[]): BundleRejection | null {
  if (byteLengthOf(changedContent) > BUNDLE_LIMITS.maxFileBytes) return "file_too_large";
  let totalBytes = 0;
  for (const entry of [...files, ...tests]) totalBytes += byteLengthOf(entry.content);
  return totalBytes > BUNDLE_LIMITS.maxTotalBytes ? "bundle_too_large" : null;
}

/** `path` 그 파일이거나 그 폴더 아래의 파일인가 — `pkg` 는 `pkg/…` 만(`pkg2/` · `pkg.py` 는 아니다) */
const isAtOrUnder = (entryPath: string, path: string) => entryPath === path || entryPath.startsWith(`${path}/`);

/** 빈 파일 하나를 만든다 */
export function createFile(files: readonly PracticeFile[], path: string, tests: readonly PracticeFile[]): BundleChange {
  const problem = pathProblem(path) ?? placementProblem([path], files, tests);
  if (problem !== null) return rejected(problem);
  if (files.length + tests.length + 1 > BUNDLE_LIMITS.maxFiles) return rejected("too_many_files");
  return { ok: true, files: [...files, { path, content: "" }] };
}

/** 파일 하나의 글을 바꾼다 */
export function writeFile(files: readonly PracticeFile[], path: string, content: string, tests: readonly PracticeFile[]): BundleChange {
  if (!files.some((entry) => entry.path === path)) return rejected("not_found");
  const written = files.map((entry) => (entry.path === path ? { path, content } : entry));
  const problem = sizeProblem(written, content, tests);
  return problem === null ? { ok: true, files: written } : rejected(problem);
}

/** 파일 또는 폴더(그 아래의 파일 전부)의 경로를 바꾼다 */
export function renamePath(files: readonly PracticeFile[], from: string, to: string, tests: readonly PracticeFile[]): BundleChange {
  const moving = files.filter((entry) => isAtOrUnder(entry.path, from));
  if (moving.length === 0) return rejected("not_found");
  const movedPathOf = (entryPath: string) => to + entryPath.slice(from.length);
  const movedPaths = moving.map((entry) => movedPathOf(entry.path));
  const invalid = movedPaths.map(pathProblem).find((problem) => problem !== null);
  if (invalid) return rejected(invalid);
  // 겹침은 옮기지 않는 파일과만 본다 — 자기 경로의 대소문자만 바꾸는 것은 된다
  const staying = files.filter((entry) => !isAtOrUnder(entry.path, from));
  const problem = placementProblem(movedPaths, staying, tests);
  if (problem !== null) return rejected(problem);
  return { ok: true, files: files.map((entry) => (isAtOrUnder(entry.path, from) ? { path: movedPathOf(entry.path), content: entry.content } : entry)) };
}

/** 파일 또는 폴더(그 아래의 파일 전부)를 지운다 */
export function deletePath(files: readonly PracticeFile[], path: string): BundleChange {
  const remaining = files.filter((entry) => !isAtOrUnder(entry.path, path));
  return remaining.length === files.length ? rejected("not_found") : { ok: true, files: remaining };
}

const REJECTION_TEXT: Record<BundleRejection, string> = {
  invalid_path: "경로는 영문자 · 숫자 · 점 · 밑줄 · 하이픈의 조각을 / 로 이은 것이어야 합니다 — 점으로 시작하는 조각 · 빈 조각은 안 되고 32단까지입니다.",
  path_taken: "같은 경로의 파일이 이미 있습니다(대소문자만 달라도 같은 자리입니다).",
  file_folder_conflict: "파일과 폴더가 같은 이름을 쓸 수 없습니다.",
  test_path: "테스트 파일과 겹치는 경로입니다 — 채점할 때 테스트 파일이 덮어씁니다.",
  too_many_files: "파일은 테스트 파일과 합쳐 200개까지입니다.",
  file_too_large: "파일 하나는 256KB(262,144바이트)까지입니다.",
  bundle_too_large: "파일은 테스트 파일과 합쳐 2MB(2,097,152바이트)까지입니다.",
  not_found: "그 경로의 파일이 없습니다.",
};

/** 까닭의 문구(화면의 글자) */
export function bundleRejectionText(reason: BundleRejection): string {
  return REJECTION_TEXT[reason];
}

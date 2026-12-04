import { describe, expect, it } from "vitest";
import type { PracticeFile } from "./practiceContract";
import {
  BUNDLE_LIMITS, bundleRejectionText, createFile, deletePath, pathProblem, renamePath, writeFile,
  type BundleChange, type BundleRejection,
} from "./fileBundle";

/*
 * 파일 묶음(명세 ⑭ §24 "파일 묶음") — 브라우저 안의 작업물을 바꾸는 순수 조작.
 * 지키는 줄(TESTING-practice.md "파일 묶음"):
 * - 경로의 규칙은 backend 와 같은 눈: 조각 `[A-Za-z0-9._-]+` · `.` 으로 시작하지 않음(`.` · `..` · 숨김) · 빈 조각(절대 경로 · `//` · 끝의 `/`) · 32단까지.
 * - 겹침은 대소문자를 가리지 않는다: 같은 경로 = `path_taken` · 파일과 폴더(`a` 와 `a/b`) = `file_folder_conflict` · 테스트와 어떻게든 겹치면 `test_path`.
 * - 상한은 테스트 파일과 합쳐 센다(backend `SubmissionFiles` 와 같음): 200개 · 하나 262,144바이트 · 합 2,097,152바이트 — UTF-8 바이트.
 * - 어긴 조작은 받은 배열을 바꾸지 않고 `{ ok: false, reason }` 만 돌려준다.
 */

const file = (path: string, content = ""): PracticeFile => ({ path, content });
const filesOf = (...paths: string[]) => paths.map((path) => file(path, `# ${path}`));
const NO_TESTS: PracticeFile[] = [];
const TESTS = [file("conftest.py", "import pytest"), file("test_solution.py", "def test_a(): pass"), file("helpers/data.txt", "1 2 3")];

const sortedPaths = (files: readonly PracticeFile[]) => files.map((entry) => entry.path).sort();

function accepted(change: BundleChange): PracticeFile[] {
  expect(change, JSON.stringify(change).slice(0, 200)).toMatchObject({ ok: true });
  return (change as { ok: true; files: PracticeFile[] }).files;
}

/** 어긴 조작 — 까닭이 맞고, 받은 배열이 그대로다 */
function expectRejected(operate: (files: PracticeFile[]) => BundleChange, files: PracticeFile[], reason: BundleRejection) {
  const snapshot = structuredClone(files);
  const change = operate(files);
  expect(change).toEqual({ ok: false, reason });
  expect(files, "어긴 조작이 받은 묶음을 바꿨다").toEqual(snapshot);
}

/** 바이트 수가 정확히 `bytes` 인 한글 글(3바이트 글자 + 모자라는 만큼 ASCII) */
function koreanTextOfBytes(bytes: number): string {
  const hangulCount = Math.floor(bytes / 3);
  return "가".repeat(hangulCount) + "a".repeat(bytes - hangulCount * 3);
}

describe("파일 묶음 — 경로의 규칙", () => {
  it.each([
    "solution.py", "pkg/util.py", "a-b_c.d/e.py", "A1.py", "x..y.py", Array(BUNDLE_LIMITS.maxDepth).fill("d").join("/"),
  ])("규칙에 맞는 경로(%s)로 파일을 만든다", (path) => {
    const files = accepted(createFile([], path, NO_TESTS));
    expect(files).toEqual([file(path, "")]);
    expect(pathProblem(path)).toBeNull();
  });

  it.each([
    ["빈 경로", ""],
    ["절대 경로", "/solution.py"],
    ["빈 조각", "pkg//util.py"],
    ["끝의 빗금", "pkg/"],
    [". 으로 시작하는 조각", ".env"],
    ["안쪽의 숨김 조각", "pkg/.hidden/a.py"],
    ["점 하나", "."],
    ["점 둘", ".."],
    ["위로 가는 경로", "../outside.py"],
    ["안쪽의 위로 가기", "pkg/../a.py"],
    ["빈칸", "my file.py"],
    ["한글 이름", "풀이.py"],
    ["역빗금", "pkg\\a.py"],
    ["쌍점", "c:solution.py"],
    ["33단", Array(BUNDLE_LIMITS.maxDepth + 1).fill("d").join("/")],
  ])("%s(%s)는 invalid_path — 묶음은 그대로", (_label, path) => {
    const files = filesOf("solution.py");
    expectRejected((current) => createFile(current, path, NO_TESTS), files, "invalid_path");
    expect(pathProblem(path)).toBe("invalid_path");
  });
});

describe("파일 묶음 — 겹침", () => {
  it("같은 경로는 path_taken — 대소문자만 달라도", () => {
    const files = filesOf("solution.py");
    expectRejected((current) => createFile(current, "solution.py", NO_TESTS), files, "path_taken");
    expectRejected((current) => createFile(current, "Solution.PY", NO_TESTS), files, "path_taken");
  });

  it("파일 아래에 파일을 만들 수 없다(a 와 a/b) — file_folder_conflict", () => {
    const files = filesOf("a");
    expectRejected((current) => createFile(current, "a/b.py", NO_TESTS), files, "file_folder_conflict");
  });

  it("폴더와 같은 이름의 파일을 만들 수 없다(a/b 가 있을 때 a) — file_folder_conflict", () => {
    const files = filesOf("a/b.py");
    expectRejected((current) => createFile(current, "a", NO_TESTS), files, "file_folder_conflict");
    expectRejected((current) => createFile(current, "A", NO_TESTS), files, "file_folder_conflict");
  });

  it("이름의 앞이 같을 뿐인 경로(a 와 ab.py · a.py/와 a.pyc)는 겹치지 않는다", () => {
    const first = accepted(createFile(filesOf("a"), "ab.py", NO_TESTS));
    expect(sortedPaths(first)).toEqual(["a", "ab.py"]);
    const second = accepted(createFile(filesOf("a.py"), "a.pyc", NO_TESTS));
    expect(sortedPaths(second)).toEqual(["a.py", "a.pyc"]);
  });

  it.each([
    ["테스트와 같은 경로", "conftest.py"],
    ["대소문자만 다른 테스트 경로", "CONFTEST.py"],
    ["테스트 파일 아래", "test_solution.py/inner.py"],
    ["테스트 폴더와 같은 이름의 파일", "helpers"],
    ["테스트 폴더의 대소문자만 다른 이름", "Helpers"],
  ])("%s(%s)는 만들 수 없다 — test_path", (_label, path) => {
    const files = filesOf("solution.py");
    expectRejected((current) => createFile(current, path, TESTS), files, "test_path");
  });

  it("테스트와 겹치지 않는 비슷한 이름(helpers2.py · tests/conftest.py)은 만들 수 있다", () => {
    const withHelpers = accepted(createFile(filesOf("solution.py"), "helpers2.py", TESTS));
    expect(sortedPaths(withHelpers)).toEqual(["helpers2.py", "solution.py"]);
    const nested = accepted(createFile(filesOf("solution.py"), "tests/conftest.py", TESTS));
    expect(sortedPaths(nested)).toEqual(["solution.py", "tests/conftest.py"]);
  });
});

describe("파일 묶음 — 상한(테스트와 합쳐 · UTF-8 바이트)", () => {
  it("파일은 테스트와 합쳐 200개까지 — 200번째는 되고 201번째는 too_many_files", () => {
    const oneTest = [file("test_a.py", "def test_a(): pass")];
    const files = Array.from({ length: BUNDLE_LIMITS.maxFiles - 2 }, (_unused, index) => file(`f${index}.py`));
    const atLimit = accepted(createFile(files, "last.py", oneTest));
    expect(atLimit).toHaveLength(BUNDLE_LIMITS.maxFiles - 1);
    expectRejected((current) => createFile(current, "one_more.py", oneTest), atLimit, "too_many_files");
  });

  it("파일 하나는 262,144바이트까지 — 딱 그만큼은 되고 1바이트 넘으면 file_too_large", () => {
    const files = filesOf("solution.py");
    const atLimit = accepted(writeFile(files, "solution.py", "a".repeat(BUNDLE_LIMITS.maxFileBytes), NO_TESTS));
    expect(atLimit.find((entry) => entry.path === "solution.py")?.content).toHaveLength(BUNDLE_LIMITS.maxFileBytes);
    expectRejected((current) => writeFile(current, "solution.py", "a".repeat(BUNDLE_LIMITS.maxFileBytes + 1), NO_TESTS), files, "file_too_large");
  });

  it("크기는 글자 수가 아니라 UTF-8 바이트다 — 한글 87,382자(262,146바이트)는 file_too_large, 262,144바이트의 한글 글은 된다", () => {
    const files = filesOf("solution.py");
    const tooLarge = "가".repeat(87_382);
    expect(tooLarge.length).toBeLessThan(BUNDLE_LIMITS.maxFileBytes);
    expectRejected((current) => writeFile(current, "solution.py", tooLarge, NO_TESTS), files, "file_too_large");
    const atLimit = koreanTextOfBytes(BUNDLE_LIMITS.maxFileBytes);
    const written = accepted(writeFile(files, "solution.py", atLimit, NO_TESTS));
    expect(written.find((entry) => entry.path === "solution.py")?.content).toBe(atLimit);
  });

  it("합은 테스트와 합쳐 2,097,152바이트까지 — 한글로 꽉 채우면 되고, 테스트 1바이트가 더해지면 bundle_too_large", () => {
    const fullFile = koreanTextOfBytes(BUNDLE_LIMITS.maxFileBytes);
    const fileCount = BUNDLE_LIMITS.maxTotalBytes / BUNDLE_LIMITS.maxFileBytes;   // 8
    let files = Array.from({ length: fileCount }, (_unused, index) => file(`part${index}.txt`));
    for (let index = 0; index < fileCount; index++) {
      files = accepted(writeFile(files, `part${index}.txt`, fullFile, NO_TESTS));
    }
    expect(files.every((entry) => entry.content === fullFile)).toBe(true);

    const oneByteTest = [file("test_x.py", "x")];
    const almostFull = files.map((entry, index) => (index === fileCount - 1 ? file(entry.path, "") : entry));
    expectRejected((current) => writeFile(current, `part${fileCount - 1}.txt`, fullFile, oneByteTest), almostFull, "bundle_too_large");
    // 같은 글을 테스트 없이 쓰면 된다 — 까닭이 테스트의 1바이트임을 가른다
    expect(writeFile(almostFull, `part${fileCount - 1}.txt`, fullFile, NO_TESTS)).toMatchObject({ ok: true });
  });
});

describe("파일 묶음 — 글 바꾸기", () => {
  it("그 파일의 글만 바뀌고 다른 파일은 그대로 · 받은 배열은 바뀌지 않는다", () => {
    const files = filesOf("solution.py", "pkg/util.py");
    const snapshot = structuredClone(files);
    const written = accepted(writeFile(files, "pkg/util.py", "def helper():\n    return 1\n", NO_TESTS));
    expect(written.find((entry) => entry.path === "pkg/util.py")?.content).toBe("def helper():\n    return 1\n");
    expect(written.find((entry) => entry.path === "solution.py")?.content).toBe("# solution.py");
    expect(files).toEqual(snapshot);
  });

  it("없는 파일 · 테스트 파일의 글은 바꿀 수 없다 — not_found", () => {
    const files = filesOf("solution.py");
    expectRejected((current) => writeFile(current, "missing.py", "x", TESTS), files, "not_found");
    expectRejected((current) => writeFile(current, "conftest.py", "x", TESTS), files, "not_found");
  });
});

describe("파일 묶음 — 이름 바꾸기", () => {
  it("파일의 경로를 바꾼다 — 글은 그대로 따라간다", () => {
    const files = [file("a.py", "print('a')"), file("b.py", "print('b')")];
    const renamed = accepted(renamePath(files, "a.py", "pkg/main.py", TESTS));
    expect([...renamed].sort((left, right) => left.path.localeCompare(right.path)))
      .toEqual([file("b.py", "print('b')"), file("pkg/main.py", "print('a')")]);
  });

  it("폴더의 경로를 바꾸면 그 아래 파일이 모두 옮겨 가고, 이름의 앞만 같은 pkg2/ · pkg.py 는 그대로다", () => {
    const files = [file("pkg/a.py", "A"), file("pkg/sub/b.py", "B"), file("pkg2/c.py", "C"), file("pkg.py", "D")];
    const renamed = accepted(renamePath(files, "pkg", "lib", NO_TESTS));
    expect(Object.fromEntries(renamed.map((entry) => [entry.path, entry.content])))
      .toEqual({ "lib/a.py": "A", "lib/sub/b.py": "B", "pkg2/c.py": "C", "pkg.py": "D" });
  });

  it("자기 경로의 대소문자만 바꾸는 것은 된다(겹침은 다른 파일과만 본다)", () => {
    const renamed = accepted(renamePath([file("solution.py", "x")], "solution.py", "Solution.py", NO_TESTS));
    expect(renamed).toEqual([file("Solution.py", "x")]);
  });

  it.each([
    ["있는 경로로", "b.py", "path_taken"],
    ["대소문자만 다른 있는 경로로", "B.PY", "path_taken"],
    ["있는 파일의 아래로", "b.py/a.py", "file_folder_conflict"],
    ["있는 폴더의 이름으로", "pkg", "file_folder_conflict"],
    ["테스트 경로로", "conftest.py", "test_path"],
    ["규칙에 어긋난 경로로", "../a.py", "invalid_path"],
  ] as const)("%s(%s) 바꿀 수 없다 — %s", (_label, to, reason) => {
    const files = filesOf("a.py", "b.py", "pkg/x.py");
    expectRejected((current) => renamePath(current, "a.py", to, TESTS), files, reason);
  });

  it("폴더를 옮긴 결과가 테스트와 겹치면 test_path", () => {
    const files = filesOf("pkg/data.txt");
    expectRejected((current) => renamePath(current, "pkg", "helpers", TESTS), files, "test_path");
  });

  it("없는 경로 · 테스트 파일은 바꿀 수 없다 — not_found", () => {
    const files = filesOf("a.py");
    expectRejected((current) => renamePath(current, "missing.py", "b.py", TESTS), files, "not_found");
    expectRejected((current) => renamePath(current, "conftest.py", "b.py", TESTS), files, "not_found");
  });
});

describe("파일 묶음 — 지우기", () => {
  it("파일 하나를 지운다", () => {
    const removed = accepted(deletePath(filesOf("a.py", "b.py"), "a.py"));
    expect(sortedPaths(removed)).toEqual(["b.py"]);
  });

  it("폴더를 지우면 그 아래 파일이 모두 지워지고, 이름의 앞만 같은 pkg2/ · pkg.py 는 남는다", () => {
    const files = filesOf("pkg/a.py", "pkg/sub/b.py", "pkg2/c.py", "pkg.py", "main.py");
    const snapshot = structuredClone(files);
    const removed = accepted(deletePath(files, "pkg"));
    expect(sortedPaths(removed)).toEqual(["main.py", "pkg.py", "pkg2/c.py"]);
    expect(files).toEqual(snapshot);
  });

  it("없는 경로는 not_found — 묶음은 그대로", () => {
    const files = filesOf("a.py");
    expectRejected((current) => deletePath(current, "missing.py"), files, "not_found");
    expectRejected((current) => deletePath(current, "a"), files, "not_found");
  });
});

describe("파일 묶음 — 까닭의 문구", () => {
  const REASONS: BundleRejection[] = [
    "invalid_path", "path_taken", "file_folder_conflict", "test_path", "too_many_files", "file_too_large", "bundle_too_large", "not_found",
  ];

  it("까닭마다 다른 문구이고 비어 있지 않으며 까닭의 이름(코드명)이 들어 있지 않다", () => {
    const texts = REASONS.map(bundleRejectionText);
    expect(new Set(texts).size).toBe(REASONS.length);
    for (const [index, text] of texts.entries()) {
      expect(text.trim(), REASONS[index]).not.toBe("");
      expect(text, REASONS[index]).not.toContain(REASONS[index]);
    }
  });

  it("상한의 문구는 그 값을 말한다(200개 · 256KB · 2MB)", () => {
    expect(bundleRejectionText("too_many_files")).toContain("200");
    expect(bundleRejectionText("file_too_large")).toContain("256KB");
    expect(bundleRejectionText("bundle_too_large")).toContain("2MB");
  });
});

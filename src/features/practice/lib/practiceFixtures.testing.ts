/** 테스트 전용 — 실습의 가짜 값(backend `PracticeController` 의 칸 그대로)과 가짜 front 경로. */
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type {
  PracticeFile, ProblemData, ProblemSummary, SubmissionDetailData, SubmissionResultData, SubmissionSummary, Verdict,
} from "./practiceContract";

export const TOPIC = "cs/os/process";
export const PROBLEM_PATH = "cs/os/process/practice/01-fork";
export const SECOND_PROBLEM_PATH = "cs/os/process/practice/02-pipe";
export const CONTENT_SHA = "a".repeat(40);
export const CHANGED_SHA = "b".repeat(40);

export const STARTER_CONTENT = "def fork_count(n):\n    return 0  # 시작 코드\n";
export const STARTER: PracticeFile[] = [
  { path: "solution.py", content: STARTER_CONTENT },
  { path: "pkg/util.py", content: "HELPER = 1  # 도우미\n" },
];
export const TEST_CONTENT = "from solution import fork_count\n\ndef test_zero():\n    assert fork_count(0) == 1  # 테스트 표지\n";
export const TESTS: PracticeFile[] = [
  { path: "test_solution.py", content: TEST_CONTENT },
  { path: "conftest.py", content: "import sys  # 설정 표지\n" },
];

export const ok = (data: unknown) => backendResponse(200, { success: true, data });
export const fail = (status: number, code: string, detail?: string) =>
  backendResponse(status, { success: false, error: detail === undefined ? { code } : { code, detail } });

export function problemData(overrides: Partial<ProblemData> = {}, owner = true): ProblemData {
  const base: ProblemData = {
    path: PROBLEM_PATH, content_sha: CONTENT_SHA, title: "fork 의 수 세기", language: "python", kind: "implementation",
    time_limit_seconds: 10, problem_md: "## 설명\n\n**n 번** fork 하면 프로세스는 몇 개인가.\n", starter: STARTER,
  };
  return { ...base, ...(owner ? { tests: TESTS } : {}), ...overrides };
}

/** 언어마다의 시작 코드와 테스트(P7) — JS · TS 는 러너의 Node 규칙에 맞는 이름: 테스트는 `*.test.mjs` · `*.test.ts`, 풀이는 테스트 무늬가 아닌 이름 */
export const LANGUAGE_FILES = {
  javascript: {
    starter: [{ path: "solution.mjs", content: "export function add(left, right) {\n  return 0;  // 시작 코드\n}\n" }],
    tests: [{ path: "solution.test.mjs", content: "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { add } from \"./solution.mjs\";\n\ntest(\"adds\", () => assert.equal(add(1, 2), 3));  // 테스트 표지\n" }],
  },
  typescript: {
    starter: [{ path: "solution.ts", content: "export function add(left: number, right: number): number {\n  return 0;  // 시작 코드\n}\n" }],
    tests: [{ path: "solution.test.ts", content: "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { add } from \"./solution.ts\";\n\ntest(\"adds\", () => assert.equal(add(1, 2), 3));  // 테스트 표지\n" }],
  },
  /** P7-2b — 러너의 JVM 규칙에 맞는 이름: 테스트 클래스는 `*Test`, 풀이는 무늬(`Test*` · `*Test` · `*Tests`)가 아닌 이름 */
  java: {
    starter: [{ path: "lru/LruCache.java", content: "package lru;\n\npublic class LruCache {\n    public int capacity() {\n        return 0;  // 시작 코드\n    }\n}\n" }],
    tests: [{ path: "lru/LruCacheTest.java", content: "package lru;\n\nimport org.junit.jupiter.api.Test;\nimport static org.junit.jupiter.api.Assertions.assertEquals;\n\nclass LruCacheTest {\n    @Test\n    void capacityIsThree() {\n        assertEquals(3, new LruCache().capacity());  // 테스트 표지\n    }\n}\n" }],
  },
  kotlin: {
    starter: [{ path: "lru/LruCache.kt", content: "package lru\n\nclass LruCache {\n    fun capacity(): Int {\n        return 0  // 시작 코드\n    }\n}\n" }],
    tests: [{ path: "lru/LruCacheTest.kt", content: "package lru\n\nimport kotlin.test.Test\nimport kotlin.test.assertEquals\n\nclass LruCacheTest {\n    @Test\n    fun `capacity is three`() {\n        assertEquals(3, LruCache().capacity())  // 테스트 표지\n    }\n}\n" }],
  },
  /** 러너의 Go 규칙에 맞는 이름: 테스트는 `*_test.go`(바깥 테스트 패키지), `go.mod` 는 테스트 쪽에, 풀이는 `_test.go` 로 끝나지 않는 이름 */
  go: {
    starter: [{ path: "cache.go", content: "package lru\n\nfunc Capacity() int {\n\treturn 0 // 시작 코드\n}\n" }],
    tests: [
      { path: "cache_test.go", content: "package lru_test\n\nimport (\n\t\"testing\"\n\n\t\"lru\"\n)\n\nfunc TestCapacityIsThree(t *testing.T) {\n\tif got := lru.Capacity(); got != 3 {\n\t\tt.Fatalf(\"Capacity() = %d\", got) // 테스트 표지\n\t}\n}\n" },
      { path: "go.mod", content: "module lru\n\ngo 1.27\n" },
    ],
  },
  /** 러너의 Rust 규칙에 맞는 이름: 통합 테스트는 `tests/<이름>.rs`, `Cargo.toml` · `Cargo.lock` 은 테스트 쪽에, 풀이는 `src/` 아래 */
  rust: {
    starter: [
      { path: "src/cache.rs", content: "pub fn capacity() -> usize {\n    todo!() // 시작 코드\n}\n" },
      { path: "src/lib.rs", content: "mod cache;\npub use cache::capacity;\n" },
    ],
    tests: [
      { path: "Cargo.lock", content: "version = 4\n\n[[package]]\nname = \"lru\"\nversion = \"0.0.0\"\n" },
      { path: "Cargo.toml", content: "[package]\nname = \"lru\"\nversion = \"0.0.0\"\nedition = \"2024\"\nbuild = false\n" },
      { path: "tests/cache.rs", content: "use lru::capacity;\n\n#[test]\nfn capacity_is_three() {\n    assert_eq!(capacity(), 3); // 테스트 표지\n}\n" },
    ],
  },
} satisfies Record<string, { starter: PracticeFile[]; tests: PracticeFile[] }>;

/** 그 언어의 문제 — 시작 코드 · 테스트도 그 언어의 것(`owner` 가 거짓이면 tests 칸이 없다) */
export function problemInLanguage(language: keyof typeof LANGUAGE_FILES, overrides: Partial<ProblemData> = {}, owner = true): ProblemData {
  const { starter, tests } = LANGUAGE_FILES[language];
  const problem = problemData({ language, starter, ...overrides }, owner);
  return owner ? { ...problem, tests: overrides.tests ?? tests } : problem;
}

export function problemSummary(path: string, title: string): ProblemSummary {
  return { path, title, language: "python", kind: "implementation", time_limit_seconds: 10 };
}

export function verdictResult(status: Verdict, overrides: Partial<SubmissionResultData> = {}): SubmissionResultData {
  return {
    submission_id: "11111111-2222-4333-8444-555555555555", problem_path: PROBLEM_PATH, content_sha: CONTENT_SHA, status, reason: null,
    tests: [
      { name: "test_solution.py::test_zero", outcome: "passed", message: null, duration_seconds: 0.01 },
      { name: "test_solution.py::test_many", outcome: status === "passed" ? "passed" : "failed", message: status === "passed" ? null : "assert 0 == 8", duration_seconds: 0.02 },
    ],
    output: "== 2 tests ==\n", output_truncated: false, overwritten_paths: [], rejected_paths: [],
    duration_ms: 1234, runtime: "python3.12", submitted_at: "2026-12-02T09:40:00Z", recorded: true, ...overrides,
  };
}

export function submissionSummary(submissionId: string, status: Verdict, passedCount: number, totalCount: number, durationMs = 1500): SubmissionSummary {
  return { submission_id: submissionId, submitted_at: "2026-12-02T09:00:00Z", status, passed_count: passedCount, total_count: totalCount, duration_ms: durationMs };
}

export function submissionDetail(submissionId: string, status: Verdict, files: PracticeFile[], overrides: Partial<SubmissionDetailData> = {}): SubmissionDetailData {
  return { ...verdictResult(status), submission_id: submissionId, files, ...overrides };
}

// ---- 가짜 front 경로: 길마다 차례대로 답한다. 준비하지 않은 호출은 적어 두고(unexpectedCalls) 500 으로 답한다 ----
export type Reply = Response | Error | ((call: BackendCall) => Response | Promise<Response>);
export type PracticeRoute = "owner" | "problems" | "problem" | "solution" | "submit" | "submissions" | "submission" | "review" | "requestReview";
export type PracticeRouteScript = Partial<Record<PracticeRoute, Reply[]>>;

export function practiceRouteOf(call: BackendCall): PracticeRoute | null {
  const { pathname } = call.url;
  if (call.method === "GET" && pathname === "/api/owner") return "owner";
  if (call.method === "GET" && pathname === "/api/practice/problems") return "problems";
  if (call.method === "GET" && pathname === "/api/practice/problem") return "problem";
  if (call.method === "GET" && pathname === "/api/practice/solution") return "solution";
  if (call.method === "POST" && pathname === "/api/practice/submissions") return "submit";
  if (call.method === "GET" && pathname === "/api/practice/submissions") return "submissions";
  if (/^\/api\/practice\/submissions\/[^/]+\/review$/.test(pathname)) return call.method === "GET" ? "review" : call.method === "POST" ? "requestReview" : null;
  if (call.method === "GET" && pathname.startsWith("/api/practice/submissions/")) return "submission";
  return null;
}

/** 채팅 · 퀴즈처럼 이 테스트가 보지 않는 길(같은 화면에 함께 그려지는 것) */
export type OtherRoute = (call: BackendCall) => Response | null;

export function practiceRoutes(script: PracticeRouteScript, unexpectedCalls: string[], otherRoute?: OtherRoute) {
  const { calls } = fakeFrontRoutes(async (call) => {
    const route = practiceRouteOf(call);
    const reply = route === null ? undefined : script[route]?.shift();
    if (reply === undefined) {
      // 의견의 조회를 준비하지 않은 테스트 = 그 길이 없는 옛 backend — 화면은 의견이 없던 때와 같아야 한다
      if (route === "review") return fail(500, "internal");
      const other = otherRoute?.(call);
      if (other) return other;
      unexpectedCalls.push(`${call.method} ${call.url.pathname}${call.url.search}`);
      return fail(500, "unexpected_call_in_test");
    }
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(call) : reply;
  });
  const callsOf = (route: PracticeRoute) => calls.filter((call) => practiceRouteOf(call) === route);
  return { calls, callsOf };
}

export const ownerYes = () => ok({ owner: true });
export const ownerNo = () => ok({ owner: false });

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

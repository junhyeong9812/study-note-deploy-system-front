/** 실습(명세 ⑭ §24)의 backend 계약 — `/api/practice/…` 응답의 data 꼴(backend `PracticeController` 의 칸 이름 그대로)과
 *  화면이 front 의 중계를 부르는 문(`PracticeApi`). 값의 꼴만 있고 동작은 없다. 정한 것의 정본: 저장소 루트 `TESTING-practice.md`. */

/** 파일 하나 — `starter/` · `tests/` · `solution/` 안의 상대 경로와 글자(UTF-8) */
export interface PracticeFile { path: string; content: string }

/** 러너가 낸 판정 여섯 — 이것만 "결과"다(모름과 실패와 통과를 가른다) */
export type Verdict = "passed" | "failed" | "incomplete" | "timeout" | "memory_exceeded" | "rejected";
export const VERDICTS: readonly Verdict[] = ["passed", "failed", "incomplete", "timeout", "memory_exceeded", "rejected"];

/** `GET /api/practice/problems?topic=` */
export interface ProblemSummary { path: string; title: string; language: string; kind: string; time_limit_seconds: number }
export interface ProblemListData { topic: string; content_sha: string; problems: ProblemSummary[] }

/** `GET /api/practice/problem?path=` — `tests` 는 주인에게만 있다(방문자에게는 칸이 없다) */
export interface ProblemData {
  path: string; content_sha: string; title: string; language: string; kind: string; time_limit_seconds: number;
  problem_md: string; starter: PracticeFile[]; tests?: PracticeFile[];
}

/** `GET /api/practice/solution?path=` */
export interface SolutionData { path: string; content_sha: string; files: PracticeFile[] }

/** 테스트 하나의 결과 — `outcome` 이 `passed` 면 통과, 그 밖은 통과하지 못함 */
export interface TestResult { name: string; outcome: string; message: string | null; duration_seconds: number }

/** `POST /api/practice/submissions` 의 data — `recorded: false` 면 `submission_id` 는 null */
export interface SubmissionResultData {
  submission_id: string | null; problem_path: string; content_sha: string; status: Verdict; reason: string | null;
  tests: TestResult[]; output: string; output_truncated: boolean; overwritten_paths: string[]; rejected_paths: string[];
  duration_ms: number; runtime: string | null; submitted_at: string; recorded: boolean;
}

/** `GET /api/practice/submissions?path=` — 최근 것부터 */
export interface SubmissionSummary {
  submission_id: string; submitted_at: string; status: Verdict; passed_count: number; total_count: number; duration_ms: number;
}
export interface SubmissionListData { problem_path: string; submissions: SubmissionSummary[] }

/** `GET /api/practice/submissions/{id}` — 제출의 응답과 같은 칸 + 낸 파일 */
export interface SubmissionDetailData extends SubmissionResultData { files: PracticeFile[] }

/** 제출의 몸 — 일하던 파일만(테스트 파일은 넣지 않는다) */
export interface SubmissionBody { path: string; files: PracticeFile[] }

/** front `/api/practice/…` 의 응답 — 상태 코드와 읽은 본문(JSON 이 아니면 null) */
export interface PracticeApiResponse { status: number; body: unknown }

/** 브라우저가 front 의 중계를 부르는 문. `checkOwner` 말고는 2xx 가 아니어도 던지지 않고, fetch 가 거절하면 던진다. */
export interface PracticeApi {
  loadProblems(topic: string): Promise<PracticeApiResponse>;
  loadProblem(problemPath: string): Promise<PracticeApiResponse>;
  loadSolution(problemPath: string): Promise<PracticeApiResponse>;
  submit(body: SubmissionBody): Promise<PracticeApiResponse>;
  loadSubmissions(problemPath: string): Promise<PracticeApiResponse>;
  loadSubmission(submissionId: string): Promise<PracticeApiResponse>;
  /** 저장된 의견과 새로 부를 수 있는지 — Claude 를 부르지 않는다 */
  loadReview(submissionId: string): Promise<PracticeApiResponse>;
  /** 의견을 받는다(길면 1분) — 저장된 것이 있으면 그것이 온다 */
  requestReview(submissionId: string): Promise<PracticeApiResponse>;
  /** `/api/owner` — 200 · 봉투 성공 · `data.owner === true` 일 때만 true. 그 밖(거절 · 오류 · 깨진 몸 · fetch 의 거절)은 모두 false(던지지 않는다) */
  checkOwner(): Promise<boolean>;
}

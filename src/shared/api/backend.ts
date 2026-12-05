/** backend BFF 헬퍼 — 봉투 해제 + requestId 발행(진입 서버 = front, 규약 v2).
 * backend는 X-Request-Id를 검증(acceptOrIssue)해 그대로 쓴다. */
import { log } from "@/shared/lib/logger";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";

export function newRequestId(): string {
  return "req-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export class BackendError extends Error {
  constructor(readonly code: string, readonly status: number, readonly detail?: string) {
    super(`${code} (${status})`);
  }
}

const DEFAULT_TIMEOUT_MS = 10_000;
/** 로그에 싣는 path 의 길이 — 질의 문자열이 길어도 한 줄이 넘치지 않게 */
const LOGGED_PATH_LIMIT = 200;

/** 고르는 것들 — 고르지 않으면 지금과 같다(쿠키 없음 · 10초 · 거절은 warning).
 *  - `cookie`: 방문자에 매인 답(학습 경로의 진행)을 서버 컴포넌트가 부를 때 실을 쿠키 그대로(예 `study_visitor=…`).
 *  - `timeoutMs`: 화면의 한 조각(홈 카드 · cs 경로 줄)처럼 없어도 되는 호출의 짧은 기한 — 넘으면 backend_unreachable 이고 로그는 warning(고른 기한이라 장애가 아니다).
 *  - `quietErrorCodes`: 예상된 거절(옛 컬렉션의 주제에 대한 경로 조회의 not_found 등) — warning 대신 info 로 남긴다. */
export interface BackendGetOptions { cookie?: string; timeoutMs?: number; quietErrorCodes?: string[] }

/** 봉투를 해제해 data를 반환. success=false·비봉투·네트워크 오류는 BackendError로 정규화 */
export async function backendGet<T>(path: string, requestId: string, options: BackendGetOptions = {}): Promise<T> {
  const startedAt = Date.now();
  const loggedPath = path.slice(0, LOGGED_PATH_LIMIT);
  const headers: Record<string, string> = { "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE };
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  const deadline = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const unreachable = async (error: unknown): Promise<never> => {
    // 부르는 쪽이 고른 짧은 기한을 넘긴 것은 warning — 그 밖(거절 · 기본 기한 초과)은 지금처럼 error
    const level = options.timeoutMs !== undefined && deadline.aborted ? "warning" : "error";
    await log(requestId, `backend unreachable ${loggedPath}: ${String(error).slice(0, 120)}`, level);
    throw new BackendError("backend_unreachable", 503);
  };
  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}${path}`, {
      headers,
      cache: "no-store",                       // 콘텐츠 최신성은 backend 캐시(트리)가 담당
      signal: deadline,
    });
  } catch (error) {
    return unreachable(error);
  }
  const body = await response.json().catch(() => null);
  if (!body && deadline.aborted) return unreachable(deadline.reason);   // 본문을 받다 기한이 끝남
  if (!body || typeof body.success !== "boolean") {
    await log(requestId, `backend non-envelope ${loggedPath} status=${response.status}`, "error");
    throw new BackendError("invalid_envelope", response.status);
  }
  if (!body.success) {
    const code = body.error?.code ?? "unknown";
    await log(requestId, `backend error ${loggedPath}: ${body.error?.code}`, options.quietErrorCodes?.includes(code) ? "info" : "warning");
    throw new BackendError(code, response.status, body.error?.detail);
  }
  await log(requestId, `${loggedPath.split("?")[0]} ok ${Date.now() - startedAt}ms`);
  return body.data as T;
}

// ---- backend 계약 타입 (README의 API 계약) ----
export interface TreeDocRef { path: string; doc_kind: string; form: string }
export interface TreeNode {
  name: string; path: string; prev: string | null;   // 상위 폴더 경로 — 루트는 null (backend #21)
  docs: TreeDocRef[]; children: TreeNode[]; is_subject: boolean;
}
export interface TreeData { commit_sha: string; tree: TreeNode }
export interface DocData {
  path: string; topic: string; subject: string; doc_kind: string; form: string; markdown: string;
}
export interface SearchResult {
  path: string; chunk_no: number; heading: string; snippet: string; doc_kind: string; score: number;
}
export interface SearchData {
  rewrite_used: boolean; dense_used: boolean; results: SearchResult[]; request_id: string;
}

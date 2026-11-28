import { newRequestId } from "@/shared/api/backend";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { jobIdOf } from "@/shared/api/requestId";
import { log } from "@/shared/lib/logger";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
const MAX_BODY_BYTES = 4096;   // sync 본문은 {commit_sha, request_id, full} 뿐

export interface RelayResult { status: number; body: unknown }

/** Actions → backend sync 중계. front는 비밀을 저장·검증하지 않는다 — 판정은 소유자(backend).
 *  머리글의 `X-Request-Id` 는 추적의 ID(`traceId` — 없으면 새 값), 본문의 `request_id`(일의 ID)는 본문 그대로(머리글로 올리지 않는다). */
export async function relaySync(secret: string, declaredLength: number,
                                readBody: () => Promise<string>, traceId: string = newRequestId()): Promise<RelayResult> {
  const requestId = traceId;
  let jobId = "invalid";
  if (declaredLength > MAX_BODY_BYTES) {
    return { status: 413, body: { success: false, error: { code: "invalid_request", detail: "body too large" } } };
  }
  try {
    const body = await readBody();
    if (body.length > MAX_BODY_BYTES) {
      return { status: 413, body: { success: false, error: { code: "invalid_request", detail: "body too large" } } };
    }
    jobId = jobIdOf(body);
    const response = await fetch(`${BACKEND_URL}/internal/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sync-Secret": secret,
                 "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE },
      body: body || "{}",
      signal: AbortSignal.timeout(10_000),
    });
    const responseBody = await response.json();
    await log(requestId, `sync relay job=${jobId} -> ${response.status}`);   // 추적의 ID 와 일의 ID 를 잇는 줄
    return { status: response.status, body: responseBody };
  } catch (error) {
    await log(requestId, `sync relay job=${jobId} failed: ${String(error).slice(0, 120)}`, "error");
    return { status: 503, body: { success: false, error: { code: "backend_unreachable" } } };
  }
}

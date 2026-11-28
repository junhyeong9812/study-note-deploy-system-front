import { newRequestId } from "@/shared/api/backend";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { REQUEST_ID_PATTERN, jobIdOf } from "@/shared/api/requestId";
import { log } from "@/shared/lib/logger";

const MASTER_URL = process.env.DEPLOY_MASTER_URL ?? "http://localhost:15000";
const MAX_BODY_BYTES = 4096;

export interface RelayResult { status: number; body: unknown }

/** Actions → ci-cd master 배포 중계. sync와 동형 — front는 비밀을 저장·검증하지 않는다.
 *  머리글의 `X-Request-Id` 는 추적의 ID(`traceId` — 없으면 새 값)이고, 본문의 `request_id`(일의 ID)는 본문 그대로 넘기기만 한다(머리글로 올리지 않는다). */
export async function relayDeploy(secret: string, declaredLength: number,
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
    const response = await fetch(`${MASTER_URL}/deploy`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Deploy-Secret": secret,
                 "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE },
      body: body || "{}",
      signal: AbortSignal.timeout(10_000),
    });
    const responseBody = await response.json();
    await log(requestId, `deploy relay job=${jobId} -> ${response.status}`);   // 추적의 ID 와 일의 ID 를 잇는 줄
    return { status: response.status, body: responseBody };
  } catch (error) {
    await log(requestId, `deploy relay job=${jobId} failed: ${String(error).slice(0, 120)}`, "error");
    return { status: 503, body: { success: false, error: { code: "master_unreachable" } } };
  }
}

/** Actions → ci-cd master 배포 상태 조회 중계. 접수 중계와 같은 방식 — 비밀은 그대로 넘기기만 한다. */
export async function relayDeploymentStatus(secret: string, deployRequestId: string, traceId: string = newRequestId()): Promise<RelayResult> {
  if (!REQUEST_ID_PATTERN.test(deployRequestId)) {
    return { status: 422, body: { success: false, error: { code: "invalid_request", detail: "request id" } } };
  }
  try {
    const response = await fetch(`${MASTER_URL}/deploys/${deployRequestId}`, {
      headers: { "X-Deploy-Secret": secret, "X-Request-Id": traceId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() };
  } catch (error) {
    // 10초 간격으로 조회되므로 성공은 기록하지 않는다 — 실패만 남긴다
    await log(traceId, `deploy status relay job=${deployRequestId} failed: ${String(error).slice(0, 120)}`, "error");
    return { status: 503, body: { success: false, error: { code: "master_unreachable" } } };
  }
}

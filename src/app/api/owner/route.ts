import type { NextRequest } from "next/server";
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { log } from "@/shared/lib/logger";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
const OWNER_CHECK_TIMEOUT_MS = 2000;

/** backend 에 이 브라우저가 주인인지 묻는다 — 브라우저의 Cookie 와 추적의 ID 만 옮긴다. backend 가 200 으로 불리언 true 를 줄 때만 주인(그 밖은 모두 주인이 아님) */
async function backendSaysOwner(request: NextRequest): Promise<boolean> {
  const requestId = incomingRequestId(request.headers);
  const headers = new Headers({ "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE });
  const cookie = request.headers.get("cookie");
  if (cookie !== null) headers.set("cookie", cookie);
  try {
    const upstream = await fetch(`${BACKEND_URL}/api/owner`, {
      headers, cache: "no-store", signal: AbortSignal.timeout(OWNER_CHECK_TIMEOUT_MS),
    });
    const body = await upstream.json() as { success?: unknown; data?: { owner?: unknown } } | null;
    if (upstream.status !== 200 || body?.success !== true) {
      await log(requestId, `owner check rejected status=${upstream.status}`, "warning");
      return false;
    }
    return body.data?.owner === true;
  } catch (error) {
    await log(requestId, `owner check failed: ${error instanceof Error ? error.name : "unknown"}`, "warning");
    return false;
  }
}

/** app = 라우팅만 — 이 브라우저가 사이트의 주인인가(채팅 패널이 Claude 단추 · 안내를 보일지 정한다).
 *  판정은 backend 가 한다. 응답은 언제나 200 · no-store 이고 backend 의 Set-Cookie 는 옮기지 않는다. */
export async function GET(request: NextRequest): Promise<Response> {
  const owner = await backendSaysOwner(request);
  return Response.json({ success: true, data: { owner } }, { headers: { "cache-control": "no-store" } });
}

import { NextRequest, NextResponse } from "next/server";
import { incomingRequestId } from "@/shared/api/requestId";
import { relayAlertHealth } from "@/features/ops/lib/alertRelay";

export const dynamic = "force-dynamic";

/** app = 라우팅만 — 알림 서버 헬스 중계 */
export async function GET(request: NextRequest) {
  const result = await relayAlertHealth(incomingRequestId(request.headers));
  return NextResponse.json(result.body as object, { status: result.status, headers: { "Cache-Control": "no-store" } });
}

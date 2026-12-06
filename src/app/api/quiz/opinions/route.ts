import { NextRequest } from "next/server";
import { relayRejection } from "@/shared/api/backendRelay";
import { incomingRequestId } from "@/shared/api/requestId";
import { relayStreamToBackend } from "@/shared/api/streamRelay";
import { log } from "@/shared/lib/logger";

/** 채점 의견 — backend 의 같은 경로로 옮기고 스트림을 그대로 흘린다(채팅 중계와 같은 문). 스트림을 열기 전의 거절은 backend 의 봉투 그대로.
 *  backend 에 닿지 못하면 503 `backend_unreachable` — 화면은 의견 없이 조용한 한 줄로 간다 */
export async function POST(request: NextRequest): Promise<Response> {
  try {
    return await relayStreamToBackend(request, "/api/quiz/opinions");
  } catch (error) {
    await log(incomingRequestId(request.headers), `backend unreachable /api/quiz/opinions: ${String(error).slice(0, 120)}`, "error");
    return relayRejection(503, "backend_unreachable");
  }
}

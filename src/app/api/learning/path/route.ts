import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 경로 하나의 주제 차례와 상태(`?id=`) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/learning/path");
}

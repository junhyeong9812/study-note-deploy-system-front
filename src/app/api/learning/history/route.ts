import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 방문자의 공부 기록(날짜별 시도 · 끝낸 주제 · 지금 경로의 요약, `?days=`) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/learning/history");
}

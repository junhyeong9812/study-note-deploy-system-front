import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 학습 경로 전체와 방문자의 진행 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/learning/paths");
}

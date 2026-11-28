import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 오늘 복습할 것 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/review");
}

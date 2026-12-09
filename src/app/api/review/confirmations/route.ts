import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 오늘의 복습 — 요소 확정(확정이 채점)(응답 = 오늘의 복습) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/review/confirmations");
}

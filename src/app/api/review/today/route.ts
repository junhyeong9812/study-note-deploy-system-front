import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 오늘의 복습 — 오늘 복습할 문제의 목록(`?` 질의 없음 · 방문자 쿠키)(응답 = 오늘의 복습) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/review/today");
}

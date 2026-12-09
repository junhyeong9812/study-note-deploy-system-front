import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 오늘의 복습 — 포기하고 정답 보기(틀림)(응답 = 오늘의 복습) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/review/give-ups");
}

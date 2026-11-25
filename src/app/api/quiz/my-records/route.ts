import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 지워질 수 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/my-records");
}

/** 내 기록 지우기(퀴즈 기록 + 대화 이력, 쿠키 만료) — backend 의 같은 경로로 옮긴다 */
export function DELETE(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/my-records");
}

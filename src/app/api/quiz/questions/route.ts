import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 주제의 질문 목록(정답 없음) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/questions");
}

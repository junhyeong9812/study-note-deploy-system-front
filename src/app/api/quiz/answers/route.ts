import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 답을 낸 질문의 정답 · 내 답 다시 보기 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/answers");
}

/** 답을 냄(응답에 그 질문의 정답) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/answers");
}

import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 단계 학습 — 주제의 단계 학습 상태(닫힌 절은 번호 · 읽기 전 질문만) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/study/topic");
}

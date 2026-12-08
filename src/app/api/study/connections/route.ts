import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 단계 학습 — 통합의 연결 쓰기 내기(응답 = 갱신된 주제 상태) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/study/connections");
}

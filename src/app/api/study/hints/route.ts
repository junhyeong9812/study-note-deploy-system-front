import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 단계 학습 — 힌트 한 칸 열기(응답 = 갱신된 주제 상태) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/study/hints");
}

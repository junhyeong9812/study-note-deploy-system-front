import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 스스로 채점 — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/grades");
}

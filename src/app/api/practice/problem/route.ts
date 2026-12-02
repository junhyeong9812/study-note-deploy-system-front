import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 문제 하나(글 · 시작 코드 · 주인에게만 테스트) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/practice/problem");
}

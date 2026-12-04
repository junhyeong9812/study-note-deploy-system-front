import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 주제의 실습 문제 목록 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/practice/problems");
}

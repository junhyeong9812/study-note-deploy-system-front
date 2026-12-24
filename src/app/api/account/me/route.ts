import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 이 브라우저의 로그인 상태(기능의 켬 · 로그인 · GitHub login) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/account/me");
}

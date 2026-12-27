import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 깃 저장의 상태(기능의 켬 · 설치 주소 · 연결) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/account/git-record");
}

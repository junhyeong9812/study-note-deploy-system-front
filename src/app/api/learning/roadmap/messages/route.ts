import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 로드맵에게 물은 이 브라우저의 대화(기능의 켬 · 기록의 유무 포함) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/learning/roadmap/messages");
}

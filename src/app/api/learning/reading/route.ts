import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 읽을 글(history 의 편)의 "다 읽음" 표시와 취소(`{"topic", "read"}`) — backend 의 같은 경로로 옮긴다(첫 "읽음"에 방문자 쿠키가 온다) */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/learning/reading");
}

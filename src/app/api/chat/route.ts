import { NextRequest } from "next/server";
import { relayStreamToBackend } from "@/shared/api/streamRelay";

/** app = 라우팅만 — 채팅 스트림 패스스루(머리글 · 방문자 주소 · 흘리는 방식은 `relayStreamToBackend`) */
export function POST(request: NextRequest): Promise<Response> {
  return relayStreamToBackend(request, "/api/chat");
}

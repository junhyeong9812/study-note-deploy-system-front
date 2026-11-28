import { NextRequest, NextResponse } from "next/server";
import { copySetCookies } from "@/shared/api/backendRelay";
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";

export async function POST(request: NextRequest) {
  const upstream = await fetch(`${BACKEND_URL}/api/chat/escalate`, {
    method: "POST",
    headers: { "Content-Type": "application/json",
               cookie: request.headers.get("cookie") ?? "",
               "X-Request-Id": incomingRequestId(request.headers), [CALLER_SERVICE_HEADER]: CALLER_SERVICE },
    body: await request.text(),
    signal: AbortSignal.timeout(180_000),
  });
  const response = NextResponse.json(await upstream.json(), { status: upstream.status });
  copySetCookies(upstream.headers, response.headers);   // 쿠키가 둘이면 둘 — 하나로 합치지 않는다
  return response;
}

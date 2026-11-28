import { NextRequest, NextResponse } from "next/server";
import { copySetCookies } from "@/shared/api/backendRelay";
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";

export async function GET(request: NextRequest) {
  const docPath = request.nextUrl.searchParams.get("doc_path") ?? "";
  const upstream = await fetch(
    `${BACKEND_URL}/api/chat/history?doc_path=${encodeURIComponent(docPath)}`,
    { headers: { cookie: request.headers.get("cookie") ?? "", "X-Request-Id": incomingRequestId(request.headers), [CALLER_SERVICE_HEADER]: CALLER_SERVICE } },
  );
  const response = NextResponse.json(await upstream.json(), { status: upstream.status });
  copySetCookies(upstream.headers, response.headers);   // 쿠키가 둘이면 둘 — 하나로 합치지 않는다
  return response;
}

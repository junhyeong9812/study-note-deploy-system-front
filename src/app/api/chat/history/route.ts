import { NextRequest, NextResponse } from "next/server";
import { copySetCookies } from "@/shared/api/backendRelay";
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";

/** 대화 기록 — 글의 기록(`doc_path`) 또는 단계 학습의 기록(`study_topic` — 있으면 그것만 옮긴다. 위키 채팅의 기록과 다른 키) */
export async function GET(request: NextRequest) {
  const studyTopic = request.nextUrl.searchParams.get("study_topic");
  const query = studyTopic !== null
    ? `study_topic=${encodeURIComponent(studyTopic)}`
    : `doc_path=${encodeURIComponent(request.nextUrl.searchParams.get("doc_path") ?? "")}`;
  const upstream = await fetch(
    `${BACKEND_URL}/api/chat/history?${query}`,
    { headers: { cookie: request.headers.get("cookie") ?? "", "X-Request-Id": incomingRequestId(request.headers), [CALLER_SERVICE_HEADER]: CALLER_SERVICE } },
  );
  const response = NextResponse.json(await upstream.json(), { status: upstream.status });
  copySetCookies(upstream.headers, response.headers);   // 쿠키가 둘이면 둘 — 하나로 합치지 않는다
  return response;
}

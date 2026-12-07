import { NextRequest, NextResponse } from "next/server";
import { incomingRequestId } from "@/shared/api/requestId";
import { fetchAnswerByPath } from "@/shared/api/backendRelay";

/** app = 라우팅만 — 정리 글의 절(`{path, at, sections}`) 중계(봉투 그대로). `GET /api/doc` 중계의 관례 그대로 — `path` 하나만 옮기고 쿠키는 넘기지 않는다.
 * 경로 검증 · 숨김은 backend 가 담당. 주제 · 폴더의 대표 글을 다시 찾지 않는다(절은 정리 글의 경로로만 묻는다). */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "";
  try {
    const answer = await fetchAnswerByPath("/api/doc/sections", path, incomingRequestId(request.headers));
    return NextResponse.json(answer.body, { status: answer.status });
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "backend_unreachable" } }, { status: 503 });
  }
}

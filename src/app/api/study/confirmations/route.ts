import { NextRequest } from "next/server";

/** 단계 학습 3b 의 `POST /api/study/confirmations` 중계 — 빈 껍데기(테스트 워커가 둠). 구현 워커가 `relayToBackend(request, "/api/study/confirmations")` 로 채운다(TESTING-study-retrieve.md) */
export async function POST(_request: NextRequest): Promise<Response> {
  return new Response(null, { status: 501 });
}

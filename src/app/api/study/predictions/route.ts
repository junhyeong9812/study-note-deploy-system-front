import { NextRequest } from "next/server";

/** 예측 내기(`/api/study/predictions`) — 빈 껍데기(테스트 워커가 둠). 구현 워커가 backend 의 같은 경로로 옮기게 채운다(TESTING-study-predict.md) */
export async function POST(_request: NextRequest): Promise<Response> {
  return new Response(null, { status: 501 });
}

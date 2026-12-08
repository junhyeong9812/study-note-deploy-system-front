import { NextRequest } from "next/server";

/** 오늘의 복습 — 껍데기(테스트 워커 — 컴파일용): 아직 backend 로 옮기지 않는다. 구현 워커가 채운다 */
export function POST(_request: NextRequest): Promise<Response> {
  throw new Error("not implemented: /api/review/confirmations");
}

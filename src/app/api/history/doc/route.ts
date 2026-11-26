import type { NextRequest } from "next/server";

/** 글 하나의 변경 이력 중계 — 뼈대(테스트 설계 단계). 계약은 `historyDocRoute.test.ts` */
export async function GET(_request: NextRequest): Promise<Response> {
  throw new Error("not implemented");
}

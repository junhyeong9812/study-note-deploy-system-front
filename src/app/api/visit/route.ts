import type { NextRequest } from "next/server";

/** 방문 한 줄 — 뼈대(테스트 설계 단계). 계약은 `visitRoute.test.ts` */
export async function POST(_request: NextRequest): Promise<Response> {
  throw new Error("not implemented");
}

import type { NextRequest } from "next/server";

/** 이 브라우저가 사이트의 주인인가 — 뼈대(테스트 설계 단계). 계약은 `ownerRoute.test.ts` */
export async function GET(_request: NextRequest): Promise<Response> {
  throw new Error("not implemented");
}

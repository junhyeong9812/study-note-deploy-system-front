import type { NextRequest } from "next/server";

/** 뼈대(P4-1) — 공통 중계로 backend 의 같은 길에. 계약: `TESTING-practice.md` "중계 라우트" */
export function GET(request: NextRequest): Promise<Response> { void request; throw new Error("P4"); }

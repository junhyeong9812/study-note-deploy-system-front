import type { NextRequest } from "next/server";

/** 뼈대(P4-1) — GET 은 공통 중계 · POST(제출)는 따로(몸 4MiB · 기한 100초). 계약: `TESTING-practice.md` "중계 라우트" */
export function GET(request: NextRequest): Promise<Response> { void request; throw new Error("P4"); }
export function POST(request: NextRequest): Promise<Response> { void request; throw new Error("P4"); }

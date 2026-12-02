import type { NextRequest } from "next/server";

/** 뼈대(P4-1) — 공통 중계로 backend `/api/practice/submissions/<id>`. 계약: `TESTING-practice.md` "중계 라우트" */
export function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  void request; void context; throw new Error("P4");
}

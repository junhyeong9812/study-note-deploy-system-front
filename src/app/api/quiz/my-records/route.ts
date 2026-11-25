import { NextRequest } from "next/server";

// 04a 뼈대 — 몸통은 구현 조각이 채운다(backend 의 같은 경로로 옮긴다)
export async function GET(request: NextRequest): Promise<Response> {
  void request;
  throw new Error("구현 전: GET app/api/quiz/my-records/route.ts");
}
export async function DELETE(request: NextRequest): Promise<Response> {
  void request;
  throw new Error("구현 전: DELETE app/api/quiz/my-records/route.ts");
}

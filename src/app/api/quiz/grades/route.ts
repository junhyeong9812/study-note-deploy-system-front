import { NextRequest } from "next/server";

// 04a 뼈대 — 몸통은 구현 조각이 채운다(backend 의 같은 경로로 옮긴다)
export async function POST(request: NextRequest): Promise<Response> {
  void request;
  throw new Error("구현 전: POST app/api/quiz/grades/route.ts");
}

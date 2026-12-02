import type { NextRequest } from "next/server";
import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";

/** 제출 번호는 경로 조각 하나 — `..` · `/` 가 backend 의 다른 길로 새지 않게 꼴이 틀리면 부르지 않는다 */
const SUBMISSION_ID = /^[0-9A-Za-z-]{1,64}$/;

/** 제출 한 건(주인 — 결과 + 낸 파일) — backend `/api/practice/submissions/<번호>` 로 옮긴다 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!SUBMISSION_ID.test(id)) return relayRejection(422, "invalid_submission_id");
  return relayToBackend(request, `/api/practice/submissions/${id}`);
}

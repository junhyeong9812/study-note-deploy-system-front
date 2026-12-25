import type { NextRequest } from "next/server";
import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";
import { SUBMISSION_ID } from "../submissionId";

/** 제출 한 건(주인 — 결과 + 낸 파일) — backend `/api/practice/submissions/<번호>` 로 옮긴다 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!SUBMISSION_ID.test(id)) return relayRejection(422, "invalid_submission_id");
  return relayToBackend(request, `/api/practice/submissions/${id}`);
}

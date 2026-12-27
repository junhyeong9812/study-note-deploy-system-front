import type { NextRequest } from "next/server";
import { GITHUB_CHECK_RELAY_LIMITS, relayGitRecordPost } from "../relayGitRecordPost";

/** 연결할 저장소의 확인 — 아직 아무것도 연결하지 않는다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayGitRecordPost(request, "/api/account/git-record/check", GITHUB_CHECK_RELAY_LIMITS);
}

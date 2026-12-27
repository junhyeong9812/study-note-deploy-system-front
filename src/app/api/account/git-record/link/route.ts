import type { NextRequest } from "next/server";
import { GITHUB_CHECK_RELAY_LIMITS, relayGitRecordPost } from "../relayGitRecordPost";

/** 저장소의 연결 — backend 가 확인을 모두 다시 한 뒤 연결하고 첫 저장을 시작한다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayGitRecordPost(request, "/api/account/git-record/link", GITHUB_CHECK_RELAY_LIMITS);
}

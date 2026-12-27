import type { NextRequest } from "next/server";
import { relayGitRecordPost } from "../relayGitRecordPost";

/** 지금 저장 — backend 는 저장을 시작만 하고 곧 답한다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayGitRecordPost(request, "/api/account/git-record/save");
}

import type { NextRequest } from "next/server";
import { relayGitRecordPost } from "../relayGitRecordPost";

/** 연결 끊기 — 저장소의 파일과 GitHub 의 App 설치는 그대로다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayGitRecordPost(request, "/api/account/git-record/unlink");
}

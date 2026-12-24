import type { NextRequest } from "next/server";
import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";

/** 다른 사이트(같은 상위 도메인의 다른 이름 포함)의 화면이 보낸 요청 — "내 기록 지우기"(`/api/quiz/my-records`)와 같은 방어 */
const OTHER_SITE_FETCH = ["cross-site", "same-site"];

/** 로그아웃 — backend 의 같은 경로로 옮긴다(쿠키의 만료도 backend 가 정한다). 다른 사이트의 화면이 보낸 것은 옮기지 않고 403 */
export async function POST(request: NextRequest): Promise<Response> {
  if (OTHER_SITE_FETCH.includes(request.headers.get("sec-fetch-site") ?? "")) {
    return relayRejection(403, "cross_site_request");
  }
  return relayToBackend(request, "/api/account/logout");
}

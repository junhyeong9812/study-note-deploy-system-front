import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 지워질 수 — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/quiz/my-records");
}

/** 다른 사이트(같은 상위 도메인의 다른 이름 포함)의 화면이 보낸 요청 — 브라우저가 붙인 Sec-Fetch-Site 로 가린다 */
const OTHER_SITE_FETCH = ["cross-site", "same-site"];

/** 내 기록 지우기(퀴즈 기록 + 대화 이력, 쿠키 만료) — backend 의 같은 경로로 옮긴다.
 *  다른 사이트의 화면이 보낸 것은 backend 에 보내지 않고 403 으로 거절한다. 머리글이 없으면(브라우저가 아닌 도구) 옮긴다. */
export async function DELETE(request: NextRequest): Promise<Response> {
  if (OTHER_SITE_FETCH.includes(request.headers.get("sec-fetch-site") ?? "")) {
    return Response.json({ success: false, error: { code: "cross_site_request" } }, { status: 403 });
  }
  return relayToBackend(request, "/api/quiz/my-records");
}

import type { NextRequest } from "next/server";
import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";

/** backend 가 Claude 를 기다리는 기한이 60초다 — 중계의 기한은 그보다 길게(채점 제안과 같다). 본문 상한은 공통 중계와 같다 */
const QUESTION_RELAY_LIMITS = { requestBodyLimitBytes: 64 * 1024, timeoutMs: 70_000 };
/** 다른 사이트(같은 상위 도메인의 다른 이름 포함)의 화면이 보낸 요청 — 로그아웃과 같은 방어(질문 하나가 하루 횟수를 쓴다) */
const OTHER_SITE_FETCH = ["cross-site", "same-site"];

/** 로드맵에게 묻기 — backend 의 같은 경로로 옮긴다. 다른 사이트의 화면이 보낸 것은 옮기지 않고 403 */
export async function POST(request: NextRequest): Promise<Response> {
  if (OTHER_SITE_FETCH.includes(request.headers.get("sec-fetch-site") ?? "")) {
    return relayRejection(403, "cross_site_request");
  }
  return relayToBackend(request, "/api/learning/roadmap/questions", QUESTION_RELAY_LIMITS);
}

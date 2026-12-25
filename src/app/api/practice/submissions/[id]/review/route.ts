import type { NextRequest } from "next/server";
import { relayRejection, relayToBackend } from "@/shared/api/backendRelay";
import { SUBMISSION_ID } from "../../submissionId";

/** backend 가 Claude 를 기다리는 기한이 55초다 — 중계의 기한은 그보다 길게(로드맵의 질문과 같다). 본문 상한은 공통 중계와 같다(보내는 몸은 없다) */
const REVIEW_RELAY_LIMITS = { requestBodyLimitBytes: 64 * 1024, timeoutMs: 70_000 };
/** 다른 사이트(같은 상위 도메인의 다른 이름 포함)의 화면이 보낸 요청 — 로드맵의 질문과 같은 방어(의견 하나가 Claude 의 횟수를 쓴다) */
const OTHER_SITE_FETCH = ["cross-site", "same-site"];

type RouteContext = { params: Promise<{ id: string }> };

/** 저장된 의견과 새로 받을 수 있는지(주인) — backend 의 같은 경로로 옮긴다. Claude 를 부르지 않는다 */
export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  if (!SUBMISSION_ID.test(id)) return relayRejection(422, "invalid_submission_id");
  return relayToBackend(request, `/api/practice/submissions/${id}/review`);
}

/** 의견 받기(주인) — backend 의 같은 경로로 옮긴다. 다른 사이트의 화면이 보낸 것은 옮기지 않고 403 */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  if (OTHER_SITE_FETCH.includes(request.headers.get("sec-fetch-site") ?? "")) return relayRejection(403, "cross_site_request");
  const { id } = await context.params;
  if (!SUBMISSION_ID.test(id)) return relayRejection(422, "invalid_submission_id");
  return relayToBackend(request, `/api/practice/submissions/${id}/review`, REVIEW_RELAY_LIMITS);
}

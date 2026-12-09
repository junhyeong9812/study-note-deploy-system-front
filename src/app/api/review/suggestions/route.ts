import { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 채점 제안은 backend 가 Claude 를 부른다(마감 60초) — 중계의 기한은 그보다 길게(단계 학습의 제안 중계와 같다). 본문 상한은 공통 중계와 같다 */
const SUGGESTION_RELAY_LIMITS = { requestBodyLimitBytes: 64 * 1024, timeoutMs: 70_000 };

/** 오늘의 복습 — 채점 제안 청하기(응답 = 오늘의 복습 · 실패는 429 · 503 과 `error.manual`) — backend 의 같은 경로로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/review/suggestions", SUGGESTION_RELAY_LIMITS);
}

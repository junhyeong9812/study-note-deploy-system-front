import type { NextRequest } from "next/server";
import { relayToBackend } from "@/shared/api/backendRelay";

/** 제출의 상한 · 기한 — 몸은 파일 묶음의 상한(합 2MB)이 JSON 으로 불어나도 받게 4MiB(nginx 의 이 길과 같은 값),
 *  기한은 러너의 가장 긴 채점(90초)을 기다리게 100초. 공통 중계의 64KB · 10초로는 채점이 끝나기 전에 끊긴다 */
const SUBMISSION_LIMITS = { requestBodyLimitBytes: 4 * 1024 * 1024, timeoutMs: 100_000 };

/** 그 문제의 제출 목록(주인) — backend 의 같은 경로로 옮긴다 */
export function GET(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/practice/submissions");
}

/** 제출(주인 — 채점을 기다려 판정을 돌려준다) — backend 의 같은 경로로, 제출의 상한 · 기한으로 옮긴다 */
export function POST(request: NextRequest): Promise<Response> {
  return relayToBackend(request, "/api/practice/submissions", SUBMISSION_LIMITS);
}

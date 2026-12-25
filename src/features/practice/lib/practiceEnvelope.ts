/** `/api/practice/…` 응답의 봉투를 읽는다 — 화면과 의견 칸이 함께 쓴다 */
import type { PracticeApiResponse } from "./practiceContract";

/** 성공 봉투의 data — 2xx · `success: true` · 객체일 때만. 그 밖은 null(모름) */
export function successDataOf(response: PracticeApiResponse): Record<string, unknown> | null {
  const body = response.body as { success?: unknown; data?: unknown } | null;
  const isSuccessStatus = response.status >= 200 && response.status < 300;
  if (!isSuccessStatus || typeof body !== "object" || body === null || body.success !== true) return null;
  return typeof body.data === "object" && body.data !== null ? (body.data as Record<string, unknown>) : null;
}

export function errorCodeOf(response: PracticeApiResponse): string | null {
  const body = response.body as { success?: unknown; error?: { code?: unknown } | null } | null;
  if (typeof body !== "object" || body === null || body.success !== false) return null;
  return typeof body.error?.code === "string" ? body.error.code : null;
}

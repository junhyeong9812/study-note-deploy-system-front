import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * 조각 3 · T5a — 잠금: backend 가 먼저 배포되어 다시 보기 `GET /api/quiz/answers` 의 시도마다 `opinion` 칸이 더해져도
 * 지금의 front 중계가 그 답을 그대로 받아 넘긴다(칸이 없는 옛 backend 의 답도 그대로). 명세 T5a-1 6 · 배포는 backend 먼저.
 */

vi.mock("@/shared/lib/logger", () => ({ log: () => Promise.resolve() }));

/** 다시 보기의 시도 하나에 붙는 의견(backend 의 약속 — `{text, suggested_grade, source, created_at}`) */
function storedOpinion(text: string, suggestedGrade: "CORRECT" | "PARTIAL" | "WRONG" | null, source: "local" | "claude" = "local") {
  return { text, suggested_grade: suggestedGrade, source, created_at: "2026-12-06T11:00:00Z" };
}

const QUERY = "?topic=cs/network/tcp-handshake&number=3";

function revisitData(withOpinion: boolean) {
  const attempt = (attemptId: string, opinion: unknown) => ({
    attempt_id: attemptId, answer: "SYN-ACK 이 온다", submitted_at: "2026-12-06T11:00:00Z", grade: "PARTIAL", graded_at: "2026-12-06T11:01:00Z",
    ...(withOpinion ? { opinion } : {}),
  });
  return {
    topic: "cs/network/tcp-handshake", number: 3,
    correct_answer: { number: 3, title: "3. 정답", text: "정답 글" },
    attempts: [
      attempt("0b6f2a4e-1c3d-4e5f-8a9b-0c1d2e3f4a5b", storedOpinion("맞은 점: SYN-ACK.\n[권하는 채점: 부분]", "PARTIAL")),
      attempt("1c7f3b5f-2d4e-4f60-9bac-1d2e3f4a5b6c", null),
    ],
    outdated_attempts: [attempt("2d804c60-3e5f-4071-8cbd-2e3f4a5b6c7d", storedOpinion("옛 판의 의견", null, "claude"))],
  };
}

async function loadGet() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return (await import("./route")).GET;
}

beforeEach(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("잠금 — 다시 보기의 답에 opinion 칸이 더해져도 front 중계는 그대로 넘긴다", () => {
  it.each([["opinion 칸이 있는 새 backend", true], ["opinion 칸이 없는 옛 backend", false]] as const)(
    "%s 의 답을 상태 · 몸 그대로 돌려준다",
    async (_label, withOpinion) => {
      const GET = await loadGet();
      const envelope = { success: true, data: revisitData(withOpinion) };
      const { calls } = fakeBackend(() => backendResponse(200, envelope));
      const response = await GET(new NextRequest(`http://front.test/api/quiz/answers${QUERY}`, { headers: { cookie: "study_visitor=abc" } }));
      expect(calls).toHaveLength(1);
      expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/quiz/answers${QUERY}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(envelope);
    },
  );
});

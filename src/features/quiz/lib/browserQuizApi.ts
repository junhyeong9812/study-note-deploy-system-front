import { forgetAbsentLearningHistory } from "@/features/learning/lib/learningHistoryCache";
import type { QuizApi, QuizApiResponse } from "./quizFlow";

/** front 의 퀴즈 경로를 부르고 상태 코드와 읽은 본문을 돌려준다 — 2xx 가 아니어도 던지지 않는다(JSON 이 아닌 본문은 null).
 *  fetch 가 거절하면 그대로 던진다(`runQuizEffect` 가 503 사건으로 바꾼다). 같은 출처라 방문자 쿠키는 브라우저가 싣는다. */
export async function callQuizRoute(path: string, init?: RequestInit): Promise<QuizApiResponse> {
  const response = await fetch(path, init);
  const text = await response.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* JSON 이 아닌 본문(엣지의 오류 화면 · 빈 본문) — null */ }
  return { status: response.status, body };
}

function postJson(path: string, body: unknown): Promise<QuizApiResponse> {
  return callQuizRoute(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

/** 브라우저에서 front 의 `/api/quiz/…` 를 부르는 `QuizApi` */
export const browserQuizApi: QuizApi = {
  loadQuestions: (topic) => callQuizRoute(`/api/quiz/questions?topic=${encodeURIComponent(topic)}`),
  submitAnswer: async (body) => {
    const response = await postJson("/api/quiz/answers", body);
    if ((response.body as { data?: { saved?: unknown } } | null)?.data?.saved === true) forgetAbsentLearningHistory();
    return response;
  },
  submitGrade: (body) => postJson("/api/quiz/grades", body),
};

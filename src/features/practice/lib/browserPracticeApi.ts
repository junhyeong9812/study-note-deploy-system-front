/** 브라우저에서 front 의 `/api/practice/…` 와 `/api/owner` 를 부르는 `PracticeApi`. 계약: `TESTING-practice.md` "api". */
import type { PracticeApi, PracticeApiResponse } from "./practiceContract";

/** 상태 코드와 읽은 본문 — 2xx 가 아니어도 던지지 않는다(JSON 이 아니면 null). fetch 의 거절은 그대로 던진다.
 *  같은 출처라 쿠키는 브라우저가 싣는다(`credentials` 를 건드리지 않는다). 퀴즈의 `callQuizRoute` 와 같은 꼴 */
async function callPracticeRoute(path: string, init?: RequestInit): Promise<PracticeApiResponse> {
  const response = await fetch(path, init);
  const text = await response.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* JSON 이 아닌 본문(엣지의 오류 화면 · 빈 본문) — null */ }
  return { status: response.status, body };
}

/** 주인 여부 — 200 · 성공 봉투 · `owner === true` 만 참. 묻지 못하면 주인이 아니다(던지지 않는다 — 화면은 방문자의 것으로) */
async function checkOwner(): Promise<boolean> {
  try {
    const { status, body } = await callPracticeRoute("/api/owner");
    if (status !== 200 || typeof body !== "object" || body === null) return false;
    const envelope = body as { success?: unknown; data?: { owner?: unknown } | null };
    return envelope.success === true && envelope.data?.owner === true;
  } catch {
    return false;
  }
}

export const browserPracticeApi: PracticeApi = {
  loadProblems: (topic) => callPracticeRoute(`/api/practice/problems?topic=${encodeURIComponent(topic)}`),
  loadProblem: (problemPath) => callPracticeRoute(`/api/practice/problem?path=${encodeURIComponent(problemPath)}`),
  loadSolution: (problemPath) => callPracticeRoute(`/api/practice/solution?path=${encodeURIComponent(problemPath)}`),
  loadSubmissions: (problemPath) => callPracticeRoute(`/api/practice/submissions?path=${encodeURIComponent(problemPath)}`),
  loadSubmission: (submissionId) => callPracticeRoute(`/api/practice/submissions/${encodeURIComponent(submissionId)}`),
  loadReview: (submissionId) => callPracticeRoute(`/api/practice/submissions/${encodeURIComponent(submissionId)}/review`),
  requestReview: (submissionId) => callPracticeRoute(`/api/practice/submissions/${encodeURIComponent(submissionId)}/review`, { method: "POST" }),
  submit: (body) => callPracticeRoute("/api/practice/submissions", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }),
  checkOwner,
};

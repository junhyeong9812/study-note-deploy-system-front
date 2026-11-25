import type { QuizApi } from "./quizFlow";

/** 브라우저에서 front 의 `/api/quiz/…` 를 부르는 `QuizApi` — fetch 로 부르고 `{status, body}` 를 돌려준다(JSON 이 아닌 본문은 null).
 *  fetch 가 거절하면 그대로 던진다(`runQuizEffect` 가 503 사건으로 바꾼다).
 *  뼈대: 구현 전 — 테스트(browserQuizApi.test.ts)가 계약이다. */
export const browserQuizApi: QuizApi = {
  async loadQuestions() { throw new Error("browserQuizApi.loadQuestions: 구현 전"); },
  async submitAnswer() { throw new Error("browserQuizApi.submitAnswer: 구현 전"); },
  async submitGrade() { throw new Error("browserQuizApi.submitGrade: 구현 전"); },
};

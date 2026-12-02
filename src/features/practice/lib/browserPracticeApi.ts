/** 브라우저에서 front 의 `/api/practice/…` 와 `/api/owner` 를 부르는 `PracticeApi` — 뼈대(P4-1). 계약: `TESTING-practice.md` "api". */
import type { PracticeApi } from "./practiceContract";

const notYet = (): never => { throw new Error("P4"); };

export const browserPracticeApi: PracticeApi = {
  loadProblems: notYet, loadProblem: notYet, loadSolution: notYet, submit: notYet,
  loadSubmissions: notYet, loadSubmission: notYet, checkOwner: notYet,
};

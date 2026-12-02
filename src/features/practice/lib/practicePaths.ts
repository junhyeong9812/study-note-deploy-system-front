/** 실습의 주소. 계약: `TESTING-practice.md` "주소". */

const PRACTICE_FOLDER = "practice";
/** 문제 폴더의 이름 — backend `PracticePath.PROBLEM_FOLDER` 와 같은 눈(두 자리 번호 · 하이픈 · 소문자 · 숫자 · 하이픈) */
const PROBLEM_FOLDER = /^[0-9]{2}-[a-z0-9-]+$/;

/** 작업 화면의 주소 — `/practice/<문제 경로>` */
export function practiceHrefOf(problemPath: string): string {
  return `/practice/${problemPath}`;
}

/** 문제 경로의 주제(`…/practice/<NN-이름>` 앞) — 꼴이 아니면 null.
 *  backend `PracticePath.isProblemPath` 처럼 `practice` 조각은 끝에서 둘째에 정확히 하나여야 주제가 실습 폴더를 품지 않는다 */
export function topicPathOf(problemPath: string): string | null {
  const segments = problemPath.split("/");
  if (segments.length < 3 || segments.some((segment) => segment === "")) return null;
  if (segments.filter((segment) => segment === PRACTICE_FOLDER).length !== 1) return null;
  if (segments[segments.length - 2] !== PRACTICE_FOLDER || !PROBLEM_FOLDER.test(segments[segments.length - 1])) return null;
  return segments.slice(0, -2).join("/");
}

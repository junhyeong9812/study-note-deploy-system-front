/** 작업 화면의 라우트 `/practice/<문제 경로>` — 뼈대(P4-1). 계약: `TESTING-practice.md` "작업 화면의 라우트". */

export type PracticePageProps = { params: Promise<{ path: string[] }> };

export default async function PracticePage(props: PracticePageProps) { void props; return null; }

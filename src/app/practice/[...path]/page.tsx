import PracticeWorkspace from "@/features/practice/ui/PracticeWorkspace";

/** 작업 화면의 라우트 `/practice/<문제 경로>`. 계약: `TESTING-practice.md` "작업 화면의 라우트". */
export type PracticePageProps = { params: Promise<{ path: string[] }> };

/** app = 라우팅만 — 주소의 조각을 이은 문제 경로로 작업 화면에 위임(문제는 화면이 그려진 뒤 부른다 — 주인 여부와 함께) */
export default async function PracticePage({ params }: PracticePageProps) {
  const { path } = await params;
  return <PracticeWorkspace problemPath={path.map(decodeURIComponent).join("/")} />;
}

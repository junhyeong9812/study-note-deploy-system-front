import { notFound } from "next/navigation";
import LearningPathView from "@/features/learning/ui/LearningPathView";
import { loadLearningPath, type LearningPathData } from "@/features/learning/lib/learningPaths";
import { BackendError } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

// 진행은 방문자마다 다르다 — 요청마다 그리고 담아 두지 않는다
export const dynamic = "force-dynamic";

/** app = 라우팅만 — 경로 하나(id = 주소의 조각을 / 로 이은 것)의 주제 차례와 상태. 설정에 없거나 꼴이 틀린 id 는 404, 그 밖의 실패는 쪽이 서고 안내만 */
export default async function LearnPathPage({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const pathId = path.map(decodeURIComponent).join("/");
  const requestId = await serverRequestId();
  let data: LearningPathData | null = null;
  let missing = false;
  try {
    data = await loadLearningPath(pathId, requestId, { cookie: await serverVisitorCookie() });
  } catch (error) {
    missing = error instanceof BackendError && (error.status === 404 || error.status === 422);
  }
  if (missing) notFound();
  return <LearningPathView data={data} />;
}

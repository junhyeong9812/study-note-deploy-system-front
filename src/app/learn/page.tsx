import LearningPathsView from "@/features/learning/ui/LearningPathsView";
import { loadLearningPaths } from "@/features/learning/lib/learningPaths";
import { serverRequestId } from "@/shared/api/requestId";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

// 진행은 방문자마다 다르다 — 요청마다 그리고 담아 두지 않는다
export const dynamic = "force-dynamic";

/** app = 라우팅만 — 학습 경로 전체와 방문자의 진행(쿠키 study_visitor)을 받아 feature View 에 위임(실패하면 쪽은 서고 안내만) */
export default async function LearnPage() {
  const requestId = await serverRequestId();
  const data = await loadLearningPaths(requestId, { cookie: await serverVisitorCookie() });
  return <LearningPathsView data={data} />;
}

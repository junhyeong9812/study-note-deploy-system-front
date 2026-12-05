import WikiView from "@/features/wiki/ui/WikiView";
import Markdown from "@/features/wiki/ui/Markdown";
import TodayReview from "@/features/quiz/ui/TodayReview";
import ContinueLearningCard from "@/features/learning/ui/ContinueLearningCard";
import { LEARNING_GLANCE_TIMEOUT_MS, loadLearningPaths, type LearningPathsData } from "@/features/learning/lib/learningPaths";
import { backendGet, type DocData, type TreeData } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

export const dynamic = "force-dynamic";

/** 이어서 공부 카드의 경로 — 방문자 쿠키(study_visitor)가 있을 때만 부른다(쿠키가 없으면 이어 갈 기록이 없다 — 머리의 "학습 경로" 링크가 길이다).
 *  짧은 기한(1,500ms)만 기다린다. 실패 · 기한 초과 · 꼴이 틀린 답은 null(카드 없이 홈은 그대로) */
async function continueLearningData(requestId: string): Promise<LearningPathsData | null> {
  const cookie = await serverVisitorCookie();
  return cookie === undefined ? null : loadLearningPaths(requestId, { cookie, timeoutMs: LEARNING_GLANCE_TIMEOUT_MS });
}

/** app = 라우팅만 — 루트: 사이드바에 최상위 주제, 콘텐츠에 이어서 공부 카드 + 오늘 복습할 것(브라우저가 부른다) + 전체 README (이슈 #17) */
export default async function HomePage() {
  const requestId = await serverRequestId();   // 들어온 추적의 ID — 이 쪽의 모든 backend 호출에
  const treeData = await backendGet<TreeData>("/api/tree", requestId);
  let markdown = "*README 없음*";
  const learningPaths = continueLearningData(requestId);   // README 와 함께 기다린다
  try {
    const doc = await backendGet<DocData>(`/api/doc?path=${encodeURIComponent("README.md")}`, requestId);
    markdown = doc.markdown || markdown;
  } catch {}
  return (
    <WikiView treeData={treeData} folder={treeData.tree} folderPath=""
      body={<><ContinueLearningCard data={await learningPaths} /><TodayReview /><Markdown markdown={markdown} docPath="README.md" /></>} />
  );
}

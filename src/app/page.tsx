import WikiView from "@/features/wiki/ui/WikiView";
import Markdown from "@/features/wiki/ui/Markdown";
import TodayReview from "@/features/quiz/ui/TodayReview";
import { backendGet, type DocData, type TreeData } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";

export const dynamic = "force-dynamic";

/** app = 라우팅만 — 루트: 사이드바에 최상위 주제, 콘텐츠에 오늘 복습할 것(브라우저가 부른다) + 전체 README (이슈 #17) */
export default async function HomePage() {
  const requestId = await serverRequestId();   // 들어온 추적의 ID — 이 쪽의 모든 backend 호출에
  const treeData = await backendGet<TreeData>("/api/tree", requestId);
  let markdown = "*README 없음*";
  try {
    const doc = await backendGet<DocData>(`/api/doc?path=${encodeURIComponent("README.md")}`, requestId);
    markdown = doc.markdown || markdown;
  } catch {}
  return (
    <WikiView treeData={treeData} folder={treeData.tree} folderPath=""
      body={<><TodayReview /><Markdown markdown={markdown} docPath="README.md" /></>} />
  );
}

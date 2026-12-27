import WikiView from "@/features/wiki/ui/WikiView";
import Markdown from "@/features/wiki/ui/Markdown";
import HomePathMap from "@/features/home/ui/HomePathMap";
import HomeToday from "@/features/home/ui/HomeToday";
import { loadHomeLearning } from "@/features/home/lib/homeLearning";
import { backendGet, type DocData, type TreeData } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";
import styles from "./home.module.css";

export const dynamic = "force-dynamic";

/** app = 라우팅만 — 루트: 사이드바에 최상위 주제, 콘텐츠에 오늘 할 일(복습은 브라우저가 부른다) · 지금 경로의 지도 · 전체 README.
 *  학습의 답을 받지 못하면 그 구역만 빠지고 README 는 늘 보인다 */
export default async function HomePage() {
  const requestId = await serverRequestId();   // 들어온 추적의 ID — 이 쪽의 모든 backend 호출에
  const treeData = await backendGet<TreeData>("/api/tree", requestId);
  let markdown = "*README 없음*";
  const learningLoad = loadHomeLearning(requestId);   // README 와 함께 기다린다
  try {
    const doc = await backendGet<DocData>(`/api/doc?path=${encodeURIComponent("README.md")}`, requestId);
    markdown = doc.markdown || markdown;
  } catch {}
  const learning = await learningLoad;
  const today = learning && { firstVisit: learning.firstVisit, start: learning.start, unfinishedPaths: learning.unfinishedPaths, sectionTitles: learning.sectionTitles };
  return (
    <WikiView treeData={treeData} folder={treeData.tree} folderPath="" wide
      body={
        <>
          <HomeToday learning={today} />
          {learning?.start && <HomePathMap start={learning.start} topics={learning.topics} firstVisit={learning.firstVisit} />}
          <article className={styles.about}><Markdown markdown={markdown} docPath="README.md" /></article>
        </>
      } />
  );
}

import RecentChangesView, { type RecentChangesData } from "@/features/history/ui/RecentChangesView";
import { backendGet, type TreeData } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";

export const dynamic = "force-dynamic";

/** app = 라우팅만 — 최근 변경과 트리를 받아 feature View 에 위임(어느 쪽이든 실패하면 쪽은 서고 안내만) */
export default async function RecentPage() {
  const requestId = await serverRequestId();   // 들어온 추적의 ID — 최근 변경과 트리 두 호출에 같은 값
  const [recent, treeData] = await Promise.all([
    backendGet<RecentChangesData>("/api/history/recent", requestId).catch(() => null),
    backendGet<TreeData>("/api/tree", requestId).catch(() => null),
  ]);
  return <RecentChangesView data={recent} tree={treeData?.tree ?? null} />;
}

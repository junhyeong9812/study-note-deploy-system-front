import RecentChangesView, { type RecentChangesData } from "@/features/history/ui/RecentChangesView";
import { backendGet, newRequestId, type TreeData } from "@/shared/api/backend";

export const dynamic = "force-dynamic";

/** app = 라우팅만 — 최근 변경과 트리를 받아 feature View 에 위임(어느 쪽이든 실패하면 쪽은 서고 안내만) */
export default async function RecentPage() {
  const requestId = newRequestId();
  const [recent, treeData] = await Promise.all([
    backendGet<RecentChangesData>("/api/history/recent", requestId).catch(() => null),
    backendGet<TreeData>("/api/tree", requestId).catch(() => null),
  ]);
  return <RecentChangesView data={recent} tree={treeData?.tree ?? null} />;
}

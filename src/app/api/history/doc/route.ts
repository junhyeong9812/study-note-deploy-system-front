import type { NextRequest } from "next/server";
import { BackendError, backendGet, type TreeData } from "@/shared/api/backend";
import { incomingRequestId } from "@/shared/api/requestId";
import { openableDoc } from "@/features/wiki/lib/tree";
import { loadDocHistory } from "@/features/history/lib/historyCache";

const PATH_LENGTH_LIMIT = 1024;

/** 경로의 꼴 — 저장소 상대의 `.md`(빗금으로 시작하지 않음 · 빈 · `.` · `..` 마디 없음 · 제어 문자 · 역빗금 없음) · 1024자까지 */
function isWellFormedDocPath(path: string): boolean {
  if (path.length === 0 || path.length > PATH_LENGTH_LIMIT || /[\p{Cc}\\]/u.test(path) || !path.endsWith(".md")) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function rejection(status: number, code: string): Response {
  return Response.json({ success: false, error: { code } }, { status, headers: { "cache-control": "no-store" } });
}

/** app = 라우팅만 — 글 하나의 변경 이력 중계("변경 이력" 펴기). 지금 트리에 있고 정답이 아닌 글만, 받은 답은 글마다 60초 쥔다(`historyCache`) */
export async function GET(request: NextRequest): Promise<Response> {
  const paths = request.nextUrl.searchParams.getAll("path");
  if (paths.length !== 1 || !isWellFormedDocPath(paths[0])) return rejection(422, "invalid_request");
  const [docPath] = paths;
  const requestId = incomingRequestId(request.headers);   // 들어온 추적의 ID — 트리와 이력 두 호출에 같은 값
  try {
    const treeData = await backendGet<TreeData>("/api/tree", requestId);
    if (openableDoc(treeData.tree, docPath) === null) return rejection(404, "not_found");
    const data = await loadDocHistory(docPath, requestId);
    // 브라우저 · 공유 캐시에는 맡기지 않는다 — 글이 지워지거나 정답이 되면 트리 판정을 건너뛴 옛 답이 남는다(backend 는 서버의 쥠이 지킨다)
    return Response.json({ success: true, data }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof BackendError && error.status === 404) return rejection(404, "not_found");
    if (error instanceof BackendError && error.status === 422) return rejection(422, "invalid_request");
    return rejection(503, "content_unavailable");
  }
}

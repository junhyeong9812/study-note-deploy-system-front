import { NextRequest, NextResponse } from "next/server";
import { incomingRequestId } from "@/shared/api/requestId";
import { fetchAnswerByPath } from "@/shared/api/backendRelay";
import { backendGet, type TreeData } from "@/shared/api/backend";
import { findNode } from "@/features/wiki/lib/tree";
import { isHistoryStudyDocPath, representativeDocument } from "@/features/wiki/lib/subjectDocuments";

const NOT_FOUND_BODY = { success: false, error: { code: "not_found" } };

/** backend `/api/doc` 의 답을 상태 · 본문 그대로 */
const fetchDocAnswer = (path: string, requestId: string) => fetchAnswerByPath("/api/doc", path, requestId);

/** `<노드 경로>` 의 대표 글 경로 — 트리를 받지 못하거나 고를 글이 없으면 null(처음의 not_found 로 답한다) */
async function representativeDocPath(nodePath: string, requestId: string): Promise<string | null> {
  try {
    const treeData = await backendGet<TreeData>("/api/tree", requestId);
    const node = findNode(treeData.tree, nodePath);
    return node ? representativeDocument(node)?.path ?? null : null;
  } catch {
    return null;
  }
}

/** app = 라우팅만 — 분할 리더용 문서 원문 프록시 (봉투 그대로).
 * 경로 검증(트래버설·denylist)은 backend PathGuard가 담당 — front는 통과만.
 * 없는 `<경로>.md` 이고 `<경로>` 가 주제 · 폴더면 그 대표 글을 답한다(답의 `data.path` 가 요청과 다를 수 있다). 정답 글은 이 길로 나가지 않는다.
 * 변천사 편의 학습용 글(질문 · 정답 · 학습 글)은 backend 를 부르지 않고 없는 글로 답한다(backend 의 숨김이 되돌려졌을 때의 겹). */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "";
  const requestId = incomingRequestId(request.headers);
  if (isHistoryStudyDocPath(path)) return NextResponse.json(NOT_FOUND_BODY, { status: 404 });
  try {
    const answer = await fetchDocAnswer(path, requestId);
    const nodePath = path.endsWith(".md") ? path.slice(0, -".md".length) : "";
    if (answer.status !== 404 || answer.body?.error?.code !== "not_found" || nodePath === "") {
      return NextResponse.json(answer.body, { status: answer.status });
    }
    const representativePath = await representativeDocPath(nodePath, requestId);
    if (representativePath === null) return NextResponse.json(answer.body, { status: answer.status });
    const representative = await fetchDocAnswer(representativePath, requestId);
    // 판정은 backend 의 답(doc_kind)으로 — 트리에서 정답을 거른 뒤의 한 겹
    if (representative.body?.data?.doc_kind === "answer") return NextResponse.json(NOT_FOUND_BODY, { status: 404 });
    return NextResponse.json(representative.body, { status: representative.status });
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "backend_unreachable" } }, { status: 503 });
  }
}

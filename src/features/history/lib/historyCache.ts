/** 글 하나의 변경 이력과 옛 판의 글 — 서버(이력 중계 · 옛 판 보기)가 함께 쓰는 쥠.
 * backend 의 글 하나의 이력은 요청 때 git 을 띄우고 함께 4개까지라, 같은 글을 여러 사람이 펴도 backend 는 한 번만 부르게 한다. */
import { backendGet, type DocData } from "@/shared/api/backend";

export interface DocRevision { sha: string; at: string; title: string; path: string }
export interface DocHistoryData {
  path: string;
  complete: boolean;
  history: { shallow: boolean | null; problem: null };
  revisions: DocRevision[];
  more_revisions: number;
}

const HISTORY_TTL_MS = 60_000;
const REVISION_LIMIT = 100;
// 단순화: 쥐는 글의 수에 상한을 두고 넘으면 통째로 비운다(오래된 것부터 내보내지 않는다) — 열 수 있는 글이 1,000개를 넘으면 그 대신 오래된 것부터 내보낸다
const HISTORY_ENTRY_LIMIT = 1000;
// 단순화: 옛 판의 글도 수로만 막고 넘으면 통째로 비운다(글의 크기는 재지 않는다) — 옛 판을 여는 사람이 많아 다시 받는 일이 잦으면 오래된 것부터 내보낸다
const REVISION_DOC_LIMIT = 200;

const histories = new Map<string, { expiresAtMs: number; data: DocHistoryData }>();
const historiesInFlight = new Map<string, Promise<DocHistoryData>>();
const revisionDocs = new Map<string, DocData>();

/** backend 의 답에서 칸 넷(sha · at · title · path)만 다시 담는다 — 판은 100개까지. backend 의 상태 문구(`problem`)는 싣지 않는다 */
function docHistoryOf(raw: unknown, requestedPath: string): DocHistoryData {
  const body = (raw ?? {}) as Record<string, unknown>;
  const history = (body.history ?? {}) as Record<string, unknown>;
  const revisions = Array.isArray(body.revisions) ? body.revisions : [];
  return {
    path: typeof body.path === "string" ? body.path : requestedPath,
    complete: body.complete === true,
    history: { shallow: typeof history.shallow === "boolean" ? history.shallow : null, problem: null },
    revisions: revisions.slice(0, REVISION_LIMIT).map((revision: Record<string, unknown>) => ({
      sha: String(revision.sha), at: String(revision.at), title: String(revision.title), path: String(revision.path),
    })),
    more_revisions: Number(body.more_revisions) || 0,
  };
}

/** 글 하나의 이력 — 성공하고 이력을 다 갖고 있는(complete) 답만 60초 쥔다. 동시 요청은 하나로 모은다. 실패는 쥐지 않고 던진다(`BackendError`) */
export function loadDocHistory(docPath: string, requestId: string): Promise<DocHistoryData> {
  const cached = histories.get(docPath);
  if (cached !== undefined && cached.expiresAtMs > Date.now()) return Promise.resolve(cached.data);
  const inFlight = historiesInFlight.get(docPath);
  if (inFlight !== undefined) return inFlight;
  const loading = backendGet<unknown>(`/api/history/doc?path=${encodeURIComponent(docPath)}`, requestId)
    .then((raw) => {
      const data = docHistoryOf(raw, docPath);
      if (data.complete) {
        if (histories.size >= HISTORY_ENTRY_LIMIT) histories.clear();
        histories.set(docPath, { expiresAtMs: Date.now() + HISTORY_TTL_MS, data });
      }
      return data;
    })
    .finally(() => historiesInFlight.delete(docPath));
  historiesInFlight.set(docPath, loading);
  return loading;
}

/** 옛 판의 글 — (판, 경로)는 바뀌지 않으므로 받은 것을 쥔다. 실패는 쥐지 않고 던진다 */
export async function loadDocAt(docPath: string, sha: string, requestId: string): Promise<DocData> {
  const key = `${sha}:${docPath}`;
  const cached = revisionDocs.get(key);
  if (cached !== undefined) return cached;
  const doc = await backendGet<DocData>(`/api/doc?path=${encodeURIComponent(docPath)}&at=${sha}`, requestId);
  if (revisionDocs.size >= REVISION_DOC_LIMIT) revisionDocs.clear();
  revisionDocs.set(key, doc);
  return doc;
}

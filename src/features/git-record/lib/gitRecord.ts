/** 깃 저장(내 GitHub 저장소에 학습 기록을 올리기)의 상태와 요청 — 브라우저에서만 부른다 */
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";

/** 연결한 저장소와 마지막 저장. `linkId` 는 연결할 때마다 새 번호라 같은 저장소여도 연결이 바뀐 것을 가른다. `private` 는 연결하거나 마지막으로 저장한 때에 본 값이다.
 *  `overdue` 는 마지막 성공이 이틀을 넘겼는가. `nextAutoSaveAt` 은 멈췄거나, 저장 중이거나, 자동 저장이 없는 옛 backend 면 null 이다 */
export interface GitRecordLink {
  linkId: string; repositoryName: string; private: boolean; state: "linked" | "stopped"; reason: string | null; saving: boolean;
  lastSuccessAt: string | null; lastAttemptAt: string | null; nextManualSaveAt: string | null; settingsUrl: string | null;
  overdue: boolean; nextAutoSaveAt: string | null;
}
/** 꺼짐 · 로그인되어 있지 않음 · 켜짐(`link` 가 null 이면 연결 없음) */
export type GitRecordStatus = { kind: "off" } | { kind: "login_required" } | { kind: "on"; installUrl: string | null; link: GitRecordLink | null };
export interface CheckedRepository { id: number; name: string; private: boolean; fork: boolean }

/** 요청의 끝 — 됨 · 꺼짐 · 로그인되어 있지 않음 · 하지 않은 것이 분명한 거절 · 되었는지 모름 */
export type GitRecordReply<T> =
  | { kind: "done"; value: T } | { kind: "off" } | { kind: "login_required" } | { kind: "refused"; code: string } | { kind: "unconfirmed" };

/** 기다리는 시간 — 중계의 기한(확인 · 연결 55초, 그 밖 10초)보다 길어 중계의 답이 먼저 온다 */
const REPLY_TIMEOUT_MS = 20_000;
const GITHUB_CHECK_REPLY_TIMEOUT_MS = 60_000;
/** backend 가 하지 못했다고 스스로 답한 5xx — 이 밖의 5xx 는 이미 했을 수 있다 */
const UNCHANGED_SERVER_ERRORS = ["storage_unavailable", "busy", "github_unavailable", "git_record_misconfigured"];

/** GitHub 의 주소만 링크로 그린다 — 아니면 null */
function gitHubAddress(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://github.com/") ? value : null;
}

const isTimeOrNull = (value: unknown): value is string | null => value === null || (typeof value === "string" && !Number.isNaN(Date.parse(value)));

/** 답의 `link` → 화면이 쓰는 꼴. 연결이 없으면 null, 꼴이 틀리면 undefined */
function readLink(value: unknown): GitRecordLink | null | undefined {
  if (value === null) return null;
  const link = value as Record<string, unknown> | undefined;
  if (typeof link?.link_id !== "string" || typeof link.repository_name !== "string" || typeof link.private !== "boolean" || typeof link.saving !== "boolean") return undefined;
  if (link.state !== "linked" && link.state !== "stopped") return undefined;
  if (link.reason !== null && typeof link.reason !== "string") return undefined;
  const { last_success_at: lastSuccessAt, last_attempt_at: lastAttemptAt, next_manual_save_at: nextManualSaveAt } = link;
  if (!isTimeOrNull(lastSuccessAt) || !isTimeOrNull(lastAttemptAt) || !isTimeOrNull(nextManualSaveAt)) return undefined;
  return {
    linkId: link.link_id, repositoryName: link.repository_name, private: link.private, state: link.state, reason: link.reason, saving: link.saving,
    lastSuccessAt, lastAttemptAt, nextManualSaveAt, settingsUrl: gitHubAddress(link.settings_url),
    // 옛 backend 의 답에는 없다 — 없거나 틀려도 나머지는 그대로 읽는다
    overdue: link.overdue === true, nextAutoSaveAt: isTimeOrNull(link.next_auto_save_at) ? link.next_auto_save_at : null,
  };
}

interface Envelope { success?: unknown; data?: Record<string, unknown> | null; error?: { code?: unknown } }

/** 상태를 묻는다 — 확인하지 못하면(실패 · 꼴이 틀린 답) null(던지지 않는다). 이 경로가 없는 옛 backend 도 null 이다 */
export async function loadGitRecord(): Promise<GitRecordStatus | null> {
  try {
    const { status, body } = await callQuizRoute("/api/account/git-record", { signal: AbortSignal.timeout(REPLY_TIMEOUT_MS) });
    if (status === 401) return { kind: "login_required" };
    const envelope = body as Envelope | null;
    if (status !== 200 || envelope?.success !== true || typeof envelope.data?.available !== "boolean") return null;
    if (!envelope.data.available) return { kind: "off" };
    const link = readLink(envelope.data.link);
    return link === undefined ? null : { kind: "on", installUrl: gitHubAddress(envelope.data.install_url), link };
  } catch {
    return null;
  }
}

/** POST 하나 — `read` 는 성공의 `data` 에서 값을 꺼낸다(꼴이 틀리면 undefined). 던지지 않는다 */
async function post<T>(action: string, body: unknown, read: (data: Record<string, unknown>) => T | undefined, timeoutMs: number): Promise<GitRecordReply<T>> {
  try {
    const { status, body: answer } = await callQuizRoute(`/api/account/git-record/${action}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const envelope = answer as Envelope | null;
    if (status === 200 || status === 202) {
      const value = envelope?.success === true && envelope.data ? read(envelope.data) : undefined;
      return value === undefined ? { kind: "unconfirmed" } : { kind: "done", value };
    }
    if (status === 401) return { kind: "login_required" };
    const code = envelope?.error?.code;
    if (code === "git_record_unavailable") return { kind: "off" };
    // 봉투가 없는 거절과 중계의 기한 초과는 backend 가 이미 했을 수 있다
    if (typeof code === "string" && (status < 500 || UNCHANGED_SERVER_ERRORS.includes(code))) return { kind: "refused", code };
    return { kind: "unconfirmed" };
  } catch {
    return { kind: "unconfirmed" };
  }
}

function readRepository(data: Record<string, unknown>): CheckedRepository | undefined {
  const repository = data.repository as Record<string, unknown> | null | undefined;
  if (typeof repository?.id !== "number" || !Number.isSafeInteger(repository.id) || typeof repository.name !== "string") return undefined;
  // 공개 여부를 모르면 확인된 것이 아니다 — 비공개라고 짐작하지 않는다
  if (typeof repository.private !== "boolean" || typeof repository.fork !== "boolean") return undefined;
  return { id: repository.id, name: repository.name, private: repository.private, fork: repository.fork };
}
const readExistingLink = (data: Record<string, unknown>) => readLink(data.link) ?? undefined;

export const checkRepository = () => post("check", {}, readRepository, GITHUB_CHECK_REPLY_TIMEOUT_MS);
export const linkRepository = (repositoryId: number, publicConfirmed: boolean) =>
  post("link", { repository_id: repositoryId, public_confirmed: publicConfirmed }, readExistingLink, GITHUB_CHECK_REPLY_TIMEOUT_MS);
/** `linkId` 는 화면이 본 연결 — 지금의 연결과 다르면 저장을 시작하지 않고 409 `link_changed`(화면에 보이지 않는 저장소로 답이 올라가지 않게) */
export const saveNow = (linkId: string) => post("save", { link_id: linkId }, readExistingLink, REPLY_TIMEOUT_MS);
/** `linkId` 는 화면이 본 연결 — 지금의 연결과 다르면 끊지 않고 409 `link_changed`. 값은 끊은 연결이 있었는가 */
export const unlinkRepository = (linkId: string) =>
  post("unlink", { confirm: "unlink", link_id: linkId }, ({ unlinked }) => typeof unlinked === "boolean" ? unlinked : undefined, REPLY_TIMEOUT_MS);

/** 제출에 대한 Claude 의 의견 — 응답을 읽는 법과 받지 못한 까닭의 글. 계약: `TESTING-practice.md` "Claude 의 의견". */
import type { PracticeApiResponse } from "./practiceContract";
import { errorCodeOf, successDataOf } from "./practiceEnvelope";

/** 의견이 가리키는 제출의 자리 — 줄 번호는 채점한 파일의 것이다 */
export interface ReviewLocation { file: string; line: number; quote: string }
/** 제출에 대한 Claude 의 의견 — `readReview` 가 backend 의 답(칸 이름 `PracticeReviewController`)을 이 꼴로 옮긴다. `dropped` 는 backend 가 확인되지 않았거나 규칙에 맞지 않아 뺀 글의 수 */
export interface PracticeReview {
  summary: string | null; next: string | null; dropped: number;
  good: { text: string; location: ReviewLocation | null }[];
  issues: { look: string; why: string; direction: string; location: ReviewLocation | null }[];
  /** 화면이 꼴을 읽지 못해 뺀 수 */
  unreadable: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
/** 글이 있는 글자 — 아니면 null */
const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const countOf = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** 위치의 세 칸이 모두 있을 때만 — 하나라도 어긋나면 위치 없는 의견으로 보인다 */
function locationOf(item: Record<string, unknown>): ReviewLocation | null {
  const file = textOf(item.file);
  const line = countOf(item.line);
  const quote = textOf(item.quote);
  return file === null || line === 0 || quote === null ? null : { file, line, quote };
}

function praiseOf(item: unknown): PracticeReview["good"][number] | null {
  const text = isRecord(item) ? textOf(item.text) : null;
  return !isRecord(item) || text === null ? null : { text, location: locationOf(item) };
}

function issueOf(item: unknown): PracticeReview["issues"][number] | null {
  if (!isRecord(item)) return null;
  const [look, why, direction] = [textOf(item.look), textOf(item.why), textOf(item.direction)];
  return look === null || why === null || direction === null ? null : { look, why, direction, location: locationOf(item) };
}

/** 의견을 읽는다 — 꼴이 틀린 항목은 빼고 센다(`unreadable`). 보일 글이 하나도 없으면 null */
export function readReview(value: unknown): PracticeReview | null {
  if (!isRecord(value)) return null;
  const goodItems = listOf(value.good);
  const issueItems = listOf(value.issues);
  const good = goodItems.map(praiseOf).filter((item) => item !== null);
  const issues = issueItems.map(issueOf).filter((item) => item !== null);
  const summary = textOf(value.summary);
  const next = textOf(value.next);
  if (summary === null && next === null && good.length === 0 && issues.length === 0) return null;
  const unreadable = goodItems.length - good.length + issueItems.length - issues.length;
  return { summary, next, good, issues, dropped: countOf(value.dropped), unreadable };
}

export type ReviewLookup =
  | { kind: "found"; available: boolean; review: PracticeReview | null }
  | { kind: "owner_only" }
  | { kind: "none" };   // 이 길이 없는 옛 backend · 저장소 장애 · 읽을 수 없는 답 — 칸을 그리지 않는다

export function readReviewLookup(response: PracticeApiResponse): ReviewLookup {
  if (errorCodeOf(response) === "owner_only") return { kind: "owner_only" };
  const data = successDataOf(response);
  return data === null ? { kind: "none" } : { kind: "found", available: data.available === true, review: readReview(data.review) };
}

export type ReviewReply =
  | { kind: "received"; review: PracticeReview; saved: boolean }
  | { kind: "owner_only" }
  | { kind: "refused"; notice: string };

export const REVIEW_DISCONNECTED_NOTICE = "연결이 끊겨 의견을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요. 그 사이 저장된 의견이 있으면 그것이 보입니다.";
const NO_REVIEW_NOTICE = "의견을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
const UNREADABLE_REPLY_NOTICE = "받은 의견을 읽을 수 없습니다. 잠시 뒤 다시 눌러 주세요.";
/** 거절의 낱말 → 까닭과 다음에 할 일. 받은 글자로 찾으므로 Map 으로 든다(내장 속성의 이름에 걸리지 않게). 없는 낱말은 `NO_REVIEW_NOTICE` */
const REFUSAL_NOTICES: ReadonlyMap<string, string> = new Map([
  ["claude_busy", "Claude 가 다른 일을 하는 중입니다. 잠시 뒤 다시 눌러 주세요."],
  ["claude_limit", "Claude 를 부를 수 있는 횟수를 모두 썼습니다. 한 시간쯤 뒤나 내일 다시 눌러 주세요."],
  ["claude_disabled", "지금은 Claude 를 꺼 두어 의견을 받을 수 없습니다."],
  ["claude_timeout", "시간 안에 의견이 오지 않았습니다. 잠시 뒤 다시 눌러 주세요."],
  ["claude_unavailable", "Claude 에 닿지 못했습니다. 잠시 뒤 다시 눌러 주세요."],
  ["review_malformed", "Claude 의 답이 정한 꼴이 아니어서 보이지 않습니다. 다시 누르면 새로 받습니다."],
  ["too_large_for_review", "제출이 커서 Claude 에 보낼 수 없습니다. 파일을 줄여 다시 제출하면 받을 수 있습니다."],
  ["not_reviewable", "이 제출에는 의견을 받을 수 없습니다."],
  ["submission_not_found", "이 제출을 찾을 수 없습니다. 오래되어 지워졌을 수 있습니다."],
  ["content_unavailable", "채점한 때의 문제를 읽지 못해 의견을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요."],
  ["storage_unavailable", "제출을 읽지 못해 의견을 받지 못했습니다. 잠시 뒤 다시 눌러 주세요."],
  ["backend_unreachable", REVIEW_DISCONNECTED_NOTICE],
]);

export function readReviewReply(response: PracticeApiResponse): ReviewReply {
  const code = errorCodeOf(response);
  if (code === "owner_only") return { kind: "owner_only" };
  if (code !== null) return { kind: "refused", notice: REFUSAL_NOTICES.get(code) ?? NO_REVIEW_NOTICE };
  const data = successDataOf(response);
  if (data === null) return { kind: "refused", notice: NO_REVIEW_NOTICE };
  const review = readReview(data.review);
  return review === null ? { kind: "refused", notice: UNREADABLE_REPLY_NOTICE } : { kind: "received", review, saved: data.saved === true };
}

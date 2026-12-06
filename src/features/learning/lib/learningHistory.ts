/** 공부 기록 — backend `GET /api/learning/history?days=` 의 답과 머리띠 · 공부 기록 모달이 그 답에서 고르는 것.
 *  날짜(한국 시각의 하루) · 오늘 · 끝낸 주제는 backend 가 정한다 — 화면은 답의 `today` 를 기준으로 날을 세고 브라우저의 시계를 보지 않는다.
 *  브라우저에서 부른다(front 의 중계) — 서버 쪽 모듈(`backend.ts`)을 끌어오지 않는다(답의 꼴은 `learningShapes.ts`). */
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import type { LearningPathData, LearningPathsData, LearningProgress, LearningTopicRef } from "@/features/learning/lib/learningPaths";
import { isLearningHistoryData, isLearningPathData, isLearningPathsData } from "@/features/learning/lib/learningShapes";

export interface LearningHistoryTopic { topic: string; name: string; answered: number; correct: number }
export interface LearningHistoryDay {
  date: string; answered: number; correct: number;
  topics: LearningHistoryTopic[]; completed: LearningTopicRef[];
}
export interface LearningHistoryData {
  progress: LearningProgress; today: string; visitor_label: string | null;
  current_path: { id: string; name: string; topics_total: number; topics_completed: number } | null;
  days: LearningHistoryDay[];   // 시도가 있는 날만 · 최근 날짜 먼저
}

/** 모달의 막대가 보이는 날 수(12주) — 머리띠의 막대는 그 가운데 최근 30일 */
export const HISTORY_DAYS = 84;
export const HEADER_BAR_DAYS = 30;

const DAY_MILLISECONDS = 86_400_000;
const WEEKDAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];

/** front 의 경로를 브라우저에서 부르고 성공 봉투의 data 를 꺼낸다 — 실패 · 성공이 아닌 봉투 · 꼴이 틀린 답은 null(던지지 않는다) */
async function loadEnvelopeData<T>(path: string, isExpected: (data: unknown) => data is T): Promise<T | null> {
  try {
    const { status, body } = await callQuizRoute(path);
    const envelope = body as { success?: boolean; data?: unknown } | null;
    if (status !== 200 || envelope?.success !== true || !isExpected(envelope.data)) return null;
    return envelope.data;
  } catch {
    return null;
  }
}

/** 머리띠의 공부 기록 — 기록 있음(`loaded`) · 기록 없음(`none`) · 실패(읽지 못함 `unavailable` · 닿지 못함 · 꼴이 틀린 답) */
export type HistoryLoad = { kind: "loaded"; history: LearningHistoryData } | { kind: "absent" } | { kind: "failed" };

export async function loadLearningHistory(): Promise<HistoryLoad> {
  const history = await loadEnvelopeData(`/api/learning/history?days=${HISTORY_DAYS}`, isLearningHistoryData);
  if (history?.progress === "loaded") return { kind: "loaded", history };
  return history?.progress === "none" ? { kind: "absent" } : { kind: "failed" };
}

/** 쥔 조회 — 머리띠는 쪽마다 다시 마운트된다. 마지막 조회의 답(기록 있음 · 없음)을 60초 쥐어 그 안의 마운트는 부르지 않는다.
 *  쪽을 새로 읽어도 남게 localStorage 에 둔다(같은 출처 · 이 브라우저의 방문자 것). 실패는 쥐지 않는다 · 기록을 지우면 버린다. */
const HISTORY_CACHE_KEY = "learning-history";
export const HISTORY_CACHE_MILLISECONDS = 60_000;

export function cachedLearningHistory(): HistoryLoad | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(HISTORY_CACHE_KEY) ?? "null") as { savedAt?: unknown; history?: unknown } | null;
    if (stored === null || typeof stored.savedAt !== "number") return null;
    const age = Date.now() - stored.savedAt;
    if (age < 0 || age >= HISTORY_CACHE_MILLISECONDS) return null;
    if (stored.history === null) return { kind: "absent" };
    return isLearningHistoryData(stored.history) && stored.history.progress === "loaded" ? { kind: "loaded", history: stored.history } : null;
  } catch {
    return null;   // 저장 차단 · 깨진 값 — 쥔 것이 없는 것으로
  }
}

export function keepLearningHistory(load: HistoryLoad): void {
  if (load.kind === "failed") return;
  try {
    window.localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), history: load.kind === "loaded" ? load.history : null }));
  } catch { /* 저장 차단 — 쥐지 않는다 */ }
}

export function forgetLearningHistory(): void {
  try { window.localStorage.removeItem(HISTORY_CACHE_KEY); } catch { /* 저장 차단 — 쥔 것이 없다 */ }
}

/** 모달의 경로 탭 — 경로 전체. 실패 · 꼴이 틀린 답은 null */
export function loadBrowserLearningPaths(): Promise<LearningPathsData | null> {
  return loadEnvelopeData("/api/learning/paths", isLearningPathsData);
}

/** 모달의 경로 탭 — 경로 하나의 주제와 상태. 실패(404 포함) · 꼴이 틀린 답은 null */
export function loadBrowserLearningPath(pathId: string): Promise<LearningPathData | null> {
  return loadEnvelopeData(`/api/learning/path?id=${encodeURIComponent(pathId)}`, isLearningPathData);
}

/** "YYYY-MM-DD" 의 날 — 달력의 날짜만 세므로 UTC 의 자정으로 둔다(시간대가 끼지 않는다) */
function dayStart(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export interface HistoryBar { date: string; answered: number }

/** `today` 를 가장 오른쪽에 두고 그 앞 `count` 일의 막대 — 왼쪽이 오래된 날 · 시도가 없는 날은 0 */
export function historyBars(history: LearningHistoryData, count: number): HistoryBar[] {
  const answeredByDate = new Map(history.days.map((day) => [day.date, day.answered]));
  const todayStart = dayStart(history.today);
  return Array.from({ length: count }, (_unused, index) => {
    const date = new Date(todayStart - (count - 1 - index) * DAY_MILLISECONDS).toISOString().slice(0, 10);
    return { date, answered: answeredByDate.get(date) ?? 0 };
  });
}

/** 목록의 날짜 — "MM-DD (요일)" */
export function dayLabel(date: string): string {
  return `${date.slice(5)} (${WEEKDAY_NAMES[new Date(dayStart(date)).getUTCDay()]})`;
}

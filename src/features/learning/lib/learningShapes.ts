/** 학습 경로 · 공부 기록의 답의 꼴 — 화면이 그리는 글자 칸은 string, 수 칸은 0 이상의 정수여야 한다.
 *  서버(`learningPaths.ts`)와 브라우저(`learningHistory.ts`)가 함께 쓴다 — 서버 쪽 모듈을 끌어오지 않는다. */
import type { LearningPathData, LearningPathsData } from "@/features/learning/lib/learningPaths";
import type { LearningHistoryData } from "@/features/learning/lib/learningHistory";

/** 방문자 식별자의 앞 6자 — 넉넉히 32자까지(넘으면 꼴이 틀린 답) */
const VISITOR_LABEL_MAX_LENGTH = 32;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PROGRESS_VALUES: readonly unknown[] = ["none", "loaded", "unavailable"];
const TOPIC_STATES: readonly unknown[] = ["completed", "in_progress", "not_started", "no_quiz"];
const TOPIC_KINDS: readonly unknown[] = ["quiz", "reading"];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isText = (value: unknown): value is string => typeof value === "string";
const isListOf = (value: unknown, isItem: (item: unknown) => boolean): boolean => Array.isArray(value) && value.every(isItem);
const isTopicRef = (value: unknown): boolean => isObject(value) && isText(value.topic) && isText(value.name);
const isTopicRefOrNull = (value: unknown): boolean => value === null || isTopicRef(value);

function isPathSummary(value: unknown): boolean {
  return isObject(value) && isText(value.id) && isText(value.name) &&
    isCount(value.topics_total) && isCount(value.topics_completed) && isCount(value.topics_started) &&
    isTopicRefOrNull(value.next_topic);
}

/** `GET /api/learning/paths` 의 data — 묶음마다 id · title 과 경로의 요약 */
export function isLearningPathsData(data: unknown): data is LearningPathsData {
  return isObject(data) && PROGRESS_VALUES.includes(data.progress) &&
    (data.resume === null || data.resume === undefined || (isTopicRef(data.resume) && isText((data.resume as Record<string, unknown>).path_id))) &&
    isListOf(data.groups, (group) => isObject(group) && isText(group.id) && isText(group.title) && isListOf(group.paths, isPathSummary));
}

/** 더해진 칸은 없어도 받는다(옛 backend) — 있으면 꼴을 본다 */
const isAbsentOr = (value: unknown, isExpected: (present: unknown) => boolean): boolean => value === undefined || isExpected(value);

function isPathTopic(value: unknown): boolean {
  return isTopicRef(value) && TOPIC_STATES.includes((value as Record<string, unknown>).state) &&
    isAbsentOr((value as Record<string, unknown>).kind, (kind) => TOPIC_KINDS.includes(kind));
}

/** `GET /api/learning/path?id=` 의 data — 주제마다 topic · name · state(· kind 는 quiz | reading) */
export function isLearningPathData(data: unknown): data is LearningPathData {
  return isObject(data) && isText(data.id) && isText(data.name) && isListOf(data.topics, isPathTopic);
}

function isHistoryDay(value: unknown): boolean {
  return isObject(value) && isText(value.date) && DATE_PATTERN.test(value.date) &&
    isCount(value.answered) && isCount(value.correct) && isAbsentOr(value.read, isCount) &&
    isListOf(value.topics, (topic) => isTopicRef(topic) && isCount((topic as Record<string, unknown>).answered) &&
      isCount((topic as Record<string, unknown>).correct)) &&
    isListOf(value.completed, isTopicRef);
}

/** `GET /api/learning/history` 의 data — visitor_label 은 키가 있어야 한다(1 ~ 32자 또는 null) */
export function isLearningHistoryData(data: unknown): data is LearningHistoryData {
  if (!isObject(data) || !PROGRESS_VALUES.includes(data.progress)) return false;
  if (!isText(data.today) || !DATE_PATTERN.test(data.today)) return false;
  const label = data.visitor_label;
  if (!(label === null || (isText(label) && label.length >= 1 && label.length <= VISITOR_LABEL_MAX_LENGTH))) return false;
  const currentPath = data.current_path;
  if (!(currentPath === null || (isObject(currentPath) && isText(currentPath.id) && isText(currentPath.name) &&
    isCount(currentPath.topics_total) && isCount(currentPath.topics_completed)))) return false;
  return isListOf(data.days, isHistoryDay);
}

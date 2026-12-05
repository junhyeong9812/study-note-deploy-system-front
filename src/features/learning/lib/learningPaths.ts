/** 학습 경로(로드맵) — backend `GET /api/learning/paths` · `GET /api/learning/path?id=` 의 답과 그 답에서 화면이 고르는 것.
 *  진행(끝냄 · 다음 주제)은 backend 가 퀴즈 기록에서 계산한다 — 화면은 받은 값을 그대로 보이고 스스로 정하지 않는다. */
import { backendGet } from "@/shared/api/backend";

export type LearningProgress = "none" | "loaded" | "unavailable";
export interface LearningTopicRef { topic: string; name: string }

export interface LearningPathSummary {
  id: string; name: string;
  topics_total: number; topics_completed: number; topics_started: number;
  next_topic: LearningTopicRef | null;               // 첫 미완료 주제 — 모두 끝냈으면 null
}
export interface LearningGroup { id: string; title: string; parallel: boolean; paths: LearningPathSummary[] }
export interface LearningPathsData {
  progress: LearningProgress; content_sha: string;
  resume: { path_id: string; topic: string; name: string } | null;   // 기록이 없으면 null
  groups: LearningGroup[];
}

export type LearningTopicState = "completed" | "in_progress" | "not_started" | "no_quiz";
export interface LearningTopic {
  topic: string; name: string; state: LearningTopicState;
  questions_total: number; questions_answered: number; questions_correct: number;
}
export interface LearningPathData {
  id: string; name: string; progress: LearningProgress; content_sha: string;
  next_topic: LearningTopicRef | null; topics: LearningTopic[];
}

/** 경로 전체 — `cookie`(방문자 쿠키)가 있으면 싣는다. 실패 · 꼴이 틀린 답은 null(부르는 쪽은 경로 없이 선다) */
export async function loadLearningPaths(requestId: string, cookie: string | undefined): Promise<LearningPathsData | null> {
  try {
    const data = await backendGet<LearningPathsData>("/api/learning/paths", requestId, { cookie });
    return Array.isArray(data?.groups) ? data : null;
  } catch {
    return null;
  }
}

/** 경로 하나 — `backendGet` 의 실패(BackendError 의 404 · 422 포함)를 그대로 던진다. 꼴이 틀린 답은 null */
export async function loadLearningPath(pathId: string, requestId: string, cookie: string | undefined): Promise<LearningPathData | null> {
  const data = await backendGet<LearningPathData>(`/api/learning/path?id=${encodeURIComponent(pathId)}`, requestId, { cookie });
  return Array.isArray(data?.topics) ? data : null;
}

/** 시작할 주제 — 기록이 있으면 이어서 공부(resume), 없으면 Part 1(병행이 아닌 첫 묶음)부터 차례로 처음 나오는 다음 주제.
 *  Part 0(병행 — 필요할 때 당겨 읽는 도구 트랙)에서는 시작하지 않는다. 고를 것이 없으면 null */
export function startingTopic(data: LearningPathsData): { kind: "resume" | "start"; topic: LearningTopicRef } | null {
  if (data.resume) return { kind: "resume", topic: { topic: data.resume.topic, name: data.resume.name } };
  for (const group of data.groups) {
    if (group.parallel) continue;
    for (const path of group.paths) if (path.next_topic) return { kind: "start", topic: path.next_topic };
  }
  return null;
}

/** cs 주제가 속한 경로의 id — 영역 폴더 하나가 경로 하나(`cs/<영역>/…` → `cs/<영역>`). cs 주제가 아니면 null */
export function learningPathIdOfTopic(topic: string): string | null {
  const segments = topic.split("/");
  return segments[0] === "cs" && segments.length >= 3 ? `${segments[0]}/${segments[1]}` : null;
}

/** 주제가 경로의 차례에서 선 자리 — position 은 1 부터 · nextTopic 은 차례의 바로 다음 주제(마지막이면 null) */
export interface TopicPlace { pathId: string; pathName: string; position: number; total: number; nextTopic: LearningTopicRef | null }

/** cs 주제 화면의 경로 줄 — 경로의 차례에서 이 주제의 자리와 바로 다음 주제(진행과 무관). 경로 밖 · 조회 실패면 null */
export async function loadTopicPlace(topic: string, requestId: string): Promise<TopicPlace | null> {
  const pathId = learningPathIdOfTopic(topic);
  if (pathId === null) return null;
  // 차례는 방문자와 무관하다 — 쿠키를 싣지 않는다(backend 가 기록을 읽지 않는다)
  const path = await loadLearningPath(pathId, requestId, undefined).catch(() => null);
  const index = path ? path.topics.findIndex((candidate) => candidate.topic === topic) : -1;
  if (path === null || index < 0) return null;
  const next = path.topics[index + 1];
  return {
    pathId, pathName: path.name, position: index + 1, total: path.topics.length,
    nextTopic: next ? { topic: next.topic, name: next.name } : null,
  };
}

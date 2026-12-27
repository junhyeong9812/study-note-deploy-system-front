/** 학습 경로(로드맵) — backend `GET /api/learning/paths` · `GET /api/learning/path?id=` 의 답과 그 답에서 화면이 고르는 것.
 *  진행(끝냄 · 다음 주제)은 backend 가 퀴즈 기록에서 계산한다 — 화면은 받은 값을 그대로 보이고 스스로 정하지 않는다. */
import { backendGet, type BackendGetOptions } from "@/shared/api/backend";
import { isLearningPathData, isLearningPathsData } from "@/features/learning/lib/learningShapes";

export type LearningProgress = "none" | "loaded" | "unavailable";
export interface LearningTopicRef { topic: string; name: string }

export interface LearningPathSummary {
  id: string; name: string;
  topics_total: number; topics_completed: number; topics_started: number;
  next_topic: LearningTopicRef | null;               // 첫 미완료 주제 — 모두 끝냈으면 null
}
/** section = 갈래 — 로드맵의 큰 제목(`cs` · `history` · `playground` · `languages`). `languages` 의 묶음에는 `playground/…` 경로도 선다(언어의 문법과 훈련). 옛 backend 의 답에는 없다(모두 cs) */
export interface LearningGroup { id: string; title: string; parallel: boolean; section?: string; paths: LearningPathSummary[] }
export interface LearningPathsData {
  progress: LearningProgress; content_sha: string;
  resume: { path_id: string; topic: string; name: string } | null;   // 기록이 없으면 null
  groups: LearningGroup[];
}

export type LearningTopicState = "completed" | "in_progress" | "not_started" | "no_quiz";
/** 주제의 종류 — 퀴즈로 끝내는 주제(quiz) · 읽음 표시로 끝내는 글(reading — 질문 글이 없다). 옛 backend 의 답에는 없다(모두 quiz) */
export type LearningTopicKind = "quiz" | "reading";
export interface LearningTopic {
  topic: string; name: string; state: LearningTopicState; kind?: LearningTopicKind;
  questions_total: number; questions_answered: number; questions_correct: number;
}
export interface LearningPathData {
  id: string; name: string; progress: LearningProgress; content_sha: string;
  next_topic: LearningTopicRef | null; topics: LearningTopic[];
}

/** 없어도 되는 화면 조각(홈의 오늘 할 일과 지도 · cs 주제의 경로 줄)이 경로 조회를 기다리는 한도 — 넘으면 조각 없이 화면을 낸다 */
export const LEARNING_GLANCE_TIMEOUT_MS = 1_500;

/** 경로 전체 — `options.cookie`(방문자 쿠키)가 있으면 싣는다. 실패 · 꼴이 틀린 답은 null(부르는 쪽은 경로 없이 선다) */
export async function loadLearningPaths(requestId: string, options: BackendGetOptions = {}): Promise<LearningPathsData | null> {
  try {
    const data = await backendGet<unknown>("/api/learning/paths", requestId, options);
    return isLearningPathsData(data) ? data : null;
  } catch {
    return null;
  }
}

/** 경로 하나 — `backendGet` 의 실패(BackendError 의 404 · 422 포함)를 그대로 던진다. 꼴이 틀린 답은 null */
export async function loadLearningPath(pathId: string, requestId: string, options: BackendGetOptions = {}): Promise<LearningPathData | null> {
  const data = await backendGet<unknown>(`/api/learning/path?id=${encodeURIComponent(pathId)}`, requestId, options);
  return isLearningPathData(data) ? data : null;
}

/** 맨 위(· 홈의 "이어서 공부")의 링크와 그 주제가 선 경로의 id — 주제는 resume, 없으면 Part 1(병행이 아닌 첫 묶음)부터 차례로 처음 나오는 다음 주제
 *  (Part 0 — 필요할 때 당겨 읽는 도구 트랙 — 에서는 시작하지 않는다). 글자는 기록이 있으면(loaded) 늘 "이어서 공부",
 *  기록이 없을 때(none)만 "처음부터 시작". 기록을 읽지 못했거나(unavailable) 고를 주제가 없으면 null */
export function startingLink(data: LearningPathsData): { text: string; topic: LearningTopicRef; pathId: string } | null {
  if (data.progress === "unavailable") return null;
  const word = data.progress === "none" ? "처음부터 시작" : "이어서 공부";
  if (data.resume) {
    const topic = { topic: data.resume.topic, name: data.resume.name };
    return { text: `${word}: ${topic.name}`, topic, pathId: data.resume.path_id };
  }
  for (const group of data.groups) {
    if (group.parallel) continue;
    const path = group.paths.find((candidate) => candidate.next_topic);
    if (path?.next_topic) return { text: `${word}: ${path.next_topic.name}`, topic: path.next_topic, pathId: path.id };
  }
  return null;
}

/** 갈래의 제목 — 모르는 갈래는 그 이름 그대로 */
export const SECTION_TITLES: Record<string, string> = { cs: "CS 커리큘럼", history: "변천사", playground: "Playground", languages: "언어" };

/** 경로가 선 뿌리 폴더 — 경로의 id 는 `<뿌리>/<영역>` */
const LEARNING_PATH_ROOTS = ["cs", "history", "playground", "languages"];

/** 주제가 속한 경로의 id — 주제 경로의 앞 두 마디(`cs/<영역>` · `history/<주제>` · `playground/<갈래>` · `languages/<언어>`). 네 뿌리 밖의 주제면 null */
export function learningPathIdOfTopic(topic: string): string | null {
  const segments = topic.split("/");
  return LEARNING_PATH_ROOTS.includes(segments[0]) && segments.length >= 3 ? `${segments[0]}/${segments[1]}` : null;
}

/** 주제가 경로의 차례에서 선 자리 — position 은 1 부터 · nextTopic 은 차례의 바로 다음 주제(마지막이면 null) · kind 는 이 주제의 종류(응답에 없으면 quiz) ·
 *  statedKind 는 응답에 적힌 종류 그대로(없으면 null — 변천사 편의 학습 링크는 적힌 quiz 에만 선다) */
export interface TopicPlace {
  pathId: string; pathName: string; position: number; total: number; nextTopic: LearningTopicRef | null;
  topic: string; kind: LearningTopicKind; statedKind?: LearningTopicKind | null;
}

/** 주제 화면의 경로 줄 — 경로의 차례에서 이 주제의 자리와 바로 다음 주제(진행과 무관). 경로 밖 · 조회 실패면 null */
export async function loadTopicPlace(topic: string, requestId: string): Promise<TopicPlace | null> {
  const pathId = learningPathIdOfTopic(topic);
  if (pathId === null) return null;
  // 차례는 방문자와 무관하다 — 쿠키를 싣지 않는다(backend 가 기록을 읽지 않는다)
  // 옛 컬렉션 · 설정에 없는 갈래의 주제는 404 not_found 가 예상된 답이다 — warning 을 남기지 않는다
  const path = await loadLearningPath(pathId, requestId, { timeoutMs: LEARNING_GLANCE_TIMEOUT_MS, quietErrorCodes: ["not_found"] })
    .catch(() => null);
  const index = path ? path.topics.findIndex((candidate) => candidate.topic === topic) : -1;
  if (path === null || index < 0) return null;
  const next = path.topics[index + 1];
  return {
    pathId, pathName: path.name, position: index + 1, total: path.topics.length,
    nextTopic: next ? { topic: next.topic, name: next.name } : null,
    topic, kind: path.topics[index].kind ?? "quiz", statedKind: path.topics[index].kind ?? null,
  };
}

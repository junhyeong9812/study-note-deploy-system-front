/** 홈의 맨 위(오늘 할 일)와 지금 경로의 지도가 쓰는 것 — 서버 전용. 있는 두 응답(경로 전체 · 경로 하나)에서 고른다 */
import {
  LEARNING_GLANCE_TIMEOUT_MS, SECTION_TITLES, loadLearningPath, loadLearningPaths, startingLink,
  type LearningPathData, type LearningPathsData, type LearningTopic, type LearningTopicRef,
} from "@/features/learning/lib/learningPaths";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

/** 이어서(처음이면 처음) 공부할 주제와 그 경로. `position`(1부터)은 경로 하나의 답이 왔을 때만 안다 */
export interface HomeStart { topic: LearningTopicRef; pathId: string; pathName: string; completed: number; total: number; position: number | null }

export interface HomeLearning {
  firstVisit: boolean;           // 이 방문자의 기록이 없다(쿠키가 없거나 backend 가 모르는 방문자)
  start: HomeStart | null;       // null = 남은 주제가 없다(모두 끝냄)
  topics: LearningTopic[] | null;   // 지도 — 경로 하나의 답을 받지 못했으면 null
  sectionTitles: string[];       // 학습 경로의 갈래 — "CS 커리큘럼" · "변천사" …
}

/** 경로 하나 — 실패 · 꼴이 틀린 답 · 진행의 상태가 경로 전체의 답과 다른 답(기록을 읽지 못해 모두 시작 전으로 보인다)은 null */
async function loadStartPath(pathId: string, paths: LearningPathsData, requestId: string, options: { cookie?: string; timeoutMs: number }): Promise<LearningPathData | null> {
  const path = await loadLearningPath(pathId, requestId, options).catch(() => null);
  return path !== null && path.progress === paths.progress ? path : null;
}

/** 쿠키가 없는 방문자도 부른다(backend 의 조회는 방문자를 만들지 않고 쿠키도 놓지 않는다). 두 호출을 합쳐 1,500ms 까지만 기다린다.
 *  경로 전체를 받지 못했거나 기록을 읽지 못했으면 null — 홈은 학습 구역 없이 선다 */
export async function loadHomeLearning(requestId: string): Promise<HomeLearning | null> {
  const cookie = await serverVisitorCookie();
  const startedAt = Date.now();
  const paths = await loadLearningPaths(requestId, { cookie, timeoutMs: LEARNING_GLANCE_TIMEOUT_MS });
  if (paths === null || paths.progress === "unavailable") return null;

  const firstVisit = paths.progress === "none";
  const sectionTitles = [...new Set(paths.groups.map((group) => group.section ?? "cs"))].map((section) => SECTION_TITLES[section] ?? section);
  const link = startingLink(paths);
  if (link === null) return firstVisit ? null : { firstVisit, start: null, topics: null, sectionTitles };

  const summary = paths.groups.flatMap((group) => group.paths).find((path) => path.id === link.pathId);
  if (summary === undefined) return null;   // 이어 갈 경로가 목록에 없다 — 앞뒤가 맞지 않는 답
  const timeoutMs = Math.max(1, LEARNING_GLANCE_TIMEOUT_MS - (Date.now() - startedAt));
  const topics = (await loadStartPath(link.pathId, paths, requestId, { cookie, timeoutMs }))?.topics ?? null;
  const index = topics?.findIndex((topic) => topic.topic === link.topic.topic) ?? -1;
  return {
    firstVisit, sectionTitles,
    start: {
      topic: link.topic, pathId: link.pathId, pathName: summary.name, completed: summary.topics_completed, total: summary.topics_total,
      position: index < 0 ? null : index + 1,
    },
    topics,
  };
}

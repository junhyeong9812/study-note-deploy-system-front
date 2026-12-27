/** 홈의 맨 위(오늘 할 일)와 지금 경로의 지도가 쓰는 것 — 서버 전용. 있는 두 응답(경로 전체 · 경로 하나)에서 고른다 */
import {
  LEARNING_GLANCE_TIMEOUT_MS, SECTION_TITLES, loadLearningPath, loadLearningPaths, startingLink,
  type LearningPathData, type LearningPathsData, type LearningTopic, type LearningTopicRef,
} from "@/features/learning/lib/learningPaths";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

/** 이어서(처음이면 처음) 공부할 주제와 그 경로. `position`(1부터)은 경로 하나의 답에서 정한다 — 그 답이 없거나 그 사이 경로를 끝냈으면 null */
export interface HomeStart { topic: LearningTopicRef; pathId: string; pathName: string; completed: number; total: number; position: number | null }

export interface HomeLearning {
  firstVisit: boolean;           // 이 방문자의 기록이 없다(쿠키가 없거나 backend 가 모르는 방문자)
  start: HomeStart | null;       // null = 차례대로 가는 경로에는 남은 주제가 없다
  unfinishedPaths: string[];     // start 가 null 일 때 아직 남은 경로의 이름 — 골라 읽는 묶음(병행)의 것. 비면 정말 모두 끝냈다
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
  if (link === null) {
    if (firstVisit) return null;
    // 갈래가 달라도 이름이 같은 경로가 있다(변천사 java · 언어 java) — CS 밖은 갈래를 붙인다
    const unfinishedPaths = paths.groups.flatMap(({ section = "cs", paths: members }) =>
      members.filter((path) => path.next_topic !== null).map((path) => (section === "cs" ? path.name : `${SECTION_TITLES[section] ?? section} ${path.name}`)));
    return { firstVisit, start: null, unfinishedPaths, topics: null, sectionTitles };
  }

  const summary = paths.groups.flatMap((group) => group.paths).find((path) => path.id === link.pathId);
  if (summary === undefined) return null;   // 이어 갈 경로가 목록에 없다 — 앞뒤가 맞지 않는 답
  const timeoutMs = Math.max(1, LEARNING_GLANCE_TIMEOUT_MS - (Date.now() - startedAt));
  const path = await loadStartPath(link.pathId, paths, requestId, { cookie, timeoutMs });
  const base = { firstVisit, sectionTitles, unfinishedPaths: [] };
  if (path === null) {
    return { ...base, topics: null, start: {
      topic: link.topic, pathId: link.pathId, pathName: summary.name, completed: summary.topics_completed, total: summary.topics_total, position: null,
    } };
  }
  // 두 응답 사이에 기록이 바뀔 수 있다 — 지도와 "지금"과 수는 지도를 그리는 이 응답 하나에서만 정한다
  const index = path.topics.findIndex((topic) => topic.topic === path.next_topic?.topic);
  return { ...base, topics: path.topics, start: {
    topic: index < 0 ? link.topic : path.next_topic!, pathId: link.pathId, pathName: path.name,
    completed: path.topics.filter((topic) => topic.state === "completed").length, total: path.topics.length,
    position: index < 0 ? null : index + 1,
  } };
}

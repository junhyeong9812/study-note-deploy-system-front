import { backendGet, type BackendGetOptions } from "@/shared/api/backend";
import { LEARNING_GLANCE_TIMEOUT_MS } from "@/features/learning/lib/learningPaths";
import { studyTopicOf, type StudyTopicData } from "@/features/study/lib/studyTopic";

/* 서버에서만 — 꼴의 검사 · 닫힌 절 거르기(`studyTopic.ts`)는 화면(클라이언트)도 쓰므로 backend 호출을 그 파일에 두지 않는다 */

const studyTopicPath = (topic: string) => `/api/study/topic?topic=${encodeURIComponent(topic)}`;

/** 쪽 `/study/<주제>` 의 주제 상태 — `options.cookie`(방문자 쿠키)가 있으면 싣는다. 닫힌 절을 걸러 돌려준다.
 *  `backendGet` 의 실패(BackendError 의 404 · 422 포함)를 그대로 던진다. 꼴이 틀린 답은 null */
export async function loadStudyTopic(topic: string, requestId: string, options: BackendGetOptions = {}): Promise<StudyTopicData | null> {
  return studyTopicOf(await backendGet<unknown>(studyTopicPath(topic), requestId, options));
}

/** 주제 화면의 "단계로 공부하기" 링크를 그릴까 — 학습 콘텐츠가 있다(`available === true`)고 답했을 때만 true.
 *  없어도 되는 화면 조각이라 짧은 기한 · 어떤 실패 · 꼴이 틀린 답이든 false. 있는가는 방문자와 무관하다 — 쿠키를 싣지 않는다 */
export async function studyTopicAvailable(topic: string, requestId: string): Promise<boolean> {
  try {
    const data = await backendGet<unknown>(studyTopicPath(topic), requestId,
      { timeoutMs: LEARNING_GLANCE_TIMEOUT_MS, quietErrorCodes: ["not_found"] });
    return typeof data === "object" && data !== null && (data as { available?: unknown }).available === true;
  } catch {
    return false;
  }
}

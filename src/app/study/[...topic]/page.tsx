import { notFound } from "next/navigation";
import StudyTopicView from "@/features/study/ui/StudyTopicView";
import { loadStudyTopic } from "@/features/study/lib/loadStudyTopic";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import { BackendError } from "@/shared/api/backend";
import { serverRequestId } from "@/shared/api/requestId";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

// 학습 상태는 방문자마다 다르다 — 요청마다 그리고 담아 두지 않는다
export const dynamic = "force-dynamic";

/** app = 라우팅만 — 단계 학습 화면 `/study/<주제 경로>`(주제 = 주소의 조각을 / 로 이은 것).
 *  backend 의 학습 API(`GET /api/study/topic`) 하나만 부른다 — 닫힌 절의 제목 · 글은 그 답에 없고, 잘못 실려 와도 `loadStudyTopic` 이 상태로 거른다
 *  (서버의 HTML 과 클라이언트로 넘기는 props 에 싣지 않는다). 주제를 404 · 422 로 거절하면 404, 그 밖의 실패는 쪽이 서고 안내만.
 *  사이트의 머리띠(Header — 검색 칸 · 트리 · 채팅 토글)는 두지 않는다 — 학습 화면의 쓰기 칸은 예측 · 대조 · 질문뿐(주제 화면으로 가는 링크가 돌아가는 길) */
export default async function StudyTopicPage({ params }: { params: Promise<{ topic: string[] }> }) {
  const { topic: segments } = await params;
  const topic = segments.map(decodeURIComponent).join("/");
  const requestId = await serverRequestId();
  let data: StudyTopicData | null = null;
  let missing = false;
  try {
    data = await loadStudyTopic(topic, requestId, { cookie: await serverVisitorCookie() });
  } catch (error) {
    missing = error instanceof BackendError && (error.status === 404 || error.status === 422);
  }
  if (missing) notFound();
  return <StudyTopicView topic={topic} initialData={data} />;
}

"use client";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";

/** 단계 학습 화면(`/study/<주제>`) — 절마다 예측 → 대조. 빈 껍데기(테스트 워커가 둠) — 구현 워커가 채운다(TESTING-study-predict.md).
 *  `initialData` 는 서버가 받은 주제 상태(닫힌 절의 제목 · 글을 걸러 낸 것) · 받지 못했으면 null. */
export interface StudyTopicViewProps {
  topic: string;
  initialData: StudyTopicData | null;
}

export default function StudyTopicView(_props: StudyTopicViewProps) {
  return null;
}

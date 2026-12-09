/** 테스트 전용 — 단계 학습 화면의 오늘 복습 잠금(S4). 꼴의 정본: 명세(study-note) "조각 4 의 계약" 의 backend 4 와 "고침 1" 의 10:
 *  `GET /api/study/topic` 의 응답에 `review_gate: {pending: N}`(계산 실패면 `{pending: null, unavailable: true}`) ·
 *  N > 0 이면 아직 예측하지 않은 절(PREDICT 차례)이 `REVIEW_LOCKED` — `id` 만 싣고 읽기 전 질문 · 제목은 싣지 않는다(PREDICT 와 같은 가림). */
import type { StudySection, StudyTopicData } from "@/features/study/lib/studyTopic";
import { studyTopicAt, truthOf } from "@/features/study/lib/studyFixtures.testing";

/** 오늘 복습이 `pending` 개 남은 첫 걸음 — 절 2(예측 차례였던 절)가 REVIEW_LOCKED */
export function reviewLockedAtStart(pending: number): StudyTopicData {
  const base = studyTopicAt("start");
  const truth = truthOf(2);
  const sections = base.sections.map((section): StudySection =>
    (section.order === 2 ? { order: truth.order, kind: truth.kind, state: "REVIEW_LOCKED", id: truth.id } : section));
  return { ...base, sections, review_gate: { pending } };
}

/** 오늘 복습 계산이 실패한 첫 걸음 — 잠그지 않는다(절 2 는 PREDICT 그대로) */
export function reviewGateUnavailableAtStart(): StudyTopicData {
  return { ...studyTopicAt("start"), review_gate: { pending: null, unavailable: true } };
}

/** 오늘 복습이 없는 첫 걸음 */
export function reviewGateClearAtStart(): StudyTopicData {
  return { ...studyTopicAt("start"), review_gate: { pending: 0 } };
}

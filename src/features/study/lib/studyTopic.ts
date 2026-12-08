/** 단계 학습(S3a — 예측 → 대조)의 주제 상태 — backend `GET /api/study/topic?topic=` 의 `data` 와
 *  `POST /api/study/predictions` · `POST /api/study/contrasts` 의 응답(갱신된 주제 상태 · 겹친 제출이면 + `already: true`)의 꼴.
 *  정본: 명세(study-note) `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md` 의 "조각 3a 의 계약"과 "고침 1".
 *  빈 껍데기 — 테스트 워커(S3a-front-test)가 타입만 두었다. 꼴의 검사 · 닫힌 절을 걸러 내는 함수 · 서버에서 부르는 함수는 구현 워커가 채운다(TESTING-study-predict.md). */

export type StudySectionKind = "STAGED" | "READ_ONLY";
/** 열린 절 = CONTRAST · CONTRASTED · OPEN / 닫힌 절 = LOCKED · PREDICT */
export type StudySectionState = "LOCKED" | "PREDICT" | "CONTRAST" | "CONTRASTED" | "OPEN";
export type StudyContrastVerdict = "SAME" | "SAME_DIRECTION" | "DIFFERENT";

export interface StudyContrast { verdict: StudyContrastVerdict; explanation: string | null }

/** 절 하나 — 열린 절에만 `id` · `title` · `markdown`. 닫힌 절은 `order` · `kind` · `state`(PREDICT 는 + `pre_reading_question`)만 */
export interface StudySection {
  order: number;
  kind: StudySectionKind;
  state: StudySectionState;
  id?: string;
  title?: string;
  markdown?: string;
  pre_reading_question?: string;
  prediction?: string;
  contrast?: StudyContrast;
}

export interface StudyTopicData {
  topic: string;
  available: boolean;
  unavailable_reason: string | null;
  sections: StudySection[];
  thinking_prompts: string[];
  already?: boolean;
}

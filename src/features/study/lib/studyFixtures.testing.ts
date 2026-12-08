/** 테스트 전용 — 단계 학습(S3a — 예측 → 대조)의 가짜 backend 가 주는 주제 상태.
 *  꼴의 정본: 명세(study-note) "조각 3a 의 계약"과 "고침 1" — `GET /api/study/topic` 의 `data` · 예측 · 대조 POST 의 응답(= 갱신된 주제 상태).
 *  절의 "참(truth)"(모든 절의 제목 · 글)을 한 곳에 두고, 학습의 걸음마다 backend 가 줄 상태를 만든다 — 닫힌 절에는 제목 · 글 · id 를 싣지 않는다.
 *  제목과 글에는 그 절에만 있는 표지 글자가 있다 — 화면 · HTML 에 닫힌 절의 표지가 없는지를 그 글자로 본다. */
import type { StudyContrast, StudySection, StudySectionKind, StudyTopicData } from "@/features/study/lib/studyTopic";

const SUBMITTED_AT = "2026-12-08T17:00:00+09:00";

export const STUDY_TOPIC = "cs/os/kernel-mode";
/** 학습 채팅의 `doc_path` — 그 주제의 정리 글 */
export const STUDY_SUMMARY_PATH = `${STUDY_TOPIC}/2-summary.md`;

/** 명세 0절의 "생각의 실마리" — 모든 절 공통 질문 셋 */
export const THINKING_PROMPTS = [
  "내가 풀어야 한다면 가장 단순한 방법은?",
  "그 방법은 어디서 문제가 생길까?",
  "비슷한 문제를 어디서 봤나?",
];

export interface SectionTruth {
  order: number; id: string; kind: StudySectionKind; title: string; markdown: string;
  titleMark: string; bodyMark: string; preReadingQuestion?: string;
}

/** 정리 글의 차례 그대로(intro 0 부터) — 머리말 · 읽기만 절 하나(첫 네 단계 절 앞 — 처음부터 열림) · 네 단계 절 둘 · 읽기만 절 하나(끝 — 앞의 네 단계 절이 모두 대조까지 끝나면 열림) */
export const SECTION_TRUTHS: SectionTruth[] = [
  { order: 0, id: "intro", kind: "READ_ONLY", title: "",
    markdown: "# 커널 모드 정리\n\n머리말표지: 이 글은 커널 모드를 다룬다.\n\n", titleMark: "커널 모드 정리", bodyMark: "머리말표지" },
  { order: 1, id: "a1a1a1a1", kind: "READ_ONLY", title: "해결하는 문제",
    markdown: "## 해결하는 문제\n\n문제글표지: 프로그램이 장치를 함부로 만지지 못하게 한다.\n\n", titleMark: "해결하는 문제", bodyMark: "문제글표지" },
  { order: 2, id: "b2b2b2b2", kind: "STAGED", title: "모드제목표지 두 모드",
    markdown: "### 모드제목표지 두 모드\n\n모드글표지: CPU 는 두 모드를 오간다.\n\n", titleMark: "모드제목표지", bodyMark: "모드글표지",
    preReadingQuestion: "읽기전질문표지2: 프로그램이 장치를 직접 만지지 못하게 하려면 어떻게 하겠는가?" },
  { order: 3, id: "c3c3c3c3", kind: "STAGED", title: "호출제목표지 들어가는 문",
    markdown: "### 호출제목표지 들어가는 문\n\n호출글표지: 정해진 문으로만 들어간다.\n\n", titleMark: "호출제목표지", bodyMark: "호출글표지",
    preReadingQuestion: "읽기전질문표지3: 막아 둔 일을 프로그램이 꼭 해야 할 때는 어떻게 하겠는가?" },
  { order: 4, id: "d4d4d4d4", kind: "READ_ONLY", title: "관련제목표지 주제",
    markdown: "## 관련제목표지 주제\n\n관련글표지: 다음 주제로 이어진다.\n", titleMark: "관련제목표지", bodyMark: "관련글표지" },
];

export const truthOf = (order: number): SectionTruth => SECTION_TRUTHS.find((truth) => truth.order === order)!;
/** 정리 글 전체(`/api/doc` 의 글) — 모든 표지가 들어 있다 */
export const WHOLE_SUMMARY_MARKDOWN = SECTION_TRUTHS.map((truth) => truth.markdown).join("");

export const PREDICTION_OF_2 = "예측표지2: 사용자 프로그램과 운영체제의 권한을 나눠 둔다";
export const PREDICTION_OF_3 = "예측표지3: 운영체제에 부탁하는 정해진 길을 둔다";
export const CONTRAST_OF_2: StudyContrast = { verdict: "SAME_DIRECTION", explanation: null, submitted_at: SUBMITTED_AT };

/** 학습의 걸음 — start: 절 2 예측 차례 · predicted2: 절 2 대조 차례 · contrasted2: 절 3 예측 차례 · predicted3: 절 3 대조 차례 · contrasted3: 모두 열림 */
export type StudyStep = "start" | "predicted2" | "contrasted2" | "predicted3" | "contrasted3";

/** 예측 · 대조의 글을 바꿀 때 — 예측은 글자로 주면 `{text, submitted_at}` 로 싼다 · 대조의 `submitted_at` 은 없으면 채운다 */
interface StepRecords { prediction2?: string; prediction3?: string; contrast2?: Omit<StudyContrast, "submitted_at">; contrast3?: Omit<StudyContrast, "submitted_at"> }
const predictionOf = (text: string) => ({ text, submitted_at: SUBMITTED_AT });

function openSection(truth: SectionTruth, state: "CONTRAST" | "CONTRASTED" | "OPEN", extra: Partial<StudySection> = {}): StudySection {
  return {
    id: truth.id, order: truth.order, kind: truth.kind, state, title: truth.title, markdown: truth.markdown,
    ...(truth.preReadingQuestion ? { pre_reading_question: truth.preReadingQuestion } : {}),
    ...extra,
  };
}
const lockedSection = (truth: SectionTruth): StudySection => ({ order: truth.order, kind: truth.kind, state: "LOCKED" });
const predictSection = (truth: SectionTruth): StudySection =>
  ({ order: truth.order, kind: truth.kind, state: "PREDICT", id: truth.id, pre_reading_question: truth.preReadingQuestion });

/** 그 걸음에서 backend 가 주는 주제 상태(`data`) — `records` 로 예측 · 대조의 글을 바꿀 수 있다 */
export function studyTopicAt(step: StudyStep, records: StepRecords = {}): StudyTopicData {
  const prediction2 = predictionOf(records.prediction2 ?? PREDICTION_OF_2);
  const prediction3 = predictionOf(records.prediction3 ?? PREDICTION_OF_3);
  const contrast2: StudyContrast = { submitted_at: SUBMITTED_AT, ...(records.contrast2 ?? CONTRAST_OF_2) };
  const contrast3: StudyContrast = { submitted_at: SUBMITTED_AT, ...(records.contrast3 ?? { verdict: "SAME", explanation: null }) };
  const [intro, problem, modes, calls, related] = SECTION_TRUTHS;
  const sections: StudySection[] = [openSection(intro, "OPEN"), openSection(problem, "OPEN")];
  switch (step) {
    case "start":
      sections.push(predictSection(modes), lockedSection(calls), lockedSection(related));
      break;
    case "predicted2":
      sections.push(openSection(modes, "CONTRAST", { prediction: prediction2 }), lockedSection(calls), lockedSection(related));
      break;
    case "contrasted2":
      sections.push(openSection(modes, "CONTRASTED", { prediction: prediction2, contrast: contrast2 }), predictSection(calls), lockedSection(related));
      break;
    case "predicted3":
      sections.push(openSection(modes, "CONTRASTED", { prediction: prediction2, contrast: contrast2 }),
        openSection(calls, "CONTRAST", { prediction: prediction3 }), lockedSection(related));
      break;
    case "contrasted3":
      sections.push(openSection(modes, "CONTRASTED", { prediction: prediction2, contrast: contrast2 }),
        openSection(calls, "CONTRASTED", { prediction: prediction3, contrast: contrast3 }), openSection(related, "OPEN"));
      break;
  }
  return { topic: STUDY_TOPIC, available: true, unavailable_reason: null, sections, thinking_prompts: THINKING_PROMPTS };
}

/** 학습 콘텐츠가 없는 주제(또는 꼴이 어긋난 주제)의 상태 */
export function unavailableStudyTopic(reason: "no_content" | "malformed" = "no_content"): StudyTopicData {
  return { topic: STUDY_TOPIC, available: false, unavailable_reason: reason, sections: [], thinking_prompts: THINKING_PROMPTS };
}

/** POST 의 응답 `data` — 갱신된 주제 상태 + `already`(backend 는 늘 싣는다) */
export function submittedStudyTopic(data: StudyTopicData, already = false): StudyTopicData {
  return { ...data, already };
}

/** 닫힌 절(LOCKED · PREDICT)의 제목 · 글의 표지 — 그 걸음에서 화면 · HTML 어디에도 없어야 하는 글자 */
export function closedMarksAt(step: StudyStep): string[] {
  const closedOrders: Record<StudyStep, number[]> = {
    start: [2, 3, 4], predicted2: [3, 4], contrasted2: [3, 4], predicted3: [4], contrasted3: [],
  };
  return closedOrders[step].flatMap((order) => [truthOf(order).titleMark, truthOf(order).bodyMark]);
}

/** 예측 POST 의 본문에서 "어느 절인가"를 가리키는 칸 — 지금 예측할 절(PREDICT)의 `id` 를 `section_id` 로(명세 "고침 1 의 덧붙임").
 *  PREDICT 절의 `id` 는 응답에 있지만 화면의 자리(`s-<id>`)로는 쓰지 않는다 — 열린 절만. */
export function predictionTargetOf(order: number): Record<string, unknown> {
  return { section_id: truthOf(order).id };
}

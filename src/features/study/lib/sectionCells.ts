/** 단계 학습의 번호 칸 — 끝냄은 네 단계를 모두 거친 절(CONTRASTED)뿐이다. 읽기만 절은 끝냈는지 알 수 없어 끝냄으로 그리지 않는다 */
import { isClosedSection, type StudySection, type StudyTopicData } from "@/features/study/lib/studyTopic";
import type { NumberCellState } from "@/shared/ui/NumberCell";

/** 지금 할 절 — 처음으로 끝나지 않은 네 단계 절 · 모두 끝났으면(또는 통합 차례) undefined */
export const workingSection = (data: StudyTopicData): StudySection | undefined =>
  data.sections.find((section) => section.kind === "STAGED" && section.state !== "CONTRASTED");

export function sectionCell(section: StudySection, data: StudyTopicData): { state: NumberCellState; word: string } {
  if (section.state === "CONTRASTED") return { state: "done", word: "끝냄" };
  if (section === workingSection(data)) return { state: "now", word: "지금" };
  if (section.kind === "READ_ONLY" && !isClosedSection(section)) return { state: "noQuiz", word: "읽기만" };
  return { state: "left", word: "남음" };
}

/** 네 단계 절의 수와 끝낸 수 */
export function stagedCount(data: StudyTopicData): { total: number; done: number } {
  const staged = data.sections.filter((section) => section.kind === "STAGED");
  return { total: staged.length, done: staged.filter((section) => section.state === "CONTRASTED").length };
}

/** 아래 막대의 "학습" 아래 글 — "절 2" · 통합 차례면 "통합" · 할 것이 없으면 "모두 끝" */
export function workingPlace(data: StudyTopicData): string {
  const section = workingSection(data);
  if (section) return `절 ${section.order}`;
  return data.integration?.state === "CONNECT" || data.integration?.state === "QUIZ" ? "통합" : "모두 끝";
}

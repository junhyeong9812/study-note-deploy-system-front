/** 경로의 주제 하나를 번호 칸으로 그릴 때의 상태와 낱말 · 보이는 이름 — 공부 기록의 경로 탭 · 홈의 지도 · 경로 하나의 지도가 함께 쓴다. 서버와 브라우저 어느 쪽에서나 쓴다 */
import type { LearningTopic, LearningTopicState } from "@/features/learning/lib/learningPaths";
import type { NumberCellState } from "@/shared/ui/NumberCell";

const TOPIC_CELLS: Record<LearningTopicState, { state: NumberCellState; word: string }> = {
  completed: { state: "done", word: "끝냄" },
  in_progress: { state: "part", word: "진행 중" },
  not_started: { state: "left", word: "시작 전" },
  no_quiz: { state: "noQuiz", word: "퀴즈 없음" },
};

/** 주제의 칸 — 읽을 글(kind reading)은 모양은 같고 낱말만 "읽음" · "읽기 전" */
export function topicCell(topic: LearningTopic): { state: NumberCellState; word: string } {
  const cell = TOPIC_CELLS[topic.state] ?? TOPIC_CELLS.not_started;
  if (topic.kind !== "reading") return cell;
  return { state: cell.state, word: topic.state === "completed" ? "읽음" : "읽기 전" };
}

/** 지도의 칸 하나 — 지금 주제는 "지금"(처음 온 사람에게는 "처음 볼 것")이 제 상태를 이긴다 */
export interface PathMapCell { topic: LearningTopic; current: boolean; state: NumberCellState; word: string }

/** 주제의 목록 → 지도의 칸. `current` = 지금 주제의 경로 · 모르면 null(그리지 않는다) */
export function pathMapCells(topics: LearningTopic[], current: string | null, currentWord: string): PathMapCell[] {
  return topics.map((topic) => topic.topic === current
    ? { topic, current: true, state: "now", word: currentWord }
    : { topic, current: false, ...topicCell(topic) });
}

/** 상태의 글자 — 진행 중이면 맞은 수까지. 읽을 글(kind reading)은 "읽음" · "읽기 전" */
export function stateText(topic: LearningTopic): string {
  if (topic.kind !== "reading" && topic.state === "in_progress") return `진행 중 (${topic.questions_total} 가운데 ${topic.questions_correct} 맞음)`;
  return topicCell(topic).word;
}

/** 번호를 뗀 이름 — 번호는 칸이나 경로의 자리가 말한다("10-paging-and-tlb" → "paging-and-tlb" · 묶음 안의 주제는 마디마다) */
export function nameWithoutNumber(name: string): string {
  return name.replace(/(^|\/)\d{1,3}-(?=[^/])/g, "$1");
}

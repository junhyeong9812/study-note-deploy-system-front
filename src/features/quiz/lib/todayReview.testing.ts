/** 테스트 전용 — backend `GET /api/quiz/review` 의 응답(QuizController.review 의 꼴 그대로)을 만든다 */
import { backendResponse } from "@/shared/api/fakeBackend.testing";

export interface ReviewItemData {
  topic: string; number: number; group: string | null; preview: string; stage: string | null; next_review_on: string | null;
}

export interface ReviewData {
  progress: "none" | "loaded" | "unavailable";
  items: ReviewItemData[];
  truncated: boolean;
  missing_topics: number;
  unsplittable_topics: number;
  missing_questions: number;
}

export function reviewItem(topic: string, number: number): ReviewItemData {
  return {
    topic, number, group: null, preview: `${number}. ${topic} 의 질문 앞부분`, stage: "ONE_DAY", next_review_on: "2026-11-25",
  };
}

export function reviewData(overrides: Partial<ReviewData> = {}): ReviewData {
  return {
    progress: "loaded", items: [], truncated: false, missing_topics: 0, unsplittable_topics: 0, missing_questions: 0, ...overrides,
  };
}

export function reviewResponse(overrides: Partial<ReviewData> = {}): Response {
  return backendResponse(200, { success: true, data: reviewData(overrides) });
}

/** 두 주제 · 세 질문 — 첫 주제가 둘, 둘째 주제가 하나 */
export const TWO_TOPIC_ITEMS: ReviewItemData[] = [
  reviewItem("cs/network/tcp-handshake", 2),
  reviewItem("cs/os/process-thread", 1),
  reviewItem("cs/network/tcp-handshake", 5),
];

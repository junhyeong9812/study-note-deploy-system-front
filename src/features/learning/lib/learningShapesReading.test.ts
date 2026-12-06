import { describe, expect, it } from "vitest";
import { isLearningHistoryData, isLearningPathData, isLearningPathsData } from "@/features/learning/lib/learningShapes";
import { learningPathsData, networkPathData } from "@/shared/api/fakeLearningBackend.testing";

/*
 * ⑩ S4 조각 2(T4) — 답의 꼴. backend(T3)가 먼저 배포되어 답에 칸이 더해진다(묶음의 `section` · 주제의 `kind` · 날의 `read`).
 * - 잠금(배포의 차례 — 명세 "조각 2 — 설계 선검증의 반영" 9항): 더해진 칸이 있어도 지금의 검증 함수가 답을 버리지 않는다.
 * - 새 규칙: `kind` 가 있으면 "quiz" | "reading" 만 · `read` 가 있으면 0 이상의 정수. 칸이 없는 답(옛 backend)은 그대로 받는다.
 */

const HISTORY_GROUP = {
  id: "history", title: "변천사", parallel: true, section: "history",
  paths: [{ id: "history/java", name: "java", topics_total: 3, topics_completed: 1, topics_started: 1,
    next_topic: { topic: "history/java/java-9", name: "java-9" } }],
};

function pathsWithSections(): unknown {
  const data = learningPathsData();
  return { ...data, groups: [...data.groups.map((group) => ({ ...group, section: "cs" })), HISTORY_GROUP] };
}

function javaHistoryPath(kind: unknown = "reading"): Record<string, unknown> {
  return {
    id: "history/java", name: "java", progress: "loaded", content_sha: "d".repeat(40),
    next_topic: { topic: "history/java/java-9", name: "java-9" },
    topics: [
      { topic: "history/java/java-8", name: "java-8", kind, state: "completed", questions_total: 0, questions_answered: 0, questions_correct: 0 },
      { topic: "history/java/java-9", name: "java-9", kind: "reading", state: "not_started", questions_total: 0, questions_answered: 0, questions_correct: 0 },
    ],
  };
}

function historyWithRead(read: unknown = 2): Record<string, unknown> {
  return {
    progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3",
    current_path: { id: "history/java", name: "java", topics_total: 3, topics_completed: 1 },
    days: [
      { date: "2026-12-06", answered: 0, correct: 0, read, topics: [], completed: [{ topic: "history/java/java-8", name: "java-8" }] },
      { date: "2026-12-05", answered: 2, correct: 1, topics: [{ topic: "cs/os/10-deadlock", name: "10-deadlock", answered: 2, correct: 1 }], completed: [] },
    ],
  };
}

describe("꼴의 검증 — 더해진 칸이 있어도 답을 버리지 않는다(지금의 front 가 새 backend 의 답을 읽는다)", () => {
  it("경로 전체: 묶음마다 section 이 더해진 답(history · playground 의 묶음 포함)을 받는다", () => {
    expect(isLearningPathsData(pathsWithSections())).toBe(true);
  });

  it("경로 하나: 주제마다 kind 가 더해진 답을 받는다(reading 주제의 상태 completed · not_started)", () => {
    expect(isLearningPathData(javaHistoryPath())).toBe(true);
    expect(isLearningPathData({ ...networkPathData(), topics: networkPathData().topics.map((topic) => ({ ...topic, kind: "quiz" })) })).toBe(true);
  });

  it("공부 기록: 날마다 read 가 더해진 답 · 읽음만 있는 날(answered 0)을 받는다", () => {
    expect(isLearningHistoryData(historyWithRead())).toBe(true);
  });

  it("옛 backend 의 답(section · kind · read 가 없음)도 그대로 받는다", () => {
    expect(isLearningPathsData(learningPathsData())).toBe(true);
    expect(isLearningPathData(networkPathData())).toBe(true);
    const history = historyWithRead();
    const days = (history.days as Record<string, unknown>[]).map(({ read: _read, ...day }) => day);
    expect(isLearningHistoryData({ ...history, days })).toBe(true);
  });
});

describe("꼴의 검증 — kind 는 quiz | reading 만", () => {
  it.each([["모르는 글자 'essay'", "essay"], ["수", 3], ["null", null], ["빈 글자", ""]])(
    "주제의 kind 가 %s 이면 꼴이 틀린 답이다", (_label, kind) => {
      expect(isLearningPathData(javaHistoryPath(kind))).toBe(false);
    },
  );

  it("kind 가 quiz 나 reading 이면 받는다", () => {
    expect(isLearningPathData(javaHistoryPath("quiz"))).toBe(true);
    expect(isLearningPathData(javaHistoryPath("reading"))).toBe(true);
  });
});

describe("꼴의 검증 — read 는 0 이상의 정수", () => {
  it.each([["음수", -1], ["소수", 1.5], ["글자", "2"], ["null", null]])("날의 read 가 %s 이면 꼴이 틀린 답이다", (_label, read) => {
    expect(isLearningHistoryData(historyWithRead(read))).toBe(false);
  });

  it("read 가 0 이면 받는다", () => {
    expect(isLearningHistoryData(historyWithRead(0))).toBe(true);
  });
});

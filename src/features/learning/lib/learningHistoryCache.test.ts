// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { HISTORY_CACHE_KEY, forgetAbsentLearningHistory } from "./learningHistoryCache";

beforeEach(() => { window.localStorage.clear(); });

describe("답을 저장했을 때 쥔 공부 기록", () => {
  it("'기록 없음'이면 버린다", () => {
    window.localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ savedAt: 1, history: null }));
    forgetAbsentLearningHistory();
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).toBeNull();
  });

  it("기록이 있던 사람의 것은 둔다 — 답마다 새 요청이 나가지 않는다", () => {
    const kept = JSON.stringify({ savedAt: 1, history: { progress: "loaded" } });
    window.localStorage.setItem(HISTORY_CACHE_KEY, kept);
    forgetAbsentLearningHistory();
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).toBe(kept);
  });

  it("깨진 값이어도 던지지 않는다", () => {
    window.localStorage.setItem(HISTORY_CACHE_KEY, "{");
    expect(() => forgetAbsentLearningHistory()).not.toThrow();
  });
});

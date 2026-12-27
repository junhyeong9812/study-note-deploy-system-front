/** 쥔 공부 기록(localStorage)의 자리와, 답을 저장했을 때 "기록 없음"만 버리는 일 — 답을 내는 쪽(퀴즈 · 단계 학습)이 `learningHistory.ts` 를 끌어오지 않게 떼어 둔다 */
export const HISTORY_CACHE_KEY = "learning-history";

/** 답이나 예측이 저장됐다 — 쥔 것이 "기록 없음"이면 이제 틀렸으므로 버린다(다음 쪽의 머리띠가 다시 부른다). 여기서는 부르지 않고, 기록이 있던 사람의 쥔 답은 60초의 기한에 맡긴다(답마다 새 요청이 나가지 않게) */
export function forgetAbsentLearningHistory(): void {
  try {
    const stored = JSON.parse(window.localStorage.getItem(HISTORY_CACHE_KEY) ?? "null") as { history?: unknown } | null;
    if (stored !== null && stored.history === null) window.localStorage.removeItem(HISTORY_CACHE_KEY);
  } catch { /* 저장 차단 · 깨진 값 — 쥔 것이 없는 것과 같다 */ }
}

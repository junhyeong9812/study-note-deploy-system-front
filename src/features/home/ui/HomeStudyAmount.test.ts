import { describe, expect, it } from "vitest";
import { gridStep } from "./HomeStudyAmount";

describe("공부량의 눈금", () => {
  it.each([[1, 1], [2, 1], [3, 2], [4, 2], [10, 5], [16, 10], [20, 10], [21, 20], [165, 100], [201, 200]])(
    "가장 많은 날이 %i개면 간격은 %i — 두 칸 안에 든다", (mostAmount, step) => {
      expect(gridStep(mostAmount)).toBe(step);
      expect(step * 2).toBeGreaterThanOrEqual(mostAmount);
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { learningPathsData, networkPathData } from "@/shared/api/fakeLearningBackend.testing";
import { loadLearningPath, loadLearningPaths } from "@/features/learning/lib/learningPaths";
import { loadHomeLearning } from "./homeLearning";

vi.mock("@/shared/api/visitorCookie", () => ({ serverVisitorCookie: async () => "study_visitor=FakeVisitor01" }));
vi.mock("@/features/learning/lib/learningPaths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/learning/lib/learningPaths")>()), loadLearningPaths: vi.fn(), loadLearningPath: vi.fn(),
}));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("홈의 두 호출 — 합쳐 1,500ms 까지만 기다린다", () => {
  it.each([[0, 1500], [900, 600], [1500, 1]])("첫 답에 %ims 를 썼으면 둘째의 기한은 %ims", async (spent, left) => {
    vi.mocked(loadLearningPaths).mockImplementation(async () => { vi.advanceTimersByTime(spent); return learningPathsData(); });
    vi.mocked(loadLearningPath).mockResolvedValue(networkPathData());
    await loadHomeLearning("req-home");
    expect(vi.mocked(loadLearningPaths).mock.lastCall?.[1]).toMatchObject({ timeoutMs: 1500, cookie: "study_visitor=FakeVisitor01" });
    expect(vi.mocked(loadLearningPath).mock.lastCall).toEqual(["cs/network", "req-home", { timeoutMs: left, cookie: "study_visitor=FakeVisitor01" }]);
  });
});

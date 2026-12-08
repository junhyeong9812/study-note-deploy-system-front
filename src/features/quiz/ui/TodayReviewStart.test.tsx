// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import { reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";
import TodayReview from "./TodayReview";

/*
 * 홈의 '오늘 복습할 것'이 새 화면 `/review` 로 잇는다(S4). 정본: 명세(study-note) "조각 4 의 계약"의 front —
 * "홈의 '오늘 복습할 것'은 이 화면으로 잇는다(목록의 수 + '복습 시작')".
 * 어느 목록(`/api/quiz/review` · `/api/review/today`)으로 수를 세는지는 계약에 없다 — 가짜는 두 길 모두 같은 세 문제로 답한다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

/** 세 문제 — 주제마다 둘 · 하나(그래서 "3개"는 주제 줄에서 나오지 않는다) */
const QUIZ_ITEMS = [reviewItem("cs/os/kernel-mode", 1), reviewItem("cs/network/tcp-handshake", 2), reviewItem("cs/os/kernel-mode", 2)];
const TODAY_ITEMS = [reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "ANSWER")];

let quizReply: () => Response;
let todayReply: () => Response;

beforeEach(() => {
  quizReply = () => reviewResponse({ items: QUIZ_ITEMS });
  todayReply = () => backendResponse(200, { success: true, data: reviewTodayData(TODAY_ITEMS) });
  fakeFrontRoutes(async (call) => {
    if (call.url.pathname === "/api/quiz/review") return quizReply();
    if (call.url.pathname === "/api/review/today") return todayReply();
    return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const startLink = () => screen.queryByRole("link", { name: /복습 시작/ });

describe("홈의 '오늘 복습할 것' — /review 로 잇는다", () => {
  it("복습할 것이 있으면 목록의 수(3개)와 '복습 시작'(→ /review)", async () => {
    render(<TodayReview />);
    await waitFor(() => expect(startLink()).not.toBeNull(), { timeout: 5_000 });
    expect(startLink()).toHaveAttribute("href", "/review");
    const region = screen.getByRole("region", { name: "오늘 복습할 것" });
    expect(region).toContainElement(startLink());
    expect(region.textContent).toMatch(/3\s*개/);
  });

  it("복습할 것이 없으면 '복습 시작'이 없다", async () => {
    quizReply = () => reviewResponse({ items: [] });
    todayReply = () => backendResponse(200, { success: true, data: reviewTodayData([]) });
    render(<TodayReview />);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(startLink()).toBeNull();
  });
});

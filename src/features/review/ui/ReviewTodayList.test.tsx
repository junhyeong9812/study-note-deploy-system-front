// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { REVIEW_TRUTHS, reviewItemAt, reviewTodayData, submittedReviewToday } from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "./ReviewTodayView";

/* 오늘의 복습의 왼쪽 목록 · 제목 옆의 번호 칸 · 끝난 뒤의 결과 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/review" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const list = () => screen.getByRole("complementary", { name: "오늘 복습할 것" });
const markOf = (text: string) => text.split(":")[0];

describe("오늘 복습할 것", () => {
  it("칸의 수는 제목 옆의 수와 같고, 풀지 않은 문제의 질문은 목록에 싣지 않는다", () => {
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER"), reviewItemAt("plain", "DONE")])} />);
    expect(screen.getByText("오늘 1 / 3")).toBeVisible();
    expect(screen.getAllByRole("img").map((cell) => cell.getAttribute("aria-label"))).toEqual(["1번 지금", "2번 남음", "3번 맞음"]);
    const rows = within(list()).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute("aria-current", "step");
    expect(rows[1]).toHaveTextContent("tcp-handshake Q2");
    expect(list().textContent).not.toContain(markOf(REVIEW_TRUTHS.self.text));
  });

  it("답을 내 목록의 차례가 바뀌어도 번호는 그대로다", async () => {
    const start = [reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER")];
    fakeFrontRoutes(async (call) => call.url.pathname === "/api/review/give-ups"
      ? backendResponse(200, { success: true, data: submittedReviewToday(reviewTodayData([start[1], reviewItemAt("elements", "DONE", { grade: "WRONG" })])) })
      : backendRejection(404, "unexpected_path"));
    render(<ReviewTodayView initialData={reviewTodayData(start)} />);
    await userEvent.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await userEvent.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    await screen.findByText("오늘 1 / 2");
    expect(screen.getAllByRole("img").map((cell) => cell.getAttribute("aria-label"))).toEqual(["1번 틀림", "2번 남음"]);
  });

  it("다 끝나면 문제마다의 결과를 보이고, 오늘 할 것이 없으면 목록이 없다", () => {
    render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "DONE", { grade: "PARTIAL" })])} />);
    expect(screen.getByRole("list", { name: "오늘의 결과" })).toHaveTextContent("부분");
    cleanup();
    render(<ReviewTodayView initialData={reviewTodayData([])} />);
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByText(/^오늘 \d+ \/ \d+$/)).toBeNull();
  });

  it("목록은 넓은 화면에만 있다 — 좁은 화면은 제목 옆의 칸이 같은 것을 말한다", () => {
    const styles = readFileSync("src/features/review/ui/ReviewTodayView.module.css", "utf8");
    expect(styles).toMatch(/\.list \{ display: none; \}/);
    expect(styles).toMatch(/@media \(min-width: 1200px\) \{[\s\S]*\.list \{[^}]*display: block;/);
  });
});

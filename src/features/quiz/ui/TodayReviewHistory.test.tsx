// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import TodayReview from "./TodayReview";

/*
 * 변천사(`history/`) 갱신 task 02 — front 4(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 홈의 "오늘 복습할 것"에서 주제 링크: `history` 주제는 `/study/<주제>`(위키의 편 화면에는 퀴즈 창이 없다) · `cs` 주제는 지금 그대로 `/wiki/<주제>`.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY_TOPIC = "history/rust/01-소유권";
const CS_TOPIC = "cs/network/tcp-handshake";
const PLAYGROUND_TOPIC = "playground/redis/01-strings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serveReview(items: ReturnType<typeof reviewItem>[]) {
  fakeFrontRoutes(async (call) => (call.url.pathname === "/api/quiz/review"
    ? reviewResponse({ items })
    : backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } })));
}

const reviewRegion = () => screen.findByRole("region", { name: "오늘 복습할 것" });
const decodedHref = (link: HTMLElement) => decodeURI(link.getAttribute("href") ?? "");

describe("오늘 복습할 것 — history 주제의 링크", () => {
  it("history 주제의 링크는 /study/history/rust/01-소유권(단계 학습 화면) — /wiki/ 가 아니다", async () => {
    serveReview([reviewItem(HISTORY_TOPIC, 1), reviewItem(HISTORY_TOPIC, 3)]);
    render(<TodayReview />);
    const region = await reviewRegion();
    const link = within(region).getByRole("link", { name: HISTORY_TOPIC });
    expect(decodedHref(link)).toBe(`/study/${HISTORY_TOPIC}`);
    expect(within(region).getAllByRole("listitem").find((row) => row.contains(link))).toHaveTextContent(/복습할 질문\s*2\s*개/);
  });

  it("cs · playground 주제의 링크는 지금 그대로 /wiki/<주제> — history 와 섞여 있어도", async () => {
    serveReview([reviewItem(CS_TOPIC, 2), reviewItem(HISTORY_TOPIC, 1), reviewItem(PLAYGROUND_TOPIC, 4)]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(within(region).getByRole("link", { name: CS_TOPIC })).toHaveAttribute("href", `/wiki/${CS_TOPIC}`);
    expect(within(region).getByRole("link", { name: PLAYGROUND_TOPIC })).toHaveAttribute("href", `/wiki/${PLAYGROUND_TOPIC}`);
    expect(decodedHref(within(region).getByRole("link", { name: HISTORY_TOPIC }))).toBe(`/study/${HISTORY_TOPIC}`);
    expect(within(region).getByRole("link", { name: /^복습 시작/ })).toHaveAttribute("href", "/review");
  });

  it("history 로 시작하지만 history/ 가 아닌 주제(history-extra/…)는 history 주제가 아니다 — /wiki/", async () => {
    serveReview([reviewItem("history-extra/rust/01-x", 1)]);
    render(<TodayReview />);
    const region = await reviewRegion();
    expect(within(region).getByRole("link", { name: "history-extra/rust/01-x" })).toHaveAttribute("href", "/wiki/history-extra/rust/01-x");
  });
});

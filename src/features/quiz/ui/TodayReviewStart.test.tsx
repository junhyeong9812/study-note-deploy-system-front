// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { reviewItem, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import { reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";
import { forgetReviewTodayCount, shareReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import HeaderReviewLink from "@/features/review/ui/HeaderReviewLink";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import TodayReview from "./TodayReview";

/*
 * 홈의 '오늘 복습할 것'이 새 화면 `/review` 로 잇는다(S4). 정본: 명세(study-note) "조각 4 의 계약"의 front —
 * "홈의 '오늘 복습할 것'은 이 화면으로 잇는다(목록의 수 + '복습 시작')".
 * 단추의 수는 머리띠가 받은 오늘 몫(`/api/review/today` — 하루 상한을 따른다)이다. 목록(`/api/quiz/review`)은 밀린 것까지 모두라 더 많을 수 있다.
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
  forgetReviewTodayCount();
  shareReviewTodayCount(undefined);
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
    render(<><HeaderReviewLink /><TodayReview /></>);
    await waitFor(() => expect(startLink()).toHaveTextContent("오늘"), { timeout: 5_000 });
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

  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const todayOf = (count: number) => () => backendResponse(200, { success: true, data: reviewTodayData(
    Array.from({ length: count }, (_unused, index) => ({ ...TODAY_ITEMS[0], question: `Q${index + 1}` }))) });
  const manyDue = Array.from({ length: 50 }, (_unused, index) => reviewItem("cs/os/kernel-mode", index + 1));

  it("밀린 것이 하루 상한을 넘으면 단추의 수는 머리띠와 같은 오늘 몫이고, 모두 몇인지는 글로 말한다", async () => {
    quizReply = () => reviewResponse({ items: manyDue });
    todayReply = todayOf(20);
    render(<><HeaderReviewLink /><TodayReview /></>);
    await settle();
    expect(startLink()).toHaveTextContent(/^복습 시작 — 오늘 20개$/);
    expect(screen.getByRole("link", { name: "복습 20" })).toBeInTheDocument();
    expect(screen.getByText("밀린 것까지 50개 가운데 오늘 남은 몫은 20개입니다.")).toBeInTheDocument();
  });

  it("오늘 몫을 마쳤으면 목록이 남아도 시작하라고 하지 않는다", async () => {
    quizReply = () => reviewResponse({ items: manyDue });
    todayReply = todayOf(0);
    render(<><HeaderReviewLink /><TodayReview /></>);
    await settle();
    expect(startLink()).toBeNull();
    expect(screen.getByRole("link", { name: "오늘의 복습 보기" })).toHaveAttribute("href", "/review");
  });

  it("오늘 몫을 받지 못했으면 수를 지어내지 않는다", async () => {
    todayReply = () => backendResponse(503, { success: false, error: { code: "backend_unreachable" } });
    render(<><HeaderReviewLink /><TodayReview /></>);
    await settle();
    expect(startLink()).toHaveTextContent(/^복습 시작$/);
  });

  it("기록을 지우면 머리띠의 수가 바로 사라지고, 다시 그려도 쥔 수가 돌아오지 않는다 — 지우기 전에 나간 조회의 답도 쓰지 않는다", async () => {
    const { unmount } = render(<HeaderReviewLink />);
    await settle();
    expect(screen.getByRole("link", { name: "복습 3" })).toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    expect(screen.getByRole("link", { name: "복습" })).toBeInTheDocument();
    unmount();
    // 다시 그림 — 쥔 수가 없어 새로 부르고, 그 답이 오기 전에 또 지운다
    render(<HeaderReviewLink />);
    expect(screen.getByRole("link", { name: "복습" })).toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    expect(screen.getByRole("link", { name: "복습" })).toBeInTheDocument();
  });
});

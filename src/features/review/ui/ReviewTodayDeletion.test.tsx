// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { SUGGESTED_REVIEW, reviewItemAt, reviewTodayData, submittedReviewToday } from "@/features/review/lib/reviewFixtures.testing";
import type { ReviewItem } from "@/features/review/lib/reviewToday";
import { forgetReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import HeaderReviewLink from "./HeaderReviewLink";
import ReviewTodayView from "./ReviewTodayView";

/* 오늘의 복습을 연 채 푸터에서 기록을 지움 — 지금 목록을 한 번 다시 받고, 그 전에 보낸 요청의 응답은 쓰지 않는다 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/review" }));

const elements = reviewItemAt("elements", "ANSWER"), self = reviewItemAt("self", "ANSWER");
const list = (items: ReviewItem[]) => backendResponse(200, { success: true, data: submittedReviewToday(reviewTodayData(items)) });
let calls: BackendCall[];
let today: () => Response | Promise<Response>;
let late: { answer: () => void; reply: () => Response };
const GIVE_UP = "/api/review/give-ups", SUGGESTION = "/api/review/suggestions";
const count = (path: string) => calls.filter((call) => call.url.pathname === path).length;
const deleteRecords = () => act(async () => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
const answerLate = () => act(async () => { late.answer(); });
const cells = () => screen.queryAllByRole("img").map((cell) => cell.getAttribute("aria-label"));

beforeEach(() => {
  forgetReviewTodayCount();
  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  late = { answer, reply: () => backendRejection(500, "internal") };
  ({ calls } = fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/review/today") return today();
    if (call.url.pathname === GIVE_UP && count(GIVE_UP) > 1) return new Promise<Response>(() => {});   // 다시 낸 것은 답이 오지 않는다
    return [GIVE_UP, SUGGESTION].includes(call.url.pathname) ? answered.then(() => late.reply()) : backendRejection(404, "unexpected_path");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** 머리띠와 함께 그리고, 처음 조회가 끝난 뒤 다시 받을 목록을 정한다 */
async function open(items: ReviewItem[], afterDeletion: typeof today) {
  today = () => list(items);
  render(<><HeaderReviewLink /><button type="button">푸터의 단추</button><ReviewTodayView initialData={reviewTodayData(items)} /></>);
  await screen.findByRole("link", { name: `복습 ${items.filter((item) => item.state !== "DONE").length}` });
  today = afterDeletion;
}
async function giveUp() {
  await userEvent.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
  await userEvent.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
}
async function expectEmpty() {
  expect(await screen.findByText("오늘 복습할 것이 없습니다.")).toBeVisible();
  expect(cells()).toEqual([]);
  expect(screen.getByRole("link", { name: "복습" })).toBeVisible();
}

describe("기록을 지우면", () => {
  it("보낸 요청이 없어도 지금 목록을 한 번 다시 받아 옛 칸을 치운다 — 초점은 누르던 곳에 남는다", async () => {
    await open([elements, self], () => list([]));
    screen.getByRole("button", { name: "푸터의 단추" }).focus();
    await deleteRecords();
    await expectEmpty();
    expect(count("/api/review/today")).toBe(2);   // 머리띠의 처음 조회와 다시 받기
    expect(screen.getByRole("button", { name: "푸터의 단추" })).toHaveFocus();
  });

  it.each<[string, () => Response]>([
    ["성공", () => list([self, reviewItemAt("elements", "DONE", { grade: "WRONG" })])],
    ["500", () => backendRejection(500, "internal")],
    ["invalid_request", () => backendRejection(400, "invalid_request")],
    ["409", () => backendRejection(409, "not_in_today")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("그 전에 보낸 요청이 늦게 %s 로 끝나도 새 목록과 알림을 바꾸지 않고 더 부르지 않는다", async (_, reply) => {
    await open([elements, self], () => list([]));
    late.reply = reply;
    await giveUp();
    await deleteRecords();
    await expectEmpty();
    const notice = screen.getByRole("status").textContent;
    await answerLate();
    await expectEmpty();
    expect(screen.getByRole("status")).toHaveTextContent(notice!);
    expect(count("/api/review/today")).toBe(2);
  });

  it("응답이 오지 않아도 단추가 잠긴 채 남지 않고, 늦은 응답이 새로 낸 요청의 잠금을 풀지 않는다", async () => {
    await open([elements], () => list([elements]));
    await giveUp();
    expect(screen.getByRole("button", { name: /^확인/ })).toBeDisabled();
    await deleteRecords();
    await waitFor(() => expect(screen.getByRole("button", { name: /^확인/ })).toBeEnabled());
    expect(document.body).not.toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: /^확인/ }));
    expect(count(GIVE_UP)).toBe(2);
    await answerLate();
    expect(screen.getByRole("button", { name: /^확인/ })).toBeDisabled();
  });

  it("늦게 온 채점 제안은 지운 시도에 얹지 않는다", async () => {
    const waiting = reviewItemAt("elements", "CONFIRM");
    await open([waiting], () => list([waiting]));
    await waitFor(() => expect(count(SUGGESTION)).toBe(1));
    late.reply = () => list([{ ...waiting, suggestion: SUGGESTED_REVIEW }]);
    await deleteRecords();
    await answerLate();
    expect(screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("기록을 지워");   // 쪽 머리의 알림 줄(뒤의 것은 확정 칸의 알림)
    expect(count(SUGGESTION)).toBe(1);
  });

  it("다시 받은 목록에 그 문제가 있으면 쓰던 답이 남는다", async () => {
    await open([elements, self], () => list([self, elements]));
    await userEvent.type(screen.getByRole("textbox", { name: "내 답" }), "쓰던 답");
    await deleteRecords();
    expect(await screen.findByText(/^기록을 지워/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "내 답" })).toHaveValue("쓰던 답");
  });

  it("다시 받지 못하면 지운 기록을 그리지 않고 실패를 알린다 — 떨어진 초점은 그 글로", async () => {
    await open([reviewItemAt("self", "DONE"), elements], () => backendRejection(503, "storage_unavailable"));
    screen.getByRole("textbox", { name: "내 답" }).focus();
    await deleteRecords();
    expect(await screen.findByText(/^오늘의 복습을 불러오지 못했습니다/)).toHaveFocus();
    expect(cells()).toEqual([]);
    expect(count("/api/review/today")).toBe(2);
  });
});

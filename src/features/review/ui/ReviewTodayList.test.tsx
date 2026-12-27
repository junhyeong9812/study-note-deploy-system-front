// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { REVIEW_TRUTHS, reviewItemAt, reviewTodayData, submittedReviewToday } from "@/features/review/lib/reviewFixtures.testing";
import { forgetReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import HeaderReviewLink from "./HeaderReviewLink";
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

describe("기록을 지우기 전에 보낸 요청의 늦은 응답", () => {
  const start = [reviewItemAt("elements", "ANSWER"), reviewItemAt("self", "ANSWER")];
  const beforeDeletion = () => backendResponse(200, { success: true, data: submittedReviewToday(reviewTodayData([start[1], reviewItemAt("elements", "DONE", { grade: "WRONG" })])) });
  const afterDeletion = () => backendResponse(200, { success: true, data: reviewTodayData([]) });
  const deleteRecords = () => act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
  function gate(reply: () => Response) {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    return { reply: () => opened.then(reply), open: () => act(async () => { open(); }) };
  }
  async function giveUp() {
    forgetReviewTodayCount();
    render(<><HeaderReviewLink /><ReviewTodayView initialData={reviewTodayData(start)} /></>);
    await screen.findByRole("link", { name: "복습 2" });
    await userEvent.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await userEvent.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
  }
  const expectNothingLeft = async () => {
    expect(await screen.findByText("오늘 복습할 것이 없습니다.")).toBeVisible();
    expect(screen.queryAllByRole("img")).toEqual([]);
    expect(screen.getByRole("link", { name: "복습" })).toBeVisible();
  };

  it("낸 답 — 지운 기록으로 칸을 칠하거나 머리띠의 수를 되살리지 않고 지금 목록을 다시 받는다", async () => {
    const answer = gate(beforeDeletion);
    let deleted = false;
    fakeFrontRoutes(async (call) => {
      if (call.url.pathname === "/api/review/give-ups") return answer.reply();
      return deleted ? afterDeletion() : backendResponse(200, { success: true, data: reviewTodayData(start) });
    });
    await giveUp();
    deleted = true;
    deleteRecords();
    await answer.open();
    await expectNothingLeft();
  });

  it("다시 받던 목록 — 지우기 전의 것은 버리고 한 번 더 받는다", async () => {
    const list = gate(beforeDeletion);
    let deleted = false, listCalls = 0;
    fakeFrontRoutes(async (call) => {
      if (call.url.pathname === "/api/review/give-ups") return backendRejection(409, "not_in_today");
      listCalls += 1;
      if (deleted) return afterDeletion();
      return listCalls === 1 ? backendResponse(200, { success: true, data: reviewTodayData(start) }) : list.reply();
    });
    await giveUp();
    await vi.waitFor(() => expect(listCalls).toBe(2));
    deleted = true;
    deleteRecords();
    await list.open();
    await expectNothingLeft();
    expect(listCalls).toBe(3);
  });
});

it("응답이 늦게 와도 다른 입력 칸이나 연 대화 상자의 초점을 빼앗지 않는다 — 기다리고 있었으면 결과의 제목으로", async () => {
  const data = submittedReviewToday(reviewTodayData([reviewItemAt("elements", "DONE", { grade: "WRONG" })]));
  for (const place of ["input", "dialog", "none"]) {
    let open = () => {};
    const opened = new Promise<void>((resolve) => { open = resolve; });
    fakeFrontRoutes(() => opened.then(() => backendResponse(200, { success: true, data })));
    render(<>
      {place === "input" && <input aria-label="다른 칸" />}
      {place === "dialog" && <div role="dialog" aria-modal="true"><button type="button" aria-label="다른 칸" /></div>}
      <ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER")])} />
    </>);
    await userEvent.click(screen.getByRole("button", { name: "포기하고 정답 보기" }));
    await userEvent.click(screen.getByRole("button", { name: "확인: 포기하고 정답 보기" }));
    if (place !== "none") screen.getByLabelText("다른 칸").focus();
    await act(async () => { open(); });
    const heading = await screen.findByRole("heading", { name: /^결과/ });
    if (place === "none") expect(heading).toHaveFocus();
    else expect(screen.getByLabelText("다른 칸")).toHaveFocus();
    cleanup();
  }
});

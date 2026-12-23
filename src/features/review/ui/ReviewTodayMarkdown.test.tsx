// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { backendRejection, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import type { ReviewItem } from "@/features/review/lib/reviewToday";
import { giveUpOnlyItemAt, reviewItemAt, reviewTodayData } from "@/features/review/lib/reviewFixtures.testing";
import {
  CODE_QUESTION, HTML_QUESTION, LINK_QUESTION, expectCodeBlock, expectInlineAndList, expectNoRawHtml, expectTopicLink,
} from "@/features/study/lib/questionMarkdown.testing";
import ReviewTodayView from "./ReviewTodayView";

/*
 * 오늘의 복습이 질문 글을 마크다운으로 그린다 — 퀴즈 화면(`QuizPanel`)과 같은 글이 같은 꼴로 보인다.
 * 질문이 서는 칸 다섯(답 · 확정 · 스스로 채점 · 결과 · 포기만)을 모두 본다. 코드 블록이 없는 질문의 화면은 `ReviewToday*.test.tsx` 의 기존 테스트가 지킨다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));

const STEPS: [string, ReviewItem][] = [
  ["답 칸(ANSWER)", reviewItemAt("elements", "ANSWER")],
  ["확정 칸(CONFIRM)", reviewItemAt("elements", "CONFIRM", { suggestion: { manual: true } })],
  ["스스로 채점(GRADE)", reviewItemAt("self", "GRADE")],
  ["결과(DONE)", reviewItemAt("elements", "DONE")],
  ["포기만(give_up_only)", giveUpOnlyItemAt("elements", "CONFIRM")],
];

/** 그 항목의 질문 글만 바꿔 그린 복습 문제의 영역. 끝낸 항목 하나뿐이면 "오늘 복습 끝"이라 결과는 낸 뒤의 화면으로 본다 */
async function renderQuestion(item: ReviewItem, text: string): Promise<HTMLElement> {
  const shown = { ...item, text };
  if (item.state !== "DONE") {
    render(<ReviewTodayView initialData={reviewTodayData([shown])} />);
  } else {
    fakeFrontRoutes(async () => new Response(JSON.stringify({ success: true, data: { ...reviewTodayData([shown]), already: false } }), { status: 200 }));
    render(<ReviewTodayView initialData={reviewTodayData([{ ...reviewItemAt("elements", "ANSWER"), text }])} />);
    screen.getByRole("button", { name: "포기하고 정답 보기" }).click();
    (await screen.findByRole("button", { name: "확인: 포기하고 정답 보기" })).click();
    await screen.findByRole("heading", { name: /^결과/ });
  }
  return screen.getByRole("region", { name: `복습 문제: ${item.topic}` });
}

beforeEach(() => {
  fakeFrontRoutes(async () => backendRejection(404, "unexpected_path"));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each(STEPS)("오늘의 복습의 질문 글 — %s", (_step, item) => {
  it("코드 블록은 <pre><code> 로 그려지고 그 안의 줄바꿈과 들여쓰기가 그대로다", async () => {
    expectCodeBlock(await renderQuestion(item, CODE_QUESTION));
  });

  it("인라인 코드 · 굵은 글씨 · 목록이 그려진다", async () => {
    expectInlineAndList(await renderQuestion(item, CODE_QUESTION));
  });

  it("상대 링크는 그 주제의 글로 풀린다", async () => {
    expectTopicLink(await renderQuestion(item, LINK_QUESTION), item.topic);
  });

  it("날 HTML 은 요소로 그려지지 않고 javascript: 링크도 없다", async () => {
    expectNoRawHtml(await renderQuestion(item, HTML_QUESTION));
  });
});

it("오늘의 복습의 답을 쓰는 동안 질문 글을 다시 그리지 않는다", async () => {
  const scope = await renderQuestion(reviewItemAt("elements", "ANSWER"), LINK_QUESTION);
  const link = screen.getByRole("link", { name: "정리 글" });
  fireEvent.change(screen.getByRole("textbox", { name: "내 답" }), { target: { value: "쓰는 중" } });
  expect(scope.contains(link), "링크 요소가 새로 만들어졌다 — 글자마다 질문을 다시 그린다").toBe(true);
});

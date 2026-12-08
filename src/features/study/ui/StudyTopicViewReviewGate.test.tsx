// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import { PREDICTION_OF_2, STUDY_TOPIC, closedMarksAt, truthOf } from "@/features/study/lib/studyFixtures.testing";
import { reviewGateClearAtStart, reviewGateUnavailableAtStart, reviewLockedAtStart } from "@/features/study/lib/studyReviewGateFixtures.testing";
import StudyTopicView from "./StudyTopicView";

/*
 * 단계 학습 화면의 오늘 복습 잠금(S4). 정본: 명세(study-note) "조각 4 의 계약"의 front 와 "고침 1" 의 10:
 * - `review_gate.pending > 0` 이면 REVIEW_LOCKED 절 자리에 "오늘 복습 N개를 먼저" + `/review` 링크 — 예측 칸 · 읽기 전 질문 · 제목은 없다.
 * - `review_gate.unavailable` 이면 막지 않는다(예측 칸이 그대로).
 * - 예측이 409 `review_pending` 을 받아도 쓰던 예측 글을 지킨다(화면에 남는다) · 복습으로 가는 길을 보인다.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
type Reply = (call: BackendCall) => Response | Promise<Response>;
const replies: Record<string, Reply> = {};
let calls: BackendCall[];
const ok = (data: StudyTopicData) => backendResponse(200, { success: true, data });

beforeEach(() => {
  for (const key of Object.keys(replies)) delete replies[key];
  replies["/api/study/topic"] = () => ok(reviewLockedAtStart(1));
  replies["/api/study/predictions"] = () => backendRejection(409, "review_pending");
  ({ calls } = fakeFrontRoutes(async (call) => {
    const reply = replies[call.url.pathname];
    if (reply) return reply(call);
    switch (call.url.pathname) {
      case "/api/owner": return backendResponse(200, { success: true, data: { owner: false } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const renderStudyView = (data: StudyTopicData) => render(<StudyTopicView topic={STUDY_TOPIC} initialData={data} />);
const wholeText = () => document.body.textContent ?? "";
const reviewLinks = () => screen.queryAllByRole("link").filter((link) => link.getAttribute("href") === "/review");
const predictionBox = () => screen.queryByRole("textbox", { name: "내 예측" });

describe("단계 학습 — 오늘 복습이 남으면 새 절 자리에 복습으로 가는 길", () => {
  it("REVIEW_LOCKED 절(절 2) 자리에 '오늘 복습 2개를 먼저'와 /review 링크가 있다", () => {
    renderStudyView(reviewLockedAtStart(2));
    const region = screen.getByRole("region", { name: /^절 2$/ });
    expect(region.textContent).toMatch(/오늘 복습\s*2\s*개를 먼저/);
    const link = within(region).getAllByRole("link").find((candidate) => candidate.getAttribute("href") === "/review");
    expect(link, "절 2 자리에 /review 링크가 없다").toBeDefined();
  });

  it("잠긴 절에는 예측 칸 · 읽기 전 질문 · 제목 · 글이 없다", () => {
    renderStudyView(reviewLockedAtStart(2));
    expect(screen.getByRole("region", { name: /^절 2$/ }), "빈 화면에서 거저 통과하지 않게").toBeInTheDocument();
    expect(predictionBox()).toBeNull();
    expect(screen.queryByRole("button", { name: "예측 내기" })).toBeNull();
    for (const mark of [...closedMarksAt("start"), truthOf(2).preReadingQuestion!.split(":")[0]]) expect(wholeText(), mark).not.toContain(mark);
  });

  it("오늘 복습이 없으면(pending 0) 예측 칸이 서고 복습 안내가 없다", () => {
    renderStudyView(reviewGateClearAtStart());
    expect(predictionBox()).toBeInTheDocument();
    expect(wholeText()).not.toMatch(/오늘 복습\s*\d+\s*개를 먼저/);
    expect(reviewLinks()).toEqual([]);
  });

  it("review_gate.unavailable 이면 막지 않는다 — 예측 칸이 서고 복습 안내가 없다", () => {
    renderStudyView(reviewGateUnavailableAtStart());
    expect(predictionBox()).toBeInTheDocument();
    expect(wholeText()).not.toMatch(/오늘 복습\s*\d*\s*개를 먼저/);
    expect(reviewLinks()).toEqual([]);
  });
});

describe("단계 학습 — 예측이 409 review_pending 이면", () => {
  it("쓰던 예측 글이 화면에 남고 /review 로 가는 링크가 보인다", async () => {
    const user = userEvent.setup();
    renderStudyView(reviewGateClearAtStart());
    await user.click(predictionBox()!);
    await user.paste(PREDICTION_OF_2);
    await user.click(screen.getByRole("button", { name: "예측 내기" }));
    await waitFor(() => expect(calls.filter((call) => call.url.pathname === "/api/study/predictions")).toHaveLength(1), WAIT);
    await waitFor(() => expect(reviewLinks().length).toBeGreaterThan(0), WAIT);
    const kept = screen.queryAllByRole("textbox").some((box) => (box as HTMLTextAreaElement).value === PREDICTION_OF_2) || wholeText().includes(PREDICTION_OF_2);
    expect(kept, "쓰던 예측 글이 사라졌다").toBe(true);
  });
});

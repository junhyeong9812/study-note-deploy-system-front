// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import Header from "./Header";

/* 설계 5.3 머리띠 ③ — logged_in: true 면 GitHub 이름을 그린다. 공부 기록이 있는지는 조건이 아니다 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const history = (progress: string, visitorLabel: string | null) => backendResponse(200, {
  success: true, data: { progress, today: "2026-12-06", visitor_label: visitorLabel, current_path: null, days: [] },
});

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});
afterEach(() => { cleanup(); announceAccount(undefined); vi.unstubAllGlobals(); window.localStorage.clear(); });

describe("로그인했으면 공부 기록이 없어도 머리띠에 GitHub 이름이 있다", () => {
  it.each([
    ["기록이 아직 없음(none)", () => history("none", "a1b2c3")],
    ["기록을 읽지 못함(unavailable)", () => history("unavailable", null)],
    ["공부 기록의 조회가 503", () => backendRejection(503, "storage_unavailable")],
  ])("%s", async (_label, historyAnswer) => {
    fakeFrontRoutes((call) => {
      if (call.url.pathname === "/api/account/me") return accountReply({ available: true, logged_in: true, login: "octocat" });
      if (call.url.pathname === "/api/learning/history") return historyAnswer();
      return backendRejection(404, "not_found");
    });
    render(<Header />);
    await act(async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
    expect(screen.getByRole("banner")).toHaveTextContent("octocat");
    // 이름을 누르면 로그아웃에 닿는다 — 보일 기록이 없으니 "기록" 탭은 없다
    await userEvent.setup().click(screen.getByRole("button", { name: "사용자 정보 열기" }));
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeEnabled();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["경로", "나"]);
  });
});

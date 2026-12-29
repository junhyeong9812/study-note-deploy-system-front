// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  DAILY_LINK, DAILY_NOW, LINK, OVERDUE_TEXT, button, pass, press, record, settle, startFakeScreen, statusReads, stopFakeScreen, type FakeScreen,
} from "@/app/account/gitRecordContract.testing";
import Header from "./Header";
import SiteFooter from "./SiteFooter";

/* "나" 탭의 한 줄 — 이틀 넘게 저장되지 않은 연결 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const LAST_SAVE = "마지막 저장: 2026-12-26 21:00";

let fake: FakeScreen;
beforeEach(() => { fake = startFakeScreen(DAILY_NOW); });
afterEach(stopFakeScreen);

async function meTabText(link: Record<string, unknown>): Promise<string> {
  fake.record = record(link);
  render(<><Header /><SiteFooter /></>);
  await settle();
  await press(button("사용자 정보 열기"));
  return (screen.getByRole("tabpanel").textContent ?? "").replace(/\s+/g, " ");
}

describe("'나' 탭의 이틀 넘게", () => {
  it.each([null, "github_unavailable"])("마지막 저장 앞에 말한다(까닭 %s)", async (reason) => {
    expect(await meTabText({ ...DAILY_LINK, overdue: true, reason })).toContain(`${OVERDUE_TEXT} ${LAST_SAVE}`);
  });

  it("멈춘 연결은 멈췄다는 말이 앞선다", async () => {
    const text = await meTabText({ ...DAILY_LINK, overdue: true, state: "stopped", reason: "branch_protected", next_auto_save_at: null });
    expect(text).toMatch(/저장이 멈췄습니다\..*마지막 저장: 2026-12-26 21:00/);
    expect(text).not.toMatch(/이틀 넘게.*저장이 멈췄습니다/);
  });

  it("저장 중에는 저장하는 중이라고만 한다", async () => {
    const text = await meTabText({ ...DAILY_LINK, overdue: true, saving: true, next_auto_save_at: null });
    expect(text).toMatch(/저장(하는)? 중/);
    expect(text).not.toContain("이틀 넘게");
  });

  it.each<[string, Record<string, unknown>]>([
    ["거짓", DAILY_LINK], ["두 칸이 없음", LINK], ["두 칸의 꼴이 틀림", { ...DAILY_LINK, overdue: "true", next_auto_save_at: 7 }],
  ])("이틀을 넘었다고 받지 않았으면 마지막 저장만 보인다: %s", async (_label, link) => {
    const text = await meTabText(link);
    expect(text).toContain(LAST_SAVE);
    expect(text).not.toContain("이틀 넘게");
  });

  it("탭을 열 때 한 번만 묻는다", async () => {
    await meTabText({ ...DAILY_LINK, overdue: true, next_auto_save_at: "2026-12-29T03:00:05Z" });
    await pass(60_000);
    expect(statusReads(fake)).toBe(1);
  });
});

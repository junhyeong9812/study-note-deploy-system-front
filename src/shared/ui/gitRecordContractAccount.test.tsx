// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { accountReply } from "@/shared/api/fakeBackend.testing";
import {
  ANONYMOUS, LINK, OFF, button, newTexts, press, record, settle, shownTexts, startFakeScreen, statusReads, stopFakeScreen, unreachable, type FakeScreen,
} from "@/app/account/gitRecordContract.testing";
import Header from "./Header";
import SiteFooter from "./SiteFooter";

/* 깃 저장이 있는 "나" 탭과, 탈퇴 · "내 기록 지우기"의 확인이 말해야 하는 것 — 로그인하지 않은 방문자에게는 아무것도 바뀌지 않는다 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const PAGE_LINK = 'a[href="/account/git-record"]';
const GIT_WORDS = /깃|git-record|study-record|올라간 파일|올린 파일/;

let fake: FakeScreen;
beforeEach(() => { fake = startFakeScreen(); });
afterEach(stopFakeScreen);

async function openHeader() {
  render(<><Header /><SiteFooter /></>);
  await settle();
}
async function openMeTab(): Promise<HTMLElement> {
  await openHeader();
  await press(button("사용자 정보 열기"));
  return screen.getByRole("tabpanel");
}
const requests = () => fake.calls.map((call) => `${call.method} ${call.url.pathname}`).sort();
const textOf = (element: HTMLElement) => (element.textContent ?? "").replace(/\s+/g, " ");

describe("'나' 탭", () => {
  it("꺼져 있으면 링크도 글도 없다", async () => {
    fake.record = OFF;
    const panel = await openMeTab();
    expect(textOf(panel)).toContain("octocat");
    expect(panel.querySelector(PAGE_LINK)).toBeNull();
    expect(textOf(panel)).not.toMatch(/깃 저장|마지막 저장/);
  });

  it("켜져 있고 연결이 없으면 쪽의 링크만 있다", async () => {
    const panel = await openMeTab();
    expect(panel.querySelectorAll(PAGE_LINK)).toHaveLength(1);
    expect(textOf(panel)).not.toMatch(/마지막 저장/);
  });

  it("연결돼 있으면 마지막 저장의 상태가 함께 보이고, 성공과 멈춤이 다르다", async () => {
    const unlinkedTexts = shownTexts(await openMeTab());
    cleanup();
    fake.record = record(LINK);
    const linkedPanel = await openMeTab();
    expect(linkedPanel.querySelectorAll(PAGE_LINK)).toHaveLength(1);
    const succeededText = newTexts(unlinkedTexts, linkedPanel);
    expect(succeededText).toMatch(/저장/);
    cleanup();
    fake.record = record({ ...LINK, state: "stopped", reason: "became_public" });
    const stoppedPanel = await openMeTab();
    const stoppedText = newTexts(unlinkedTexts, stoppedPanel);
    expect(stoppedText).not.toBe("");
    expect(stoppedText).not.toBe(succeededText);
    expect(textOf(stoppedPanel)).not.toContain("became_public");
  });

  it("상태를 받지 못해도 로그아웃과 탈퇴는 그대로이고 저장되었다고 말하지 않는다", async () => {
    fake.record = unreachable;
    const panel = await openMeTab();
    expect(button("로그아웃")).toBeEnabled();
    expect(button("탈퇴")).toBeEnabled();
    expect(textOf(panel)).not.toMatch(/저장(했|됐|되었)습니다/);
  });
});

describe("로그인하지 않은 방문자", () => {
  it.each([["로그인 전", ANONYMOUS], ["로그인 기능이 꺼짐", { available: false, logged_in: false, login: null }]])(
    "%s — '나' 탭을 열어도 요청은 지금의 셋뿐이고 깃 저장의 글이 없다", async (_label, account) => {
      fake.account = () => accountReply(account);
      const panel = await openMeTab();
      expect(requests()).toEqual(["GET /api/account/me", "GET /api/learning/history", "GET /api/review/today"]);
      expect(statusReads(fake)).toBe(0);
      expect(document.querySelector(PAGE_LINK)).toBeNull();
      expect(textOf(panel)).not.toMatch(GIT_WORDS);
    });

  it("'내 기록 지우기'의 확인은 지금 글 그대로다", async () => {
    fake.account = () => accountReply(ANONYMOUS);
    await openHeader();
    await press(button("내 기록 지우기"));
    expect(textOf(screen.getByRole("group", { name: "내 기록 지우기 확인" })))
      .toBe("퀴즈 기록 3개, 읽음 기록 2개와 문서 질문 대화 이력을 지웁니다. 되돌릴 수 없습니다.모두 지우기그만두기");
  });
});

describe("지우기 앞의 확인", () => {
  const FILES_REMAIN = /파일[^.]{0,60}남|남[^.]{0,30}파일/;

  it("탈퇴 — 깃에 올라간 파일은 남는다", async () => {
    await openMeTab();
    await press(button("탈퇴"));
    expect(textOf(screen.getByRole("group", { name: "탈퇴 확인" }))).toMatch(FILES_REMAIN);
  });

  it("로그인한 '내 기록 지우기' — 깃에 올라간 파일도 연결도 남는다", async () => {
    await openHeader();
    await press(button("내 기록 지우기"));
    const text = textOf(screen.getByRole("group", { name: "내 기록 지우기 확인" }));
    expect(text).toMatch(FILES_REMAIN);
    expect(text).toMatch(/연결[^.]{0,40}(남|그대로|끊기지 않|유지)/);
  });
});

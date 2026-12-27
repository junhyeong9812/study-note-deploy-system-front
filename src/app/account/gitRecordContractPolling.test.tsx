// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { accountReply } from "@/shared/api/fakeBackend.testing";
import {
  ANONYMOUS, LINK, button, content, contentText, edgeError, hasButton, openPage, pass, press, record, rejected, startFakeScreen, statusReads, stopFakeScreen,
  unreachable, type Answer, type FakeScreen,
} from "./gitRecordContract.testing";

/* 저장 중의 되묻기 — 3초마다 묻고, 끝남 · 떠남 · 숨은 탭 · 연달아 3번의 실패에서 멈춘다 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/git-record",
  useSearchParams: () => new URLSearchParams(),
}));

const SAVING = record({ ...LINK, saving: true });
const SAVED = record({ ...LINK, last_success_at: "2026-12-27T03:00:00Z" });
const LONG_MS = 30_000;

let fake: FakeScreen;
beforeEach(() => { fake = startFakeScreen(); fake.record = SAVING; });
afterEach(stopFakeScreen);

async function readsDuring(milliseconds: number): Promise<number> {
  const before = statusReads(fake);
  await pass(milliseconds);
  return statusReads(fake) - before;
}
async function setTab(state: "visible" | "hidden") {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  vi.spyOn(document, "hidden", "get").mockReturnValue(state === "hidden");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
}

describe("저장 중의 되묻기", () => {
  it("3초가 되기 전에는 묻지 않고, 3초마다 한 번 묻는다", async () => {
    await openPage();
    expect(await readsDuring(2_900)).toBe(0);
    expect(await readsDuring(100)).toBe(1);
    expect(await readsDuring(9_000)).toBe(3);
  });

  it("저장이 끝나면 그 결과를 보이고 그만 묻는다", async () => {
    await openPage();
    fake.record = SAVED;
    await pass(3_000);
    expect(contentText()).toMatch(/12\D{1,3}27/);
    expect(button("지금 저장")).toBeEnabled();
    expect(await readsDuring(LONG_MS)).toBe(0);
  });

  it("도중에 멈춤으로 끝나도 까닭을 보이고 그만 묻는다", async () => {
    await openPage();
    fake.record = record({ ...LINK, state: "stopped", reason: "branch_protected" });
    await pass(3_000);
    expect(contentText()).toMatch(/보호|규칙|서명/);
    expect(await readsDuring(LONG_MS)).toBe(0);
  });

  it("저장 중이 아니면 처음부터 되묻지 않는다", async () => {
    fake.record = record(LINK);
    await openPage();
    expect(await readsDuring(LONG_MS)).toBe(0);
  });

  it.each([["지금 저장", LINK], ["연결", null]] as const)("'%s'을 눌러 시작된 저장도 되묻는다", async (name, link) => {
    fake.record = record(link);
    await openPage();
    if (name === "연결") await press(button("연결 확인"));
    fake.record = SAVING;
    await press(button(name));
    expect(await readsDuring(6_000)).toBeGreaterThanOrEqual(1);
    fake.record = SAVED;
    await pass(3_000);
    expect(await readsDuring(LONG_MS)).toBe(0);
  });

  it("쪽을 떠나면 그만 묻는다", async () => {
    const { unmount } = await openPage();
    await pass(3_000);
    unmount();
    expect(await readsDuring(LONG_MS)).toBe(0);
  });

  it("숨은 탭에서는 묻지 않고, 다시 보이면 이어 묻는다", async () => {
    await openPage();
    await setTab("hidden");
    expect(await readsDuring(LONG_MS)).toBe(0);
    await setTab("visible");
    expect(await readsDuring(3_000)).toBeGreaterThanOrEqual(1);
  });

  it("묻는 사이 로그아웃되었으면 로그인으로 가는 길을 보이고 그만 묻는다", async () => {
    await openPage();
    fake.account = () => accountReply(ANONYMOUS);
    fake.record = rejected(401, "login_required");
    await pass(3_000);
    expect(content().querySelector('a[href^="/api/account/login"]')).not.toBeNull();
    expect(await readsDuring(LONG_MS)).toBe(0);
  });
});

describe("되묻기의 실패", () => {
  it.each<[string, Answer]>([["닿지 못함", unreachable], ["503", rejected(503, "storage_unavailable")], ["엣지의 오류 화면", edgeError]])(
    "연달아 3번 받지 못하면 멈추고, '다시 확인'을 누르면 다시 묻는다: %s", async (_label, answer) => {
      await openPage();
      fake.record = answer;
      expect(await readsDuring(6_000)).toBe(2);
      expect(hasButton("다시 확인")).toBe(false);
      expect(await readsDuring(LONG_MS)).toBe(1);
      fake.record = SAVING;
      const before = statusReads(fake);
      await press(button("다시 확인"));
      expect(statusReads(fake) - before).toBe(1);
      expect(await readsDuring(3_000)).toBe(1);
    });

  it("사이에 한 번 받으면 처음부터 센다", async () => {
    await openPage();
    for (const answer of [unreachable, unreachable, SAVING, unreachable, unreachable, SAVING]) {
      fake.record = answer;
      expect(await readsDuring(3_000)).toBe(1);
    }
    expect(hasButton("다시 확인")).toBe(false);
  });

  it("멈춘 뒤에도 저장이 끝났다거나 실패했다고 말하지 않는다", async () => {
    await openPage();
    fake.record = unreachable;
    await pass(LONG_MS);
    expect(hasButton("다시 확인")).toBe(true);
    expect(contentText()).not.toMatch(/저장하지 못했습니다|저장(했|됐|되었)습니다/);
  });
});

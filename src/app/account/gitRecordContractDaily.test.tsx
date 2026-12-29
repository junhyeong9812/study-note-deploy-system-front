// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, within } from "@testing-library/react";
import {
  DAILY_LINK, DAILY_NOW, DAILY_UPLOAD_NOTICE, LINK, NEXT_AUTO_SAVE_TEXT, OVERDUE_TEXT, REPOSITORY, button, compact, content, contentText, hasButton, openPage,
  pass, press, record, startFakeScreen, statusReads, stopFakeScreen, succeeded, type FakeScreen,
} from "./gitRecordContract.testing";

/* 하루 한 번 저장의 쪽 — 다음 자동 저장 · 이틀 넘게 · 스스로 다시 하는 까닭과 사용자가 해야 하는 까닭 · 연결 앞의 안내 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/git-record",
  useSearchParams: () => new URLSearchParams(),
}));

const AUTO_RETRY = "자동으로 다시 저장합니다. 바로 하려면 '지금 저장'을 눌러 주세요.";
const RESUMES = "저장되면 하루 한 번 저장도 다시 이어집니다.";
const SAVE_AGAIN = "잠시 뒤 '지금 저장'을 다시 눌러 주세요.";
const TEN_MINUTES_MS = 10 * 60_000;

/** 저절로 다시 하는 까닭 — 낱말 · 바뀌지 않는 앞 문장 · 자동 저장이 없는 backend 에서 쓰는 뒤 문장 */
const RETRIED: [string, string, string][] = [
  ["github_unavailable", "GitHub 에서 답을 받지 못해 저장하지 못했습니다.", SAVE_AGAIN],
  ["rate_limited", "GitHub 이 정한 요청 수를 넘어 저장하지 못했습니다.", "한 시간쯤 뒤 '지금 저장'을 다시 눌러 주세요."],
  ["content_unavailable", "사이트가 노트를 읽지 못해 저장하지 못했습니다.", SAVE_AGAIN],
  ["storage_unavailable", "사이트가 학습 기록을 읽거나 쓰지 못해 저장하지 못했습니다.", SAVE_AGAIN],
  ["internal", "사이트 쪽 문제로 저장하지 못했습니다.", SAVE_AGAIN],
  ["branch_moved", "저장하는 동안 저장소에 다른 커밋이 올라와 저장하지 못했습니다.", SAVE_AGAIN],
  ["timed_out", "시간이 너무 오래 걸려 저장을 끝내지 못했습니다.", SAVE_AGAIN],
  ["interrupted", "저장하는 도중에 끊겨 끝났는지 확인하지 못했습니다.", SAVE_AGAIN],
  ["rejected", "GitHub 이 저장을 거절했습니다.", "저장소의 설정을 확인한 뒤 '지금 저장'을 다시 눌러 주세요."],
];
const MISCONFIGURED_WITHOUT_AUTO = "사이트 쪽의 GitHub 설정이 잘못되어 저장하지 못했습니다. 사이트에서 고칠 때까지는 저장되지 않습니다.";
/** 고치고 저장하면 자동 저장이 이어지는 멈춘 까닭과 지금의 글 */
const RESUMABLE: [string, string][] = [
  ["branch_protected", "저장소의 기본 브랜치에 바로 쓸 수 없게 되어 있습니다(브랜치 보호나 서명 규칙). 규칙을 바꾼 뒤 '지금 저장'을 눌러 주세요."],
  ["path_conflict", "저장소의 study-record 자리에 이름이 겹치는 다른 것이 있어 쓰지 못했습니다. 그것을 옮기거나 지운 뒤 '지금 저장'을 눌러 주세요."],
  ["became_public", "비공개로 연결한 저장소가 공개로 바뀌어 더 올리지 않습니다. 이미 올린 답과 그 이력은 누구나 볼 수 있습니다. 저장소를 비공개로 되돌린 뒤 '지금 저장'을 누르거나, 공개로 두려면 다시 연결해 주세요."],
];
const STOP_REASONS = [...RESUMABLE.map(([reason]) => reason), "installation_gone", "repository_gone", "permission_missing", "too_large", "tree_too_large"];
const ALL_REASONS = [...RETRIED.map(([reason]) => reason), "app_misconfigured", ...STOP_REASONS, "brand_new_word"];

/** 두 칸을 주지 않는 옛 backend · 저장 중이 아닌데 다음 시각이 없는 답 */
const WITHOUT_AUTO: [string, Record<string, unknown>][] = [["두 칸이 없음", LINK], ["다음 시각이 null", { ...DAILY_LINK, next_auto_save_at: null }]];

let fake: FakeScreen;
beforeEach(() => { fake = startFakeScreen(DAILY_NOW); });
afterEach(stopFakeScreen);

async function openWith(link: Record<string, unknown>) {
  fake.record = record(link);
  await openPage();
}
/** 연결된 화면의 하나뿐인 알림 */
const alertText = () => compact(within(content()).getByRole("alert").textContent);
const alerts = () => within(content()).queryAllByRole("alert");
/** 목록에서 그 이름의 줄의 값 — 줄이 없으면 null */
function fact(name: string): string | null {
  const term = within(content()).queryAllByRole("term").find((candidate) => candidate.textContent?.trim() === name);
  if (term === undefined) return null;
  return (term.nextElementSibling?.textContent ?? "").replace(/\s+/g, " ").trim();
}
function expectLinkedScreen() {
  expect(contentText()).toContain(LINK.repository_name);
  expect(fact("마지막 저장")).toBe("2026-12-26 21:00 (한국 시간)");
  expect(button("지금 저장")).toBeEnabled();
  expect(button("연결 끊기")).toBeEnabled();
  expect(hasButton("다시 확인")).toBe(false);
}

describe("다음 자동 저장", () => {
  it("앞날이면 그 시각을 한국 시간으로 적는다", async () => {
    await openWith(DAILY_LINK);
    expect(fact("다음 자동 저장")).toBe(NEXT_AUTO_SAVE_TEXT);
    expectLinkedScreen();
  });

  it.each([["1분 뒤", "2026-12-29T03:01:00Z", "2026-12-29 12:01 (한국 시간)"], ["1분 앞", "2026-12-29T02:59:00Z", "곧 합니다"], ["사흘 앞", "2026-12-26T20:00:00Z", "곧 합니다"]])(
    "앞날과 지난 시각을 가른다: %s", async (_label, time, text) => {
      await openWith({ ...DAILY_LINK, next_auto_save_at: time });
      expect(fact("다음 자동 저장")).toBe(text);
    });

  it.each<[string, Record<string, unknown>]>([
    ...WITHOUT_AUTO,
    ["멈춤", { ...DAILY_LINK, state: "stopped", reason: "branch_protected", next_auto_save_at: null }],
    ["저장 중", { ...DAILY_LINK, saving: true, next_auto_save_at: null }],
  ])("시각이 없으면 줄도 없다: %s", async (_label, link) => {
    await openWith(link);
    expect(fact("마지막 저장")).not.toBeNull();
    expect(contentText()).not.toMatch(/다음 자동 저장|곧 합니다|1970|Invalid|NaN|null|undefined/);
  });

  it("저장이 끝나면 다음 시각이 나타난다", async () => {
    await openWith({ ...DAILY_LINK, saving: true, next_auto_save_at: null });
    fake.record = record({ ...DAILY_LINK, last_success_at: DAILY_NOW });
    await pass(3_000);
    expect(fact("다음 자동 저장")).toBe(NEXT_AUTO_SAVE_TEXT);
  });
});

describe("이틀 넘게 저장되지 않음", () => {
  it("까닭이 없으면 그것만 알린다", async () => {
    await openWith({ ...DAILY_LINK, overdue: true });
    expect(alertText()).toBe(compact(OVERDUE_TEXT));
  });

  it.each([
    ["linked", "github_unavailable", /답을받지못해/], ["linked", "app_misconfigured", /설정이잘못/], ["linked", "brand_new_word", /저장하지못했습니다/],
    ["stopped", "branch_protected", /브랜치보호/], ["stopped", "became_public", /공개로바뀌어/], ["stopped", "installation_gone", /설치가지워/],
  ])("까닭이 있으면 그 앞에, 한 알림으로 읽힌다: %s · %s", async (state, reason, meaning) => {
    await openWith({ ...DAILY_LINK, overdue: true, state, reason, next_auto_save_at: state === "linked" ? DAILY_LINK.next_auto_save_at : null });
    expect(alertText().startsWith(compact(OVERDUE_TEXT))).toBe(true);
    expect(alertText().slice(compact(OVERDUE_TEXT).length)).toMatch(meaning);
    expect(contentText().split("이틀 넘게")).toHaveLength(2);
  });

  it.each([null, "github_unavailable"])("저장 중에는 말하지 않는다(까닭 %s)", async (reason) => {
    await openWith({ ...DAILY_LINK, overdue: true, saving: true, reason, next_auto_save_at: null });
    expect(contentText()).toMatch(/저장(하는)? 중/);
    expect(contentText()).not.toContain("이틀 넘게");
    expect(alerts()).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([["거짓", DAILY_LINK], ["칸이 없음", LINK]])(
    "마지막 저장이 오래되었어도 화면이 스스로 셈하지 않는다: %s", async (_label, link) => {
      await openWith({ ...link, last_success_at: "2026-12-01T12:00:00Z" });
      expect(contentText()).toContain("2026-12-01 21:00");
      expect(contentText()).not.toContain("이틀 넘게");
      expect(alerts()).toEqual([]);
    });
});

describe("까닭의 글", () => {
  it.each(RETRIED)("%s — 연결이 살아 있으면 앞 문장은 그대로 두고 자동으로 다시 한다고 말한다", async (reason, happened) => {
    await openWith({ ...DAILY_LINK, reason });
    expect(alertText()).toBe(compact(happened + AUTO_RETRY));
  });

  it("다시 할 때가 이미 지났어도(곧 합니다) 자동으로 다시 한다고 말한다", async () => {
    await openWith({ ...DAILY_LINK, reason: "github_unavailable", next_auto_save_at: "2026-12-29T02:59:00Z" });
    expect(alertText()).toContain(compact(AUTO_RETRY));
  });

  it("app_misconfigured — 사이트가 고치면 이어진다고 하고 누르라고 하지 않는다", async () => {
    await openWith({ ...DAILY_LINK, reason: "app_misconfigured" });
    expect(alertText()).toMatch(/설정/);
    expect(alertText()).toContain(compact("사이트에서 고치면 자동으로 다시 저장합니다."));
    expect(alertText()).not.toMatch(/눌러|누르/);
    expect(alertText()).not.toContain(compact("사이트에서 고칠 때까지는 저장되지 않습니다."));
  });

  it.each(WITHOUT_AUTO.flatMap(([label, link]) => [
    ...RETRIED.map(([reason, happened, todo]) => [reason, label, link, happened + todo] as const),
    ["app_misconfigured", label, link, MISCONFIGURED_WITHOUT_AUTO] as const,
  ]))("%s — 연결은 살아 있어도 %s이면 지금의 글을 쓴다", async (reason, _label, link, text) => {
    await openWith({ ...link, reason });
    expect(alertText()).toBe(compact(text));
  });

  it("rejected 로 멈췄으면 설정을 확인하고 누르라고 한다", async () => {
    await openWith({ ...DAILY_LINK, state: "stopped", reason: "rejected", next_auto_save_at: null });
    expect(alertText()).toMatch(/거절/);
    expect(alertText()).toContain(compact("저장소의 설정을 확인한 뒤 '지금 저장'을 눌러 주세요."));
  });

  it.each(RESUMABLE)("%s — 지금의 글에 저장되면 자동 저장도 이어진다고 더한다", async (reason, text) => {
    await openWith({ ...DAILY_LINK, state: "stopped", reason, next_auto_save_at: null });
    expect(alertText()).toBe(compact(text + RESUMES));
  });

  // 멈춘 연결에 시각이 실려 와도 상태가 먼저다
  const STOPPED: [string, Record<string, unknown>][] = [...WITHOUT_AUTO, ["다음 시각이 있음", DAILY_LINK]];
  it.each(STOPPED.flatMap(([label, link]) => ALL_REASONS.map((reason) => [reason, label, link] as const)))(
    "%s — 멈춘 연결에는 자동으로 다시 한다고 말하지 않는다: %s", async (reason, _label, link) => {
      await openWith({ ...link, state: "stopped", reason });
      expect(alertText()).not.toBe("");
      expect(contentText()).not.toMatch(/자동으로 다시/);
      expect(contentText()).not.toContain(reason);
    });

  it.each(STOP_REASONS)("%s — 사용자가 풀어야 하는 까닭이면 연결이 살아 있다고 와도 자동으로 다시 한다고 말하지 않는다", async (reason) => {
    await openWith({ ...DAILY_LINK, reason });
    expect(alertText()).not.toBe("");
    expect(contentText()).not.toMatch(/자동으로 다시/);
  });

  it.each(["github_unavailable", "app_misconfigured"])("%s — 저장 중에는 까닭을 그리지 않는다", async (reason) => {
    await openWith({ ...DAILY_LINK, saving: true, reason, next_auto_save_at: null });
    expect(alerts()).toEqual([]);
    expect(contentText()).not.toMatch(/자동으로 다시|저장하지 못했습니다/);
  });
});

describe("꼴이 틀린 두 칸", () => {
  const WRONG_OVERDUE: [unknown][] = [["true"], [1], [null], [{}], [[true]]];
  const WRONG_TIME: [unknown][] = [["내일"], [""], [1_798_000_000_000], [true], [{}], [["2026-12-29T20:00:00Z"]]];

  it.each(WRONG_OVERDUE)("overdue 가 %j 이면 거짓으로 읽고 나머지는 그대로 그린다", async (overdue) => {
    await openWith({ ...DAILY_LINK, overdue });
    expectLinkedScreen();
    expect(contentText()).not.toContain("이틀 넘게");
    expect(fact("다음 자동 저장")).toBe(NEXT_AUTO_SAVE_TEXT);
  });

  it.each(WRONG_TIME)("next_auto_save_at 이 %j 이면 없는 것으로 읽고 나머지는 그대로 그린다", async (time) => {
    await openWith({ ...DAILY_LINK, overdue: true, reason: "github_unavailable", next_auto_save_at: time });
    expectLinkedScreen();
    expect(contentText()).not.toMatch(/다음 자동 저장|곧 합니다|자동으로 다시/);
    expect(alertText()).toBe(compact(OVERDUE_TEXT + RETRIED[0][1] + RETRIED[0][2]));
  });

  it.each([["없음", {}], ["틀림", { overdue: "yes", next_auto_save_at: 7 }]])("'지금 저장'의 답에서 두 칸이 %s 이어도 저장 중이 된다", async (_label, fields) => {
    await openWith(DAILY_LINK);
    fake.save = succeeded({ link: { ...LINK, saving: true, ...fields } }, 202);
    const reads = statusReads(fake);
    await press(button("지금 저장"));
    expect(contentText()).toMatch(/저장(하는)? 중/);
    expect(statusReads(fake)).toBe(reads);
  });
});

describe("연결 앞의 안내", () => {
  it("연결하면 하루에 한 번 자동으로 저장한다고 말하고, 눌러야만 저장된다는 옛 글은 없다", async () => {
    await openPage();
    expect(compact(contentText())).toContain(compact("연결하면 한 번 저장하고, 그 뒤에는 하루에 한 번(새벽 5시 무렵) 자동으로 저장합니다. '지금 저장'으로 바로 저장할 수도 있습니다."));
    expect(compact(contentText())).not.toContain(compact("그 뒤에는 '지금 저장'을 눌러 저장합니다"));
  });

  it.each<[string, unknown]>([["처음 연결", null], ["공개로 바뀐 뒤 다시 연결", { ...DAILY_LINK, state: "stopped", reason: "became_public", next_auto_save_at: null }]])(
    "공개 저장소를 확인하는 자리에서 새 답도 자동으로 올라간다고 알린다: %s", async (_label, link) => {
      fake.record = record(link);
      fake.check = succeeded({ repository: { ...REPOSITORY, private: false } });
      await openPage();
      await press(button("연결 확인"));
      const confirmation = within(content()).getByRole("checkbox", { name: /공개 저장소/ }).closest<HTMLElement>('[role="group"]');
      expect(compact(confirmation?.textContent)).toContain(compact(DAILY_UPLOAD_NOTICE));
    });
});

describe("되묻지 않음", () => {
  it.each<[string, Record<string, unknown>]>([
    ["앞날", DAILY_LINK], ["곧 때가 됨", { ...DAILY_LINK, next_auto_save_at: "2026-12-29T03:00:05Z" }], ["이미 지남", { ...DAILY_LINK, next_auto_save_at: "2026-12-29T02:59:00Z" }],
    ["이틀 넘게", { ...DAILY_LINK, overdue: true, reason: "github_unavailable" }], ["멈춤", { ...DAILY_LINK, state: "stopped", reason: "too_large", next_auto_save_at: null }],
  ])("자동 저장이 도는지 보려고 묻지 않는다: %s", async (_label, link) => {
    await openWith(link);
    const sent = fake.calls.length;
    expect(statusReads(fake)).toBe(1);
    await pass(TEN_MINUTES_MS);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await pass(3_000);
    expect(fake.calls).toHaveLength(sent);
    expect(contentText()).toContain(LINK.repository_name);
  });

  it("저장 중의 되묻기는 그대로 3초마다 한 번이고, 끝나면 그친다", async () => {
    await openWith({ ...DAILY_LINK, overdue: true, saving: true, next_auto_save_at: null });
    await pass(9_000);
    expect(statusReads(fake)).toBe(4);
    fake.record = record({ ...DAILY_LINK, reason: "github_unavailable" });
    await pass(3_000);
    expect(alertText()).toContain(compact(AUTO_RETRY));
    await pass(TEN_MINUTES_MS);
    expect(statusReads(fake)).toBe(5);
  });
});

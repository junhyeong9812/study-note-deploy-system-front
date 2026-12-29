/** 테스트 전용 — 깃 저장 화면을 계약의 응답으로만 움직이는 가짜 front 와, 보이는 글 · 역할로만 화면을 읽는 도우미.
 *  시계(setTimeout · setInterval)는 가짜다: 되묻기가 시험이 넘긴 만큼만 돈다. 그래서 user-event 대신 fireEvent 를 쓴다(user-event 는 가짜 시계에서 멈춘다) */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { expect, vi } from "vitest";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";

const PAGE = join(dirname(fileURLToPath(import.meta.url)), "git-record/page.tsx");

export const GIT_RECORD = "/api/account/git-record";
export const INSTALL_URL = "https://github.com/apps/study-note-record/installations/new";
export const SETTINGS_URL = "https://github.com/settings/installations/7001";
export const REPOSITORY = { id: 4242, name: "octocat/my-study", private: true, fork: false };
export const LINK_ID = "6f1c2b1e-3a52-4c1b-9b57-0d6a4e8f7a21";
export const LINK = {
  link_id: LINK_ID, repository_name: "octocat/my-study", private: true, state: "linked", reason: null as string | null, saving: false,
  last_success_at: "2026-12-26T12:00:00Z" as string | null, last_attempt_at: "2026-12-26T12:00:00Z" as string | null,
  next_manual_save_at: null as string | null, settings_url: SETTINGS_URL as unknown,
};
export const MEMBER = { available: true, logged_in: true, login: "octocat" };
export const ANONYMOUS = { available: true, logged_in: false, login: null };

export type Answer = () => Response | Promise<Response>;
export const succeeded = (data: unknown, status = 200): Answer => () => backendResponse(status, { success: true, data });
export const rejected = (status: number, code: string): Answer => () => backendRejection(status, code);
export const unreachable: Answer = () => { throw new TypeError("fetch failed"); };
export const edgeError: Answer = () => new Response("<html>502</html>", { status: 502 });
export const record = (link: unknown, changes: Record<string, unknown> = {}): Answer =>
  succeeded({ available: true, install_url: INSTALL_URL, link, ...changes });
export const OFF = succeeded({ available: false, install_url: null, link: null });

export interface FakeScreen { calls: BackendCall[]; account: Answer; record: Answer; check: Answer; link: Answer; save: Answer; unlink: Answer }

/** 가짜 front — 답은 시험이 도중에 갈아 끼운다. `now` 를 주면 지금의 시각도 그때부터 가짜로 흐른다(앞날과 지난 시각을 가르는 화면) */
export function startFakeScreen(now?: string): FakeScreen {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", ...(now === undefined ? [] : ["Date" as const])], now: now === undefined ? undefined : new Date(now) });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  const fake: FakeScreen = {
    calls: [], account: () => accountReply(MEMBER), record: record(null),
    check: succeeded({ repository: REPOSITORY }), link: succeeded({ link: { ...LINK, saving: true } }),
    save: succeeded({ link: { ...LINK, saving: true } }, 202), unlink: succeeded({ unlinked: true }),
  };
  fake.calls = fakeFrontRoutes((call) => {
    switch (`${call.method} ${call.url.pathname}`) {
      case "GET /api/account/me": return fake.account();
      case "GET /api/learning/history":
        return succeeded({ progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3", current_path: null, days: [] })();
      case "GET /api/quiz/my-records": return succeeded({ quiz_attempts: 3, reading_marks: 2, chat_history: true })();
      case `GET ${GIT_RECORD}`: return fake.record();
      case `POST ${GIT_RECORD}/check`: return fake.check();
      case `POST ${GIT_RECORD}/link`: return fake.link();
      case `POST ${GIT_RECORD}/save`: return fake.save();
      case `POST ${GIT_RECORD}/unlink`: return fake.unlink();
      default: return backendRejection(404, "not_found");
    }
  }).calls;
  return fake;
}

export function stopFakeScreen(): void {
  cleanup();
  announceAccount(undefined);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
}

/** 이미 온 답이 화면에 닿을 때까지 — setImmediate 는 진짜 시계 그대로다 */
export async function settle(): Promise<void> {
  await act(async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
}

/** 가짜 시계를 넘긴다 — 답을 받은 뒤 다음 물음을 거는 구현도 돌게 1초(끝수는 마지막에)씩 */
export async function pass(milliseconds: number): Promise<void> {
  for (let left = milliseconds; left > 0; left -= 1000) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 1000)); });
    await settle();
  }
}

export async function loadPage() {
  expect(existsSync(PAGE), "깃 저장의 쪽이 없다").toBe(true);
  return import(/* @vite-ignore */ PAGE);
}

export async function openPage(query: Record<string, string> = {}) {
  const { default: GitRecordPage } = await loadPage();
  const view = render(await GitRecordPage({ params: Promise.resolve({}), searchParams: Promise.resolve(query) }));
  await settle();
  return view;
}

/** 쪽의 본문 — 머리띠의 글과 링크가 섞이지 않게 */
export const content = (): HTMLElement => screen.queryByRole("main") ?? document.body;
export const contentText = (): string => (content().textContent ?? "").replace(/\s+/g, " ");

/** 글자를 바로 품은 요소마다의 글 — 두 화면을 견줘 새로 보인 글만 고른다(늘 있는 안내에 같은 낱말이 있어도 속지 않게) */
export function shownTexts(scope: HTMLElement = content()): Set<string> {
  const texts = [...scope.querySelectorAll("*")]
    .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
    .map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim());
  return new Set(texts);
}
export const newTexts = (before: Set<string>, scope?: HTMLElement): string =>
  [...shownTexts(scope)].filter((text) => !before.has(text)).join(" / ");

export const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
export const hasButton = (name: string | RegExp) => screen.queryAllByRole("button", { name }).length > 0;

export async function press(target: HTMLElement): Promise<void> {
  fireEvent.click(target);
  await settle();
}

export const callsTo = (fake: FakeScreen, action: string) => fake.calls.filter((call) => call.method === "POST" && call.url.pathname === `${GIT_RECORD}/${action}`);
export const statusReads = (fake: FakeScreen) => fake.calls.filter((call) => call.method === "GET" && call.url.pathname === GIT_RECORD).length;

/** "연결 끊기"의 둘째 걸음 — 이름은 계약에 없다: 새로 생긴, 그만두기가 아닌 "끊" 단추 */
export function unlinkConfirmation(first: HTMLElement): HTMLElement {
  const candidates = screen.getAllByRole<HTMLButtonElement>("button", { name: /끊/ })
    .filter((candidate) => !candidate.disabled && !/그만|취소|않/.test(candidate.textContent ?? ""));
  const confirmation = candidates.find((candidate) => candidate !== first) ?? candidates[0];
  expect(confirmation, "끊기를 확인하는 단추가 없다").toBeDefined();
  return confirmation;
}

/** 자동 저장의 시험이 함께 쓰는 때 — 2026-12-29 12:00(한국 시간). `LINK` 의 마지막 저장은 이때 이미 이틀을 넘었다: 화면이 스스로 셈하면 드러난다 */
export const DAILY_NOW = "2026-12-29T03:00:00Z";
/** 이튿날 05:00(한국 시간) — UTC 로는 날이 다르다 */
export const NEXT_AUTO_SAVE = "2026-12-29T20:00:00Z";
export const NEXT_AUTO_SAVE_TEXT = "2026-12-30 05:00 (한국 시간)";
export const DAILY_LINK = { ...LINK, overdue: false as unknown, next_auto_save_at: NEXT_AUTO_SAVE as unknown };
export const OVERDUE_TEXT = "이틀 넘게 저장되지 않았습니다.";
/** 공개 확인의 자리와 안내 쪽이 함께 적는 글 */
export const DAILY_UPLOAD_NOTICE = "연결해 두면 새로 쓴 답도 하루에 한 번 자동으로 올라갑니다. 연결을 끊으면 멈춥니다.";

/** 공백을 모두 뺀 글 — 문장을 어느 요소로 나누었는지에 기대지 않고 글만 견준다 */
export const compact = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, "");

/** 답이 오지 않은 채 멈춘 요청 — `answer` 를 부르면 온다 */
export function pending(): { answer: (response: Response) => void; reply: Answer } {
  let resolveAnswer: (response: Response) => void = () => {};
  const promise = new Promise<Response>((resolve) => { resolveAnswer = resolve; });
  return { answer: (response) => resolveAnswer(response), reply: () => promise };
}

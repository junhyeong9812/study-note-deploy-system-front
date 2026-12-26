// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import { CONFIRMATION_BEFORE_LOGIN, DIALOG_BEFORE_LOGIN, FOOTER_BEFORE_LOGIN, HEADER_BEFORE_LOGIN, domLines } from "./beforeLoginDom.testing";
import Header from "./Header";
import SiteFooter from "./SiteFooter";

/* 가입 신청과 탈퇴의 화면 — 신청을 받는 때와 받지 않는 때의 "나" 탭, 두 걸음의 탈퇴, 실패했을 때 남는 것 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY = {
  progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3", days: [],
  current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
};
const OFF = { available: false, logged_in: false, login: null };
const ANONYMOUS = { available: true, logged_in: false, login: null };
const MEMBER = { available: true, logged_in: true, login: "octocat" };
const USER_BUTTON = "사용자 정보 열기";
const LOGIN_NAME = "GitHub 로 로그인";
const SIGNUP_NAME = "GitHub 로 로그인 · 가입 신청";
const NOTICE_LINK = 'a[href="/account/data-notice"]';
const HISTORY_CACHE_KEY = "learning-history";

const succeeded = (data: unknown) => backendResponse(200, { success: true, data });
let account: Record<string, unknown>;
let withdrawAnswer: () => Response | Promise<Response>;
let calls: BackendCall[];

beforeEach(() => {
  account = ANONYMOUS;
  withdrawAnswer = () => succeeded({ withdrawn: true });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/account/me": return succeeded(account);
      case "/api/account/withdraw": return withdrawAnswer();
      case "/api/learning/history": return succeeded(HISTORY);
      case "/api/quiz/my-records": return succeeded({ quiz_attempts: 3, reading_marks: 2, chat_history: true });
      default: return backendRejection(404, "not_found");
    }
  }));
});
afterEach(() => {
  cleanup();
  announceAccount(undefined);
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const withdrawals = () => calls.filter((call) => call.url.pathname === "/api/account/withdraw");

async function settle(): Promise<void> {
  await act(async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
}

async function openMeTab(answer: Record<string, unknown>): Promise<UserEvent> {
  account = answer;
  const user = userEvent.setup();
  render(<Header />);
  await settle();
  await user.click(screen.getByRole("button", { name: USER_BUTTON }));
  return user;
}
const panel = () => screen.getByRole("tabpanel");

/** 화면을 새로 여는 길을 모두 적는다 — jsdom 은 쪽을 옮기지 못한다 */
function watchNavigation(): string[] {
  const opened: string[] = [];
  const here = "http://front.test/";
  vi.stubGlobal("location", {
    origin: "http://front.test", pathname: "/", search: "", hash: "",
    get href() { return here; },
    set href(address: string) { opened.push(address); },
    reload: () => { opened.push(here); },
    assign: (address: string | URL) => { opened.push(String(address)); },
    replace: (address: string | URL) => { opened.push(String(address)); },
  });
  return opened;
}

describe("로그인 전의 '나' 탭 — 신청을 받는 때", () => {
  it("단추가 'GitHub 로 로그인 · 가입 신청'이고 승인 뒤에 쓸 수 있다고 말한다 · 가는 곳은 지금의 로그인과 같다", async () => {
    await openMeTab({ ...ANONYMOUS, applications_open: true });
    expect(within(panel()).getByRole("link", { name: SIGNUP_NAME })).toHaveAttribute("href", "/api/account/login?return_to=%2F");
    expect(panel()).toHaveTextContent(/승인/);
    expect(within(panel()).queryByRole("link", { name: LOGIN_NAME })).toBeNull();
  });

  it("합쳐짐과 저장하는 것의 글은 그대로 있고, 저장하는 정보의 안내로 이어진다", async () => {
    await openMeTab({ ...ANONYMOUS, applications_open: true });
    expect(panel()).toHaveTextContent("이 브라우저의 퀴즈 · 학습 기록이 계정으로 합쳐집니다. 두 기기에서 같은 단계를 공부했다면 더 최근 것이 남습니다.");
    expect(panel().querySelectorAll(NOTICE_LINK)).toHaveLength(1);
  });

  it("신청하지 않은 방문자의 '내 기록 지우기'는 그대로다", async () => {
    account = { ...ANONYMOUS, applications_open: true };
    const user = userEvent.setup();
    render(<SiteFooter visitNotice />);
    await settle();
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    expect(domLines(await screen.findByRole("group", { name: "내 기록 지우기 확인" }))).toEqual(CONFIRMATION_BEFORE_LOGIN);
  });
});

describe("로그인 전의 '나' 탭 — 신청을 받지 않는 때", () => {
  const CLOSED: [string, Record<string, unknown>][] = [
    ["거짓", { ...ANONYMOUS, applications_open: false }],
    ["칸이 없음(옛 backend)", ANONYMOUS],
    ["글자 \"true\"", { ...ANONYMOUS, applications_open: "true" }],
    ["수 1", { ...ANONYMOUS, applications_open: 1 }],
    ["null", { ...ANONYMOUS, applications_open: null }],
    ["객체", { ...ANONYMOUS, applications_open: {} }],
  ];

  it.each(CLOSED)("지금 글 그대로 — 로그인 단추가 있고 가입 신청과 승인을 말하지 않는다: %s", async (_label, answer) => {
    await openMeTab(answer);
    expect(panel()).toHaveTextContent(
      "GitHub 로 로그인하면 이 브라우저의 퀴즈 · 학습 기록이 계정으로 합쳐집니다. 두 기기에서 같은 단계를 공부했다면 더 최근 것이 남습니다.");
    expect(panel()).toHaveTextContent(
      "로그인하면 GitHub 계정의 번호와 이름, 처음과 마지막 로그인 시각을 저장합니다. 이것들은 '내 기록 지우기'로 지워지지 않습니다.");
    expect(within(panel()).getByRole("link", { name: LOGIN_NAME })).toHaveAttribute("href", "/api/account/login?return_to=%2F");
    expect(panel()).not.toHaveTextContent(/가입 신청|승인/);
  });

  it.each(CLOSED)("'나' 탭의 링크는 로그인 하나 그대로이고, 저장하는 정보의 안내로 가는 길은 푸터에 있다: %s", async (_label, answer) => {
    account = answer;
    const user = userEvent.setup();
    render(<><Header /><SiteFooter visitNotice /></>);
    await settle();
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    expect(within(panel()).getAllByRole("link").map((link) => link.textContent)).toEqual([LOGIN_NAME]);
    expect(screen.getByRole("contentinfo").querySelectorAll(NOTICE_LINK)).toHaveLength(1);
  });

  it("로그인하지 않았으면 탈퇴가 없다", async () => {
    await openMeTab({ ...ANONYMOUS, applications_open: true });
    expect(screen.queryByRole("button", { name: /탈퇴/ })).toBeNull();
  });
});

it("로그인 기능이 꺼졌으면 applications_open 이 참이어도 로그인이 없던 때와 글자까지 같다", async () => {
  account = { ...OFF, applications_open: true };
  const user = userEvent.setup();
  render(<><Header /><SiteFooter visitNotice /></>);
  await settle();
  expect(domLines(screen.getByRole("banner"))).toEqual(HEADER_BEFORE_LOGIN);
  expect(domLines(screen.getByRole("contentinfo"))).toEqual(FOOTER_BEFORE_LOGIN);
  await user.click(screen.getByRole("button", { name: USER_BUTTON }));
  expect(domLines(screen.getByRole("dialog"))).toEqual(DIALOG_BEFORE_LOGIN);
});

describe("로그인한 '나' 탭의 탈퇴", () => {
  const openMember = () => openMeTab({ ...MEMBER, applications_open: true });

  /** 첫 걸음 — "탈퇴"를 누르고, 두 번째 걸음의 단추를 돌려준다. 그 단추의 이름은 정해져 있지 않아 새로 나타난 것에서 고른다(같은 요소의 글만 바뀌었을 수도 있다) */
  async function pressFirst(user: UserEvent): Promise<HTMLElement> {
    const before = screen.getAllByRole("button");
    const first = within(panel()).getByRole("button", { name: /탈퇴/ });
    await user.click(first);
    await settle();
    const appeared = screen.getAllByRole("button").filter((button) => !before.includes(button) && /탈퇴|지우/.test(button.textContent ?? ""));
    const second = appeared.at(-1) ?? first;
    expect(second, "두 번째 걸음의 단추가 화면에 없다").toBeInTheDocument();
    return second;
  }

  it("저장하는 정보의 안내로 이어지고 로그아웃도 그대로 있다", async () => {
    await openMember();
    expect(panel().querySelectorAll(NOTICE_LINK)).toHaveLength(1);
    expect(within(panel()).getByRole("button", { name: "로그아웃" })).toBeEnabled();
  });

  it("첫 걸음은 보내지 않고, 지워지는 것(계정 · 모든 기기의 학습 기록)과 되돌릴 수 없음을 말한다", async () => {
    const user = await openMember();
    await pressFirst(user);
    expect(withdrawals()).toHaveLength(0);
    const text = screen.getByRole("dialog", { name: "공부 기록" }).textContent ?? "";
    expect(text).toContain("계정");
    expect(text).toMatch(/모든 기기/);
    expect(text).toMatch(/학습 기록/);
    expect(text).toMatch(/되돌릴 수 없/);
  });

  it("첫 걸음 뒤 닫았다 열면 처음부터 다시 묻는다", async () => {
    const user = await openMember();
    await pressFirst(user);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    await user.click(within(panel()).getByRole("button", { name: /탈퇴/ }));
    await settle();
    expect(withdrawals()).toHaveLength(0);
  });

  it("두 번째 걸음에 확인의 몸을 한 번 보내고, 끝나면 쥔 공부 기록을 버리고 이 사이트의 쪽을 새로 연다", async () => {
    const user = await openMember();
    const opened = watchNavigation();
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).not.toBeNull();
    await user.click(await pressFirst(user));
    await settle();
    expect(withdrawals()).toHaveLength(1);
    const [sent] = withdrawals();
    expect([sent.method, sent.headers.get("content-type"), JSON.parse(sent.body)]).toEqual(["POST", "application/json", { confirm: "withdraw", login: "octocat" }]);
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).toBeNull();
    expect(opened).toHaveLength(1);
    expect(new URL(opened[0], "http://front.test").origin).toBe("http://front.test");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("답을 기다리는 동안 다시 눌러도 한 번만 보낸다", async () => {
    let answer: (response: Response) => void = () => undefined;
    withdrawAnswer = () => new Promise((resolve) => { answer = resolve; });
    const user = await openMember();
    const opened = watchNavigation();
    const second = await pressFirst(user);
    await user.click(second);
    if (second.isConnected) await user.click(second);
    await settle();
    expect(withdrawals()).toHaveLength(1);
    expect(opened).toEqual([]);
    await act(async () => { answer(succeeded({ withdrawn: true })); });
    await settle();
    expect(opened).toHaveLength(1);
  });

  it.each([
    ["401 login_required", () => backendRejection(401, "login_required"), false],
    ["403 cross_site_request", () => backendRejection(403, "cross_site_request"), true],
    ["404(옛 backend)", () => backendResponse(404, { status: 404, error: "Not Found", path: "/api/account/withdraw" }), true],
    ["503 storage_unavailable", () => backendRejection(503, "storage_unavailable"), true],
    ["503 backend_unreachable", () => backendRejection(503, "backend_unreachable"), false],
    ["엣지의 502(HTML)", () => new Response("<html>502</html>", { status: 502 }), false],
    ["끊김", () => { throw new TypeError("fetch failed"); }, false],
  ])("실패하면 알리고, 쪽을 새로 열거나 스스로 다시 보내지 않는다 · 쥔 기록은 이미 지워졌을 수 있을 때만 버린다: %s", async (_label, answer, keepsHistory) => {
    withdrawAnswer = answer;
    const user = await openMember();
    const opened = watchNavigation();
    await user.click(await pressFirst(user));
    await settle();
    expect(withdrawals()).toHaveLength(1);
    expect(screen.getByRole("alert")).not.toBeEmptyDOMElement();
    expect(opened).toEqual([]);
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY) !== null).toBe(keepsHistory);
    const again = screen.getAllByRole("button", { name: /탈퇴/ });
    expect(again.some((button) => !button.hasAttribute("disabled")), "다시 누를 단추").toBe(true);
  });
});

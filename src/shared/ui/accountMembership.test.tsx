// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { WITHDRAWAL_STEP_TIMEOUT_MS, announceAccount, refreshAccount } from "@/shared/lib/account";
import { announceLearningHistoryChanged } from "@/features/learning/lib/learningHistory";
import Header from "./Header";

/* "나" 탭의 가입 신청 문구와 탈퇴 — 신청을 받을 때만 글이 바뀌고, 탈퇴는 확인을 거쳐 한 번만 보내며 실패는 화면에 보인다 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY = { progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3", current_path: null, days: [] };
const MEMBER = { available: true, logged_in: true, login: "octocat" };
const ANONYMOUS = { available: true, logged_in: false, login: null };
const LOGIN_BUTTON = "GitHub 로 로그인";
const APPLY_BUTTON = "GitHub 로 로그인 · 가입 신청";
const CONFIRMATION = "탈퇴 확인";
const CONFIRM_BUTTON = "탈퇴하고 모두 지우기";

type Answer = () => Response | Promise<Response>;
let accountAnswer: Answer;
let withdrawAnswer: Answer;
let historyAnswer: Answer;
let gitRecordAnswer: Answer;
let calls: BackendCall[];

beforeEach(() => {
  historyAnswer = () => backendResponse(200, { success: true, data: HISTORY });
  withdrawAnswer = () => backendResponse(200, { success: true, data: { withdrawn: true } });
  gitRecordAnswer = () => backendResponse(200, { success: true, data: { available: false, install_url: null, link: null } });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/account/me": return accountAnswer();
      case "/api/account/withdraw": return withdrawAnswer();
      case "/api/account/git-record": return gitRecordAnswer();
      case "/api/learning/history": return historyAnswer();
      default: return backendRejection(404, "not_found");
    }
  }));
});
afterEach(() => { cleanup(); announceAccount(undefined); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); });

async function settle(): Promise<void> {
  await act(async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
}
async function openMeTab() {
  const user = userEvent.setup();
  render(<Header />);
  await settle();
  await user.click(screen.getByRole("button", { name: "사용자 정보 열기" }));
  return { user, panel: screen.getByRole("tabpanel") };
}
const withdrawals = () => calls.filter((call) => call.url.pathname === "/api/account/withdraw");

describe("로그인 전의 '나' 탭", () => {
  it("신청을 받는 중이면 단추가 가입 신청이고, 승인 뒤에 쓸 수 있음 · 저장되는 것 · 안내 쪽을 보인다", async () => {
    accountAnswer = () => accountReply({ ...ANONYMOUS, applications_open: true });
    const { user, panel } = await openMeTab();
    expect(within(panel).getByRole("link", { name: APPLY_BUTTON })).toHaveAttribute("href", "/api/account/login?return_to=%2F");
    expect(panel).toHaveTextContent("승인된 뒤에 쓸 수 있고, 대기가 다 찼으면 신청을 받지 못할 수 있습니다. 신청만 해도 GitHub 계정의 번호와 이름이 저장됩니다.");
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute("title", expect.stringContaining("가입을 신청"));
    const notice = within(panel).getByRole("link", { name: "저장하는 정보와 지우는 법" });
    expect(notice).toHaveAttribute("href", "/account/data-notice");
    notice.addEventListener("click", (event) => event.preventDefault());
    await user.click(notice);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([["거짓", false], ["없음(옛 backend)", undefined], ["참이 아닌 값", "true"], ["null", null]])(
    "applications_open 이 %s 이면 지금 글 그대로", async (_label, applicationsOpen) => {
      accountAnswer = () => accountReply({ ...ANONYMOUS, applications_open: applicationsOpen });
      const { panel } = await openMeTab();
      expect(within(panel).getByRole("link")).toHaveAccessibleName(LOGIN_BUTTON);
      expect(document.body).not.toHaveTextContent("신청");
      expect(document.querySelector('[title*="신청"]')).toBeNull();
    });
});

describe("'나' 탭의 깃 저장", () => {
  const LINK_NAME = "GitHub 저장소에 기록 저장";
  const LINK = {
    link_id: "11111111-1111-4111-8111-111111111111", repository_name: "octocat/study", private: true, state: "linked", reason: null, saving: false,
    last_success_at: "2026-12-25T20:00:00Z", last_attempt_at: null, next_manual_save_at: null, settings_url: null,
  };
  const on = (link: unknown): Answer => () => backendResponse(200, { success: true, data: { available: true, install_url: null, link } });
  const asked = () => calls.filter((call) => call.url.pathname === "/api/account/git-record");
  beforeEach(() => { accountAnswer = () => accountReply(MEMBER); });

  it.each<[string, Answer, string]>([
    ["연결 없음", on(null), LINK_NAME],
    ["저장됨", on(LINK), `${LINK_NAME} · 마지막 저장: 2026-12-26 05:00`],
    ["저장 중", on({ ...LINK, saving: true }), `${LINK_NAME} · 저장하는 중입니다.`],
    ["실패", on({ ...LINK, reason: "rate_limited", last_success_at: null }), `${LINK_NAME} · 저장하지 못했습니다. 아직 저장한 적이 없습니다.`],
    ["멈춤", on({ ...LINK, state: "stopped", reason: "became_public" }), `${LINK_NAME} · 저장이 멈췄습니다. 마지막 저장: 2026-12-26 05:00`],
    ["이틀 넘음", on({ ...LINK, overdue: true }), `${LINK_NAME} · 이틀 넘게 저장되지 않았습니다. 마지막 저장: 2026-12-26 05:00`],
    ["이틀 넘은 실패", on({ ...LINK, reason: "rate_limited", overdue: true }), `${LINK_NAME} · 이틀 넘게 저장되지 않았습니다. 마지막 저장: 2026-12-26 05:00`],
    ["이틀 넘은 멈춤", on({ ...LINK, state: "stopped", reason: "became_public", overdue: true }), `${LINK_NAME} · 저장이 멈췄습니다. 이틀 넘게 저장되지 않았습니다. 마지막 저장: 2026-12-26 05:00`],
    ["이틀 넘어 저장 중", on({ ...LINK, saving: true, overdue: true }), `${LINK_NAME} · 저장하는 중입니다.`],
  ])("켜져 있으면 링크와 마지막 저장의 상태 한 줄: %s", async (_label, answer, text) => {
    gitRecordAnswer = answer;
    const { panel } = await openMeTab();
    await settle();
    const link = within(panel).getByRole("link", { name: LINK_NAME });
    expect(link).toHaveAttribute("href", "/account/git-record");
    expect(link.parentElement?.textContent).toBe(text);
    expect(asked()).toHaveLength(1);
  });

  it.each<[string, Answer]>([
    ["꺼짐", () => backendResponse(200, { success: true, data: { available: false, install_url: null, link: null } })],
    ["옛 backend", () => backendRejection(404, "not_found")],
    ["로그아웃됨", () => backendRejection(401, "login_required")],
    ["상태를 받지 못함", () => backendRejection(503, "backend_unreachable")],
  ])("쓸 수 없으면 아무것도 보이지 않는다: %s", async (_label, answer) => {
    gitRecordAnswer = answer;
    const { panel } = await openMeTab();
    await settle();
    expect(asked()).toHaveLength(1);
    expect(panel).not.toHaveTextContent(LINK_NAME);
  });

  it("로그인하지 않은 방문자에게는 묻지 않는다", async () => {
    accountAnswer = () => accountReply(ANONYMOUS);
    const { panel } = await openMeTab();
    await settle();
    expect(asked()).toEqual([]);
    expect(panel).not.toHaveTextContent(LINK_NAME);
  });
});

describe("탈퇴", () => {
  let reload: ReturnType<typeof vi.fn<() => void>>;
  beforeEach(() => { accountAnswer = () => accountReply(MEMBER); });

  async function openConfirmation() {
    const opened = await openMeTab();
    reload = vi.fn<() => void>();
    vi.stubGlobal("location", { origin: "http://front.test", href: "http://front.test/", pathname: "/", search: "", hash: "", reload });
    await opened.user.click(screen.getByRole("button", { name: "탈퇴" }));
    return opened;
  }

  it("누르면 지워질 것과 되돌릴 수 없음을 보이고 아직 보내지 않는다 — 그만두면 초점이 단추로 돌아온다", async () => {
    const { user, panel } = await openConfirmation();
    const confirmation = screen.getByRole("group", { name: CONFIRMATION });
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveTextContent("GitHub octocat 계정과 모든 기기의 학습 기록(퀴즈 · 쓴 답 · 채점 · 읽음 표시)을 지우고");
    expect(confirmation).toHaveTextContent("되돌릴 수 없습니다.");
    expect(confirmation).toHaveTextContent("가입 신청을 받지 않는 때에는 다시 쓸 수 없습니다.");
    expect(confirmation).toHaveTextContent("올라간 파일은 그 저장소에 그대로 남습니다.");
    expect(within(confirmation).getByRole("link", { name: "GitHub 설정 (새 탭)" })).toHaveAttribute("href", "https://github.com/settings/installations");
    expect(within(panel).getByRole("link", { name: "저장하는 정보와 지우는 법" })).toHaveAttribute("href", "/account/data-notice");
    await user.click(within(confirmation).getByRole("button", { name: "그만두기" }));
    expect(screen.queryByRole("group", { name: CONFIRMATION })).toBeNull();
    expect(screen.getByRole("button", { name: "탈퇴" })).toHaveFocus();
    expect(withdrawals()).toEqual([]);
  });

  it("확인하면 확인 값을 JSON 으로 한 번 보내고, 끝나면 쥔 공부 기록을 버리고 새로 읽는다", async () => {
    let answer: (response: Response) => void = () => {};
    withdrawAnswer = () => new Promise<Response>((resolve) => { answer = resolve; });
    const { user } = await openConfirmation();
    expect(window.localStorage.length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("button", { name: CONFIRM_BUTTON })).toBeDisabled();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    expect(reload).not.toHaveBeenCalled();
    answer(backendResponse(200, { success: true, data: { withdrawn: true } }));
    await settle();
    expect(withdrawals().map((call) => [call.method, call.headers.get("content-type"), call.body])).toEqual(
      [["POST", "application/json", '{"confirm":"withdraw","login":"octocat"}']]);
    expect(window.localStorage.length).toBe(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("보내는 동안 Esc · 바깥 누름 · 닫기 · 다른 탭 · 링크로 떠날 수 없고, 실패하면 글이 보이고 다시 떠날 수 있다", async () => {
    let answer: (response: Response) => void = () => {};
    withdrawAnswer = () => new Promise<Response>((resolve) => { answer = resolve; });
    const { user } = await openConfirmation();
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(screen.getByRole("group", { name: CONFIRMATION })).toHaveFocus();
    await user.keyboard("{Escape}");
    await user.click(dialog.parentElement!);
    await user.click(screen.getByRole("button", { name: "닫기" }));
    await user.click(screen.getByRole("tab", { name: "경로" }));
    for (const link of within(dialog).getAllByRole("link")) {
      expect(fireEvent.click(link), `${link.textContent} 의 이동을 막는다`).toBe(false);
    }
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("나");
    expect(screen.getByRole("status")).toHaveTextContent("탈퇴하는 중");
    answer(backendRejection(503, "storage_unavailable"));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(REFUSED);
    expect(screen.getByRole("tab", { name: "경로" })).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  describe("보내는 동안과 실패의 글을 보이는 동안 바깥에서 상태가 바뀌어도 보낸 계정의 화면이 그대로다", () => {
    const noHistory: Answer = () => backendRejection(503, "storage_unavailable");
    it.each<[string, Answer, Answer]>([
      ["로그아웃됨", () => accountReply(ANONYMOUS), () => backendResponse(200, { success: true, data: HISTORY })],
      ["다른 계정", () => accountReply({ ...MEMBER, login: "hubot" }), () => backendResponse(200, { success: true, data: HISTORY })],
      ["확인하지 못함", () => backendRejection(503, "storage_unavailable"), () => backendResponse(200, { success: true, data: HISTORY })],
      ["공부 기록 없이 연 모달에서 로그아웃됨", () => accountReply(ANONYMOUS), noHistory],
    ])("%s", async (_label, changed, history) => {
      historyAnswer = history;
      let answer: (response: Response) => void = () => {};
      withdrawAnswer = () => new Promise<Response>((resolve) => { answer = resolve; });
      const { user } = await openConfirmation();
      await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
      await settle();
      accountAnswer = changed;
      await act(async () => { await refreshAccount(); });
      expect(screen.getByRole("status")).toHaveTextContent("탈퇴하는 중");
      expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
      answer(backendRejection(503, "storage_unavailable"));
      await settle();
      await act(async () => { await refreshAccount(); });
      expect(screen.getByRole("alert")).toHaveTextContent(REFUSED);
      expect(screen.getByRole("tabpanel")).toHaveTextContent("GitHub octocat 으로 로그인함");
      // 닫으면 놓는다 — 다시 열면 지금의 상태다
      await user.click(screen.getByRole("button", { name: "닫기" }));
      const reopen = screen.queryByRole("button", { name: "사용자 정보 열기" });
      if (reopen !== null) await user.click(reopen);
      expect(document.body).not.toHaveTextContent("GitHub octocat 으로 로그인함");
    });

    it("공부 기록을 다시 부르다 실패해도 모달이 닫히지 않는다", async () => {
      withdrawAnswer = () => new Promise<Response>(() => {});
      const { user } = await openConfirmation();
      await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
      await settle();
      historyAnswer = noHistory;
      act(() => announceLearningHistoryChanged());
      await settle();
      expect(screen.getByRole("status")).toHaveTextContent("탈퇴하는 중");
    });
  });

  it.each<[string, number]>([
    ["상태를 묻기 전", 1],
    ["보내기 직전", 2],
  ])("AbortSignal.timeout 이 없어 던져도 막음이 풀리고 실패를 알린다 — 보내지 않았다: %s", async (_label, throwingCall) => {
    const { user } = await openConfirmation();
    let count = 0;
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      count += 1;
      if (count === throwingCall) throw new TypeError("AbortSignal.timeout is not a function");
      return new AbortController().signal;
    });
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("로그인 상태를 확인하지 못해 탈퇴하지 않았습니다");
    expect(screen.getByRole("button", { name: "닫기" })).toBeEnabled();
    expect(withdrawals()).toHaveLength(0);
  });

  it("탈퇴한 뒤 새로 읽기가 던져도 갇히지 않고, 못 지웠다고 말하지 않는다", async () => {
    const { user } = await openConfirmation();
    reload.mockImplementation(() => { throw new Error("reload blocked"); });
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(UNCONFIRMED);
    expect(screen.getByRole("button", { name: "닫기" })).toBeEnabled();
  });

  it.each<[string, string, string]>([
    ["상태를 다시 묻는 동안", "/api/account/me", "로그인 상태를 확인하지 못해 탈퇴하지 않았습니다"],
    ["탈퇴를 보낸 뒤", "/api/account/withdraw", "탈퇴가 끝났는지 확인하지 못했습니다"],
  ])("답이 영영 오지 않아도 기한에 끊겨 갇히지 않는다: %s", async (_label, silentPath, text) => {
    const { user } = await openConfirmation();
    const deadlines: AbortController[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      expect(milliseconds).toBe(WITHDRAWAL_STEP_TIMEOUT_MS);
      const controller = new AbortController();
      deadlines.push(controller);
      return controller.signal;
    });
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) => path !== silentPath
      ? answered(path)
      : new Promise((_resolve, reject) => { init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError"))); }));
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("button", { name: "닫기" })).toBeDisabled();
    deadlines.at(-1)?.abort();
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("button", { name: "닫기" })).toBeEnabled();
  });

  const REFUSED = "탈퇴하지 못했습니다.";
  const UNCONFIRMED = "탈퇴가 끝났는지 확인하지 못했습니다.";
  it.each<[string, Answer, string, boolean]>([
    ["옛 backend 의 404", () => backendRejection(404, "not_found"), REFUSED, true],
    ["옛 backend 의 500(없는 경로)", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NoResourceFoundException" } }), REFUSED, true],
    ["403", () => backendRejection(403, "cross_site_request"), REFUSED, true],
    ["503 storage_unavailable", () => backendRejection(503, "storage_unavailable"), REFUSED, true],
    ["보내는 사이 계정이 바뀐 409", () => backendRejection(409, "account_changed"), "계정이 바뀌어 탈퇴하지 않았습니다", true],
    ["401", () => backendRejection(401, "login_required"), "이미 탈퇴했거나 로그아웃된 상태일 수 있습니다", false],
    ["중계의 기한 초과", () => backendRejection(503, "backend_unreachable"), UNCONFIRMED, false],
    ["엣지의 오류 화면", () => new Response("<html>502</html>", { status: 502 }), UNCONFIRMED, false],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }, UNCONFIRMED, false],
    ["지웠다는 말이 없는 200", () => backendResponse(200, { success: true, data: {} }), UNCONFIRMED, false],
  ])("실패는 화면에 보이고 새로 읽지 않는다 — 지웠는지 모르면 못 지웠다고 말하지 않고 쥔 기록을 버린다: %s", async (_label, answer, text, keepsHistory) => {
    withdrawAnswer = answer;
    const { user } = await openConfirmation();
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("button", { name: "탈퇴" })).toHaveFocus();
    expect(reload).not.toHaveBeenCalled();
    expect(window.localStorage.length > 0).toBe(keepsHistory);
  });

  it.each<[string, Answer, string]>([
    ["다른 계정으로 바꿈", () => accountReply({ ...MEMBER, login: "hubot" }), "계정이 바뀌어 탈퇴하지 않았습니다"],
    ["로그아웃함", () => accountReply(ANONYMOUS), "로그인되어 있지 않습니다"],
    ["확인하지 못함", () => backendRejection(503, "storage_unavailable"), "로그인 상태를 확인하지 못해 탈퇴하지 않았습니다"],
  ])("확인을 연 뒤 로그인 상태가 달라졌으면 보내지 않고 알린다: %s", async (_label, now, text) => {
    const { user } = await openConfirmation();
    accountAnswer = now;
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(withdrawals()).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("GitHub 이름을 몰라도(null) 탈퇴할 수 있다", async () => {
    accountAnswer = () => accountReply({ ...MEMBER, login: null });
    const { user } = await openConfirmation();
    expect(screen.getByRole("group", { name: CONFIRMATION })).toHaveTextContent("이 GitHub 계정과 모든 기기의");
    await user.click(screen.getByRole("button", { name: CONFIRM_BUTTON }));
    await settle();
    expect(JSON.parse(withdrawals()[0].body)).toEqual({ confirm: "withdraw", login: null });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

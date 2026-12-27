// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { announceAccount, refreshAccount } from "@/shared/lib/account";
import Header from "@/shared/ui/Header";
import SiteFooter from "@/shared/ui/SiteFooter";

/* 로그인 상태에 따라 달라지는 화면 — 머리띠 · "나" 탭 · "내 기록 지우기"의 확인 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const HISTORY = { progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3", current_path: null, days: [] };
const MEMBER = { available: true, logged_in: true, login: "octocat" };
const ANONYMOUS = { available: true, logged_in: false, login: null };
const HISTORY_CACHE_KEY = "learning-history";

function routes(me: () => Response, logout: () => Response = () => backendResponse(200, { success: true, data: { logged_out: true } })) {
  return fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/account/me": return me();
      case "/api/account/logout": return logout();
      case "/api/learning/history": return backendResponse(200, { success: true, data: HISTORY });
      case "/api/quiz/my-records": return backendResponse(200, { success: true, data: { quiz_attempts: 3, reading_marks: 2, chat_history: true } });
      default: return backendRejection(404, "not_found");
    }
  });
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});
afterEach(() => { cleanup(); announceAccount(undefined); vi.unstubAllGlobals(); window.localStorage.clear(); });

async function openMeTab() {
  const user = userEvent.setup();
  render(<Header />);
  await user.click(await screen.findByRole("button", { name: "사용자 정보 열기" }));
  return { user, panel: screen.getByRole("tabpanel") };
}

describe("머리띠와 '나' 탭", () => {
  it.each([
    ["기능이 꺼짐", () => accountReply(), "이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다."],
    ["실패", () => backendRejection(503, "storage_unavailable"), "로그인 상태를 확인하지 못했습니다. 잠시 뒤 쪽을 새로 열어 주세요."],
    ["꼴이 틀린 답", () => backendResponse(200, { success: true, data: {} }), "로그인 상태를 확인하지 못했습니다. 잠시 뒤 쪽을 새로 열어 주세요."],
  ])("%s — 로그인 링크가 없고, 꺼짐과 모름의 글이 다르다", async (_label, me, text) => {
    routes(me);
    const { panel } = await openMeTab();
    await waitFor(() => expect(panel).toHaveTextContent(new RegExp(`^세션 a1b2c3${text}$`)));
    expect(document.querySelector('a[href^="/api/account"]')).toBeNull();
  });

  it("로그인 전 — 세션 표시 옆에 지금 경로로 돌아오는 링크 · 누르면 쥔 공부 기록을 버린다", async () => {
    routes(() => accountReply(ANONYMOUS));
    const { user, panel } = await openMeTab();
    expect(panel).toHaveTextContent("계정으로 합쳐집니다");
    expect(panel).toHaveTextContent(
      "로그인하면 GitHub 계정의 번호와 이름, 처음과 마지막 로그인 시각을 저장합니다. 이것들은 '내 기록 지우기'로 지워지지 않습니다.");
    const link = await screen.findByRole("link", { name: "로그인" });
    expect(link).toHaveAttribute("href", "/api/account/login?return_to=%2F");
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).not.toBeNull();
    link.addEventListener("click", (event) => event.preventDefault());
    await user.click(link);
    expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).toBeNull();
  });

  it("로그인 뒤 — GitHub 의 이름 · 로그아웃은 JSON 으로 보내고, 실패하면 알린다", async () => {
    const { calls } = routes(() => accountReply(MEMBER), () => backendRejection(503, "storage_unavailable"));
    const { user, panel } = await openMeTab();
    expect(screen.getByRole("button", { name: "사용자 정보 열기" })).toHaveTextContent("octocat");
    expect(panel).toHaveTextContent("GitHub octocat 으로 로그인함");
    expect(screen.queryByRole("link", { name: /로그인/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다");
    const logout = calls.find((call) => call.url.pathname === "/api/account/logout");
    expect([logout?.method, logout?.headers.get("content-type"), logout?.body]).toEqual(["POST", "application/json", "{}"]);
  });
});

describe("머리띠와 푸터는 같은 상태를 읽는다", () => {
  const DELETED = { quiz_records: "deleted", deleted_attempts: 3, chat_history: "deleted" };
  const notice = () => screen.getByRole("contentinfo").querySelector("p")?.textContent ?? "";
  const userButton = () => screen.getByRole("button", { name: "사용자 정보 열기" });

  it("로그인한 채 기록을 지우면 상태를 다시 물어 이름이 사라지고 푸터가 익명의 글이 된다", async () => {
    let me: { available: boolean; logged_in: boolean; login: string | null } = MEMBER;
    fakeFrontRoutes((call) => {
      if (call.method === "DELETE") {
        me = ANONYMOUS;
        return backendResponse(200, { success: true, data: DELETED });
      }
      switch (call.url.pathname) {
        case "/api/account/me": return accountReply(me);
        case "/api/learning/history": return backendResponse(200, { success: true, data: HISTORY });
        case "/api/quiz/my-records": return backendResponse(200, { success: true, data: { quiz_attempts: 3, reading_marks: 2, chat_history: true } });
        default: return backendRejection(404, "not_found");
      }
    });
    const user = userEvent.setup();
    render(<><Header /><SiteFooter /></>);
    await waitFor(() => expect(userButton()).toHaveTextContent("octocat"));
    expect(notice()).toContain("로그인한 계정의 퀴즈 기록");
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    await user.click(await screen.findByRole("button", { name: "모두 지우기" }));
    await screen.findByRole("link", { name: "로그인" });
    expect(screen.getByRole("banner")).not.toHaveTextContent("octocat");
    expect(notice()).toContain("마지막 방문부터 1년, 대화는");
  });

  it("다른 탭에서 로그인한 것을 푸터가 알게 되면 머리띠도 함께 바뀐다", async () => {
    let me: () => Response = () => accountReply(ANONYMOUS);
    routes(() => me());
    const user = userEvent.setup();
    render(<><Header /><SiteFooter /></>);
    await screen.findByRole("link", { name: "로그인" });
    me = () => accountReply(MEMBER);
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    await waitFor(() => expect(userButton()).toHaveTextContent("octocat"));
    expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
    expect(notice()).toContain("로그인한 계정의 퀴즈 기록");
  });

  it("쪽을 옮겨 머리띠가 다시 마운트되면 새 답이 오기 전에 마지막 상태를 쓴다", async () => {
    routes(() => accountReply(MEMBER));
    const first = render(<Header />);
    await waitFor(() => expect(userButton()).toHaveTextContent("octocat"));
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));   // 이번 답은 오지 않는다 — 공부 기록은 쥔 것을 쓴다
    render(<Header />);
    expect(userButton()).toHaveTextContent("octocat");
  });

  it("늦게 온 앞의 답이 뒤의 답을 덮지 않는다", async () => {
    const answers: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { answers.push(resolve); })));
    const older = refreshAccount();
    const newer = refreshAccount();
    answers[1](accountReply(MEMBER));
    await newer;
    answers[0](accountReply(ANONYMOUS));
    await older;
    vi.unstubAllGlobals();
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    render(<SiteFooter />);
    expect(notice()).toContain("로그인한 계정의 퀴즈 기록");
  });

  it("답이 오기 전에 연 '나' 탭은 로그인했는지를 말하지 않는다", async () => {
    let answer: (response: Response) => void = () => {};
    fakeFrontRoutes((call) => {
      if (call.url.pathname === "/api/account/me") return new Promise<Response>((resolve) => { answer = resolve; });
      return call.url.pathname === "/api/learning/history" ? backendResponse(200, { success: true, data: HISTORY }) : backendRejection(404, "not_found");
    });
    const { panel } = await openMeTab();
    expect(panel).toHaveTextContent(/^세션 a1b2c3로그인 상태를 확인하는 중…$/);
    await act(async () => { answer(accountReply(MEMBER)); });
    await waitFor(() => expect(panel).toHaveTextContent("GitHub octocat 으로 로그인함"));
  });
});

describe("푸터의 고지 — 머리띠가 받은 로그인 상태를 따른다", () => {
  const ANONYMOUS_NOTICE = "퀴즈 기록과 읽음 표시는 마지막 방문부터 1년, 대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 직접 지울 수 있습니다.";
  const notice = () => screen.getByRole("contentinfo").querySelector("p")?.textContent ?? "";

  it("로그인했으면 계정의 기록은 1년이 아니라 직접 지우기 전까지 — 대화의 7일은 그대로", async () => {
    const { calls } = routes(() => accountReply(MEMBER));
    render(<><Header /><SiteFooter /></>);
    expect(notice()).toContain(ANONYMOUS_NOTICE);
    await waitFor(() => expect(notice()).toContain("로그인한 계정의 퀴즈 기록과 읽음 표시는 직접 지우기 전까지 남습니다. 대화는 마지막 대화부터 7일이 지나면 지워지고"));
    expect(notice()).not.toContain("1년");
    expect(notice()).toContain("GitHub 계정의 번호와 이름, 처음과 마지막 로그인 시각도 저장합니다. '내 기록 지우기'는 학습 기록을 지우고, 이것들은 남습니다.");
    expect(calls.filter((call) => call.url.pathname === "/api/account/me")).toHaveLength(1);
  });

  it.each([["로그인 전", () => accountReply(ANONYMOUS)], ["기능이 꺼짐", () => accountReply()]])(
    "%s — 지금 글자 그대로", async (_label, me) => {
      const { calls } = routes(me);
      render(<><Header /><SiteFooter /></>);
      const before = notice();
      await screen.findByRole("button", { name: "사용자 정보 열기" });
      await waitFor(() => expect(calls.some((call) => call.url.pathname === "/api/account/me")).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(notice()).toBe(before);
      expect(before).toContain(ANONYMOUS_NOTICE);
    });
});

describe("내 기록 지우기의 확인", () => {
  async function pressDelete() {
    render(<SiteFooter />);
    await userEvent.setup().click(screen.getByRole("button", { name: "내 기록 지우기" }));
  }

  it("로그인했으면 계정의 기록 전부(모든 기기)와 로그아웃을 말하고 수를 잇는다", async () => {
    routes(() => accountReply(MEMBER));
    await pressDelete();
    const confirmation = await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    expect(confirmation).toHaveTextContent(
      "이 계정의 퀴즈 · 학습 기록(모든 기기)과 이 브라우저의 대화 이력을 지웁니다. 지우면 모든 기기에서 로그아웃됩니다.");
    expect(confirmation).toHaveTextContent("그 연결은 남고, 이미 올라간 파일도 지워지지 않습니다.");
    expect(confirmation).toHaveTextContent("퀴즈 기록 3개, 읽음 기록 2개, 문서 질문 대화 이력");
  });

  it("로그인했으면 설치한 App 을 지우는 GitHub 설정을 새 탭으로 여는 링크가 있다", async () => {
    routes(() => accountReply(MEMBER));
    await pressDelete();
    const confirmation = await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    const settings = within(confirmation).getByRole("link", { name: "GitHub 설정 (새 탭)" });
    expect(settings).toHaveAttribute("href", "https://github.com/settings/installations");
    expect(settings).toHaveAttribute("target", "_blank");
    expect(settings.getAttribute("rel")).toContain("noopener");
    expect(confirmation).toHaveTextContent("이 사이트의 App 은 GitHub 설정 (새 탭)에서 지울 수 있습니다.");
  });

  it("로그인 전이면 지금 글자 그대로이고 링크가 없다", async () => {
    routes(() => accountReply(ANONYMOUS));
    await pressDelete();
    const confirmation = await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    expect(confirmation).toHaveTextContent(/^퀴즈 기록 3개, 읽음 기록 2개와 문서 질문 대화 이력을 지웁니다. 되돌릴 수 없습니다./);
    expect(within(confirmation).queryByRole("link")).toBeNull();
  });

  const ACCOUNT_TEXT = "이 계정의 퀴즈 · 학습 기록(모든 기기)";
  const member = (login: string) => () => accountReply({ ...MEMBER, login });
  it.each([
    ["다른 탭에서 로그인", () => accountReply(ANONYMOUS), member("octocat"), true],
    ["다른 탭에서 로그아웃", member("octocat"), () => accountReply(ANONYMOUS), false],
    ["다른 계정으로 바꿈", member("octocat"), member("hubot"), true],
  ])("확인을 연 뒤 상태가 바뀌었으면 지우지 않고 새 문구로 다시 묻는다: %s", async (_label, asked, now, wholeAccount) => {
    let me = asked;
    const { calls } = routes(() => me());
    const deletions = () => calls.filter((call) => call.method === "DELETE");
    const user = userEvent.setup();
    render(<SiteFooter />);
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    me = now;
    await user.click(screen.getByRole("button", { name: "모두 지우기" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("로그인 상태가 바뀌어 지우지 않았습니다."));
    const confirmation = await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    expect(confirmation.textContent?.includes(ACCOUNT_TEXT)).toBe(wholeAccount);
    expect(confirmation).toHaveFocus();
    expect(deletions()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "모두 지우기" }));
    await waitFor(() => expect(deletions()).toHaveLength(1));
  });

  it("확인을 연 뒤 상태를 알 수 없게 되면 지우지 않고 알린다", async () => {
    let me = () => accountReply(ANONYMOUS);
    const { calls } = routes(() => me());
    const user = userEvent.setup();
    render(<SiteFooter />);
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    await screen.findByRole("group", { name: "내 기록 지우기 확인" });
    me = () => backendRejection(503, "storage_unavailable");
    await user.click(screen.getByRole("button", { name: "모두 지우기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("확인하지 못했습니다");
    expect(screen.queryByRole("group", { name: "내 기록 지우기 확인" })).toBeNull();
    expect(calls.filter((call) => call.method === "DELETE")).toHaveLength(0);
  });

  it("로그인 상태를 확인하지 못하면 지우기를 내밀지 않는다", async () => {
    routes(() => backendRejection(503, "storage_unavailable"));
    await pressDelete();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("확인하지 못했습니다"));
    expect(screen.queryByRole("group", { name: "내 기록 지우기 확인" })).toBeNull();
  });
});

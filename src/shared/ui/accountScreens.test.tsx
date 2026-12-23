// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
// @ts-expect-error — @types/react-dom 을 두지 않는다
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import {
  CONFIRMATION_BEFORE_LOGIN, DIALOG_BEFORE_LOGIN, FOOTER_BEFORE_LOGIN, HEADER_BEFORE_LOGIN, domLines,
} from "./beforeLoginDom.testing";
import Header from "./Header";
import SiteFooter from "./SiteFooter";

/* 로그인 기능이 꺼졌을 때의 화면이 로그인이 없던 때와 같은지 · 켜졌을 때의 "나" 탭 · 로그아웃 · 지우기의 확인.
 * 무엇을 어느 테스트가 지키는지는 TESTING-account-login.md */

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => navigation.pathname,
}));

const HISTORY = {
  progress: "loaded", today: "2026-12-06", visitor_label: "a1b2c3", days: [],
  current_path: { id: "cs/os", name: "os", topics_total: 38, topics_completed: 9 },
};
const MEMBER = { available: true, logged_in: true, login: "octocat" };
const ANONYMOUS = { available: true, logged_in: false, login: null };
const USER_BUTTON = "사용자 정보 열기";
const CONFIRMATION = "내 기록 지우기 확인";

const succeeded = (data: unknown) => backendResponse(200, { success: true, data });
let accountAnswer: () => Response;
let logoutAnswer: () => Response;
let calls: BackendCall[];

beforeEach(() => {
  navigation.pathname = "/";
  accountAnswer = () => accountReply();
  logoutAnswer = () => succeeded({ logged_out: true });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case "/api/account/me": return accountAnswer();
      case "/api/account/logout": return logoutAnswer();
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
  window.history.replaceState(null, "", "/");
});

const callsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname);

/** 이미 온 답이 화면에 닿을 때까지 — 답이 늦는 가짜는 없으므로 작업 줄을 비우면 된다("로그인 뒤" 테스트가 이 기다림으로 충분함을 보인다) */
async function settle(): Promise<void> {
  await act(async () => { for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
}

async function openScreen() {
  const user = userEvent.setup();
  render(<><Header /><SiteFooter visitNotice /></>);
  await settle();
  expect(callsTo("/api/account/me")).toHaveLength(1);
  return user;
}

describe("로그인 기능이 꺼졌으면 로그인이 없던 때와 같은 화면", () => {
  it.each([
    ["available: false", () => accountReply()],
    ["available: false 인데 로그인했다고 하는 답", () => accountReply({ available: false, logged_in: true, login: "octocat" })],
    ["옛 backend 의 404(봉투가 아님)", () => backendResponse(404, { status: 404, error: "Not Found", path: "/api/account/me" })],
    ["옛 backend 의 500(없는 경로 — NoResourceFoundException)", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NoResourceFoundException" } })],
  ])("머리띠 · '나' 탭 · 푸터 · 지우기의 확인이 글자까지 같다: %s", async (_label, answer) => {
    accountAnswer = answer;
    const user = await openScreen();
    expect(domLines(screen.getByRole("banner"))).toEqual(HEADER_BEFORE_LOGIN);
    expect(domLines(screen.getByRole("contentinfo"))).toEqual(FOOTER_BEFORE_LOGIN);
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    expect(domLines(screen.getByRole("dialog"))).toEqual(DIALOG_BEFORE_LOGIN);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    expect(domLines(await screen.findByRole("group", { name: CONFIRMATION }))).toEqual(CONFIRMATION_BEFORE_LOGIN);
  });

  it.each([
    ["503", () => backendRejection(503, "storage_unavailable")],
    ["없는 경로가 아닌 500", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NullPointerException" } })],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
    ["깨진 JSON", () => new Response("{", { status: 200 })],
    ["몸이 null", () => backendResponse(200, null)],
  ])("상태를 받지 못하면 머리띠는 같고, '나' 탭과 푸터는 로그인했는지를 단정하지 않는 한 줄씩만 다르다: %s", async (_label, answer) => {
    accountAnswer = answer;
    const user = await openScreen();
    expect(domLines(screen.getByRole("banner"))).toEqual(HEADER_BEFORE_LOGIN);
    expect(domLines(screen.getByRole("contentinfo"))).toEqual(FOOTER_BEFORE_LOGIN.map((line) =>
      line.replace("마지막 방문부터 1년,", "마지막 방문부터 1년(로그인한 계정의 것은 직접 지우기 전까지),")));
    expect(screen.getByRole("contentinfo")).toHaveTextContent("로그인한 계정의 것은");
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    expect(domLines(screen.getByRole("dialog"))).toEqual(DIALOG_BEFORE_LOGIN.map((line) =>
      line.replace("이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다.", "로그인 상태를 확인하지 못했습니다. 잠시 뒤 쪽을 새로 열어 주세요.")));
    expect(screen.getByRole("dialog")).not.toHaveTextContent("준비 중");
  });

  it("서버가 그린 HTML 에는 로그인이라는 글자가 없고 상태를 묻지도 않는다", () => {
    accountAnswer = () => accountReply(MEMBER);
    expect(renderToString(<><Header /><SiteFooter visitNotice /></>)).not.toMatch(/로그인|로그아웃|api\/account/);
    expect(calls).toEqual([]);
  });
});

describe("서버의 HTML 을 이어받을 때", () => {
  it("이미 받은 상태가 있어도 서버가 그린 글과 어긋나지 않고, 이어받은 뒤에 그 상태를 그린다", async () => {
    accountAnswer = () => accountReply(MEMBER);
    const mismatches: unknown[] = [];
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<SiteFooter visitNotice />);
    expect(domLines(container.querySelector("footer")!)).toEqual(FOOTER_BEFORE_LOGIN);
    announceAccount({ kind: "member", login: "octocat" });
    render(<SiteFooter visitNotice />, { container, hydrate: true, onRecoverableError: (error: unknown) => { mismatches.push(error); } });
    await settle();
    expect(mismatches).toEqual([]);
    expect(container).toHaveTextContent("로그인한 계정의 퀴즈 기록과 읽음 표시는");
  });
});

describe("로그인 전(기능이 켜짐)", () => {
  beforeEach(() => { accountAnswer = () => accountReply(ANONYMOUS); });

  it("'나' 탭이 합쳐짐과 겹친 단계의 규칙을 말하고 로그인으로 잇는다 — 푸터와 지우기의 확인은 지금 그대로", async () => {
    const user = await openScreen();
    expect(screen.getByRole("button", { name: USER_BUTTON })).toHaveTextContent("세션 a1b2c3");
    expect(domLines(screen.getByRole("contentinfo"))).toEqual(FOOTER_BEFORE_LOGIN);
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent(
      "GitHub 로 로그인하면 이 브라우저의 퀴즈 · 학습 기록이 계정으로 합쳐집니다. 두 기기에서 같은 단계를 공부했다면 더 최근 것이 남습니다.");
    expect(panel).not.toHaveTextContent("준비 중");
    expect(within(panel).getByRole("link")).toHaveAttribute("href", "/api/account/login?return_to=%2F");
    expect(within(panel).queryByRole("button", { name: "로그아웃" })).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    expect(domLines(await screen.findByRole("group", { name: CONFIRMATION }))).toEqual(CONFIRMATION_BEFORE_LOGIN);
  });

  it("머리띠의 링크는 지금 보는 한글 경로로 돌아온다", async () => {
    navigation.pathname = "/wiki/한글";
    window.history.replaceState(null, "", "/wiki/한글");
    await openScreen();
    const link = new URL(screen.getByRole("link", { name: "로그인" }).getAttribute("href")!, "https://site.example");
    expect(link.pathname).toBe("/api/account/login");
    expect(decodeURI(link.searchParams.get("return_to")!)).toBe("/wiki/한글");
  });
});

describe("로그인 뒤", () => {
  beforeEach(() => { accountAnswer = () => accountReply(MEMBER); });

  it("머리띠에 GitHub 이름 · '나' 탭에 기록이 남는 곳과 로그아웃 — 로그인 링크는 없다", async () => {
    const user = await openScreen();
    expect(screen.getByRole("button", { name: USER_BUTTON })).toHaveTextContent(/^octocat$/);
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("GitHub octocat 으로 로그인함");
    expect(panel).toHaveTextContent("퀴즈 · 학습 기록은 계정에 남습니다(다른 기기에서도). 대화 이력은 이 브라우저에만 7일 남습니다.");
    expect(within(panel).getByRole("button", { name: "로그아웃" })).toBeEnabled();
    expect(document.querySelector('a[href^="/api/account"]')).toBeNull();
  });

  it("GitHub 이름을 모르면(null) 'GitHub 계정'으로 그린다", async () => {
    accountAnswer = () => accountReply({ ...MEMBER, login: null });
    const user = await openScreen();
    expect(screen.getByRole("button", { name: USER_BUTTON })).toHaveTextContent(/^GitHub 계정$/);
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("GitHub 계정");
    expect(document.body).not.toHaveTextContent("null");
  });

  /** 화면을 새로 여는 길(reload · assign · replace · href)을 모두 적는다 — jsdom 은 쪽을 옮기지 못한다 */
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

  it("로그아웃에 성공하면 쥔 공부 기록을 버리고 이 사이트의 쪽을 새로 연다", async () => {
    const user = await openScreen();
    const opened = watchNavigation();
    expect(window.localStorage.length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    await user.click(screen.getByRole("button", { name: "로그아웃" }));
    await settle();
    expect(callsTo("/api/account/logout")).toHaveLength(1);
    expect(opened).toHaveLength(1);
    expect(new URL(opened[0], "http://front.test").origin).toBe("http://front.test");
    expect(window.localStorage.length).toBe(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["403", () => backendRejection(403, "cross_site_request")],
    ["503", () => backendRejection(503, "backend_unreachable")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("로그아웃에 실패하면 알리고, 로그인한 화면 그대로 다시 누를 수 있다: %s", async (_label, answer) => {
    logoutAnswer = answer;
    const user = await openScreen();
    const opened = watchNavigation();
    await user.click(screen.getByRole("button", { name: USER_BUTTON }));
    await user.click(screen.getByRole("button", { name: "로그아웃" }));
    await settle();
    expect(screen.getByRole("alert")).not.toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: USER_BUTTON })).toHaveTextContent("octocat");
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeEnabled();
    expect(opened).toEqual([]);
  });
});

describe("내 기록 지우기 — 누를 때의 로그인 상태를 말한다", () => {
  it("화면을 연 뒤 다른 탭에서 로그인했으면 계정의 문구가 나온다", async () => {
    accountAnswer = () => accountReply(ANONYMOUS);
    const user = await openScreen();
    accountAnswer = () => accountReply(MEMBER);
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    expect(await screen.findByRole("group", { name: CONFIRMATION })).toHaveTextContent(
      "이 계정의 퀴즈 · 학습 기록(모든 기기)과 이 브라우저의 대화 이력을 지웁니다. 지우면 모든 기기에서 로그아웃됩니다.");
  });

  it.each([
    ["503", () => backendRejection(503, "storage_unavailable")],
    ["없는 경로가 아닌 500", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NullPointerException" } })],
    ["닿지 못함 · 시간 초과", () => { throw new DOMException("timed out", "TimeoutError"); }],
  ])("상태를 확인하지 못하면 알리고, 지우기를 내밀지도 보내지도 않는다: %s", async (_label, answer) => {
    accountAnswer = () => accountReply(MEMBER);
    const user = await openScreen();
    accountAnswer = answer;
    await user.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("확인하지 못했습니다");
    expect(screen.queryByRole("button", { name: "모두 지우기" })).toBeNull();
    expect(callsTo("/api/quiz/my-records").filter((call) => call.method === "DELETE")).toEqual([]);
  });
});

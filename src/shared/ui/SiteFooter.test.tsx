// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { accountReply, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { TWO_TOPIC_ITEMS, reviewResponse } from "@/features/quiz/lib/todayReview.testing";
import TodayReview from "@/features/quiz/ui/TodayReview";
import RootLayout from "@/app/layout";
import { announceAccount, refreshAccount } from "@/shared/lib/account";
import SiteFooter from "./SiteFooter";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

// ---- 화면이 지키는 이름 · 글(정확히) ----
const DELETE_BUTTON_NAME = "내 기록 지우기";
const CONFIRMATION_NAME = "내 기록 지우기 확인";
const CONFIRM_BUTTON_NAME = "모두 지우기";
const CANCEL_BUTTON_NAME = "그만두기";
const REVIEW_REGION_NAME = "오늘 복습할 것";
const DELETED_TEXT = "지웠습니다";

// ---- 가짜 front 경로: 지워질 수(GET)와 지우기(DELETE)에 차례대로 답한다 ----
type Reply = Response | Error | ((call: BackendCall) => Response | Promise<Response>);
interface RouteScript { counts?: Reply[]; deletions?: Reply[]; reviews?: Reply[] }
type Route = "counts" | "deletions" | "reviews";

function routeOf(call: BackendCall): Route | null {
  if (call.method === "GET" && call.url.pathname === "/api/quiz/my-records") return "counts";
  if (call.method === "DELETE" && call.url.pathname === "/api/quiz/my-records") return "deletions";
  if (call.method === "GET" && call.url.pathname === "/api/quiz/review") return "reviews";
  return null;
}

let unexpectedCalls: string[] = [];

function frontRoutes(script: RouteScript) {
  const { calls } = fakeFrontRoutes(async (call) => {
    if (call.method === "GET" && call.url.pathname === "/api/account/me") return accountReply();
    const route = routeOf(call);
    const reply = route === null ? undefined : script[route]?.shift();
    if (reply === undefined) {
      unexpectedCalls.push(`${call.method} ${call.url.pathname}${call.url.search}`);
      return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    }
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(call) : reply;
  });
  return {
    calls,
    countCalls: () => calls.filter((call) => routeOf(call) === "counts"),
    deleteCalls: () => calls.filter((call) => routeOf(call) === "deletions"),
  };
}

const ok = (data: unknown) => backendResponse(200, { success: true, data });
const fail = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });
const counts = (quizAttempts: number | null, chatHistory: boolean | null) =>
  ok({ quiz_attempts: quizAttempts, chat_history: chatHistory });
const deletedAll = (deletedAttempts = 12) =>
  ok({ quiz_records: "deleted", deleted_attempts: deletedAttempts, chat_history: "deleted" });
/** 503 not_fully_deleted — backend 는 봉투의 맨 위에 data 를 함께 싣는다 */
const partlyDeleted = (quizRecords: string, chatHistory: string, deletedAttempts: number | null) => backendResponse(503, {
  success: false, error: { code: "not_fully_deleted" },
  data: { quiz_records: quizRecords, deleted_attempts: deletedAttempts, chat_history: chatHistory },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

const settleNetwork = () => new Promise((resolve) => setTimeout(resolve, 20));
const pageText = () => document.body.textContent ?? "";
const footer = () => screen.getByRole("contentinfo");
const deleteButton = () => within(footer()).getByRole("button", { name: DELETE_BUTTON_NAME });
const findConfirmation = () => screen.findByRole("group", { name: CONFIRMATION_NAME });
const queryConfirmation = () => screen.queryByRole("group", { name: CONFIRMATION_NAME });

async function expectAlert(pattern: RegExp) {
  await waitFor(() => {
    const texts = screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "");
    expect(texts.some((text) => pattern.test(text)), `role="alert" 가운데 ${pattern} 이 없다 — ${JSON.stringify(texts)}`).toBe(true);
  });
  return screen.queryAllByRole("alert").map((alert) => alert.textContent ?? "").join(" | ");
}

async function expectStatus(pattern: RegExp) {
  await waitFor(() => {
    const texts = screen.queryAllByRole("status").map((status) => status.textContent ?? "");
    expect(texts.some((text) => pattern.test(text)), `role="status" 가운데 ${pattern} 이 없다 — ${JSON.stringify(texts)}`).toBe(true);
  });
}

function renderFooter(script: RouteScript) {
  const routes = frontRoutes(script);
  const user = userEvent.setup();
  render(<SiteFooter />);
  return { ...routes, user };
}

/** 단추를 눌러 확인이 뜰 때까지 */
async function openConfirmation(user: UserEvent) {
  await user.click(deleteButton());
  return findConfirmation();
}

/** 확인까지 열고 '모두 지우기'를 누른다 */
async function confirmDeletion(user: UserEvent) {
  const confirmation = await openConfirmation(user);
  await user.click(within(confirmation).getByRole("button", { name: CONFIRM_BUTTON_NAME }));
}

beforeEach(() => { unexpectedCalls = []; });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 경로를 불렀다").toEqual([]);
});

/** 요소 나무에서 type 이 component 인 요소를 찾는다(그리지 않고 RootLayout 이 돌려준 나무만 본다) */
function findElements(node: ReactNode, component: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, component));
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  const own = node.type === component ? [node] : [];
  return [...own, ...findElements(props.children, component)];
}

describe("푸터 — 모든 화면", () => {
  it("뿌리 레이아웃(모든 화면이 지나는 곳)이 body 안에서 화면의 내용 뒤에 푸터를 하나 그린다", () => {
    const pageContent = <p>화면의 내용</p>;
    const tree = RootLayout({ children: pageContent }) as ReactElement;
    const [body] = findElements(tree, "body");
    expect(body, "body 요소가 없다").toBeDefined();
    const footers = findElements(body, SiteFooter);
    expect(footers).toHaveLength(1);
    const bodyChildren = ([] as ReactNode[]).concat((body.props as { children?: ReactNode }).children);
    const contentIndex = bodyChildren.indexOf(pageContent);
    const footerIndex = bodyChildren.findIndex((child) => isValidElement(child) && child.type === SiteFooter);
    expect(contentIndex).toBeGreaterThanOrEqual(0);
    expect(footerIndex).toBeGreaterThan(contentIndex);
  });
});

describe("푸터 — 고지", () => {
  it.each([
    ["기능이 꺼짐", { available: false, logged_in: false, login: null }],
    ["로그인 전", { available: true, logged_in: false, login: null }],
    ["로그인함", { available: true, logged_in: true, login: "octocat" }],
  ])("저장하는 정보의 안내로 가는 링크가 늘 있다 — 내 기록 지우기 바로 앞: %s", async (_label, account) => {
    fakeFrontRoutes(() => accountReply(account));
    render(<SiteFooter />);
    const link = () => within(footer()).getByRole("link", { name: "저장하는 정보와 지우는 법" });
    expect(link()).toHaveAttribute("href", "/account/data-notice");   // 상태를 받기 전
    await act(async () => { await refreshAccount(); });
    expect(link()).toHaveAttribute("href", "/account/data-notice");
    expect(link().nextElementSibling).toBe(deleteButton());
    announceAccount(undefined);
  });

  it("푸터(contentinfo)에 무엇을 · 어떻게 · 얼마 동안 저장하는지와 지울 수 있다는 것을 한 곳에 적는다", () => {
    frontRoutes({});
    render(<SiteFooter />);
    const text = footer().textContent ?? "";
    expect(text).toMatch(/이 브라우저/);
    expect(text).toMatch(/쓴 답/);            // 쓴 답의 글도 남는다(명세 2.4)
    expect(text).toMatch(/대화/);             // 문서 질문 대화도 함께 지운다(명세 12)
    expect(text).toMatch(/쿠키/);             // 구분값은 쿠키
    expect(text).toMatch(/1\s*년/);           // 퀴즈 기록: 마지막 방문부터 1년
    expect(text).toMatch(/7\s*일/);           // 대화 이력: 마지막 대화부터 7일
    expect(text).toMatch(/지울 수/);
  });

  it("페이지를 그리는 것만으로는 아무 경로도 부르지 않는다 — 지워질 수는 단추를 누른 뒤에 묻는다", async () => {
    const { calls } = frontRoutes({});
    render(<SiteFooter />);
    await settleNetwork();
    expect(calls).toHaveLength(0);
    expect(deleteButton()).toBeEnabled();
  });
});

describe("내 기록 지우기 — 확인", () => {
  it("단추를 누르면 GET /api/quiz/my-records 로 지워질 수를 묻고, 확인에 퀴즈 기록의 수 · 대화 이력 · '되돌릴 수 없다'를 보인다", async () => {
    const { user, countCalls, deleteCalls } = renderFooter({ counts: [counts(12, true)] });
    const confirmation = await openConfirmation(user);
    expect(countCalls()).toHaveLength(1);
    expect(countCalls()[0].url.search).toBe("");
    expect(confirmation).toHaveTextContent(/퀴즈 기록\s*12\s*개/);
    expect(confirmation).toHaveTextContent(/대화/);
    expect(confirmation).toHaveTextContent(/되돌릴 수 없/);
    expect(within(confirmation).getByRole("button", { name: CONFIRM_BUTTON_NAME })).toBeEnabled();
    expect(within(confirmation).getByRole("button", { name: CANCEL_BUTTON_NAME })).toBeEnabled();
    expect(deleteCalls()).toHaveLength(0);
  });

  it("확인이 뜨면 초점이 확인 안으로 간다", async () => {
    const { user } = renderFooter({ counts: [counts(12, true)] });
    const confirmation = await openConfirmation(user);
    await waitFor(() => expect(confirmation.contains(document.activeElement)).toBe(true));
  });

  it("대화 이력이 없으면 확인에 대화를 말하지 않는다(지울 것만 말한다)", async () => {
    const { user } = renderFooter({ counts: [counts(3, false)] });
    const confirmation = await openConfirmation(user);
    expect(confirmation).toHaveTextContent(/퀴즈 기록\s*3\s*개/);
    expect(confirmation).not.toHaveTextContent(/대화/);
  });

  it("퀴즈 기록은 없고 대화 이력만 있어도 지울 수 있다", async () => {
    const { user } = renderFooter({ counts: [counts(0, true)] });
    const confirmation = await openConfirmation(user);
    expect(confirmation).toHaveTextContent(/대화/);
    expect(within(confirmation).getByRole("button", { name: CONFIRM_BUTTON_NAME })).toBeEnabled();
  });

  it("기록이 없는 사람(0개 · 대화 없음)에게는 '지울 기록이 없습니다'만 보이고 지우는 요청을 보내지 않는다", async () => {
    const { user, deleteCalls } = renderFooter({ counts: [counts(0, false)] });
    await user.click(deleteButton());
    await waitFor(() => expect(footer()).toHaveTextContent(/지울 기록이 없습니다/));
    expect(screen.queryByRole("button", { name: CONFIRM_BUTTON_NAME })).toBeNull();
    await settleNetwork();
    expect(deleteCalls()).toHaveLength(0);
  });

  it.each([
    ["퀴즈 기록의 수를 확인하지 못함(null)", () => counts(null, true)],
    ["대화 이력을 확인하지 못함(null)", () => counts(5, null)],
    ["backend 에 닿지 못함(503)", () => fail(503, "backend_unreachable")],
    ["네트워크 실패", () => new TypeError("Failed to fetch")],
  ])("%s — 지워질 것을 보일 수 없으면 '확인하지 못했습니다'를 알리고 지우기를 내밀지 않는다", async (_label, reply) => {
    const { user, deleteCalls } = renderFooter({ counts: [reply()] });
    await user.click(deleteButton());
    await expectAlert(/확인하지 못했/);
    expect(screen.queryByRole("button", { name: CONFIRM_BUTTON_NAME })).toBeNull();
    expect(pageText()).not.toContain("backend_unreachable");
    await settleNetwork();
    expect(deleteCalls()).toHaveLength(0);
  });

  it("'그만두기'를 누르면 아무것도 지우지 않고 확인이 닫히며 초점이 '내 기록 지우기' 단추로 돌아간다", async () => {
    const { user, deleteCalls } = renderFooter({ counts: [counts(12, true)] });
    const confirmation = await openConfirmation(user);
    await user.click(within(confirmation).getByRole("button", { name: CANCEL_BUTTON_NAME }));
    expect(queryConfirmation()).toBeNull();
    expect(deleteButton()).toHaveFocus();
    await settleNetwork();
    expect(deleteCalls()).toHaveLength(0);
  });
});

describe("내 기록 지우기 — 지우기", () => {
  it("'모두 지우기'는 DELETE /api/quiz/my-records 를 본문 · 질의 없이 한 번 보내고, 성공하면 '지웠습니다'를 알리며 확인이 닫힌다", async () => {
    const { user, deleteCalls } = renderFooter({ counts: [counts(12, true)], deletions: [deletedAll(12)] });
    await confirmDeletion(user);
    await expectStatus(/지웠습니다/);
    expect(deleteCalls()).toHaveLength(1);
    expect(deleteCalls()[0].url.search).toBe("");
    expect(deleteCalls()[0].body).toBe("");
    expect(queryConfirmation()).toBeNull();
  });

  it("'모두 지우기'를 빠르게 두 번 눌러도 지우는 요청은 하나다", async () => {
    const pending = deferred<Response>();
    const { user, deleteCalls } = renderFooter({ counts: [counts(12, true)], deletions: [() => pending.promise] });
    const confirmation = await openConfirmation(user);
    const confirm = within(confirmation).getByRole("button", { name: CONFIRM_BUTTON_NAME });
    await user.click(confirm);
    await user.click(confirm).catch(() => { /* 사라졌거나 막힌 단추 — 눌리지 않으면 된다 */ });
    await settleNetwork();
    expect(deleteCalls()).toHaveLength(1);
    pending.resolve(deletedAll());
    await expectStatus(/지웠습니다/);
  });

  it.each([
    ["backend 에 닿지 못함(503 backend_unreachable)", () => fail(503, "backend_unreachable")],
    ["서버 오류(500)", () => fail(500, "internal_error")],
    ["봉투가 아님(502 엣지의 오류 화면)", () => new Response("<html>502</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["네트워크 실패", () => new TypeError("Failed to fetch")],
  ])("%s — '지우지 못했습니다'를 알리고 어디에도 '지웠습니다'라고 하지 않는다", async (_label, reply) => {
    const { user } = renderFooter({ counts: [counts(12, true)], deletions: [reply()] });
    await confirmDeletion(user);
    await expectAlert(/지우지 못했/);
    expect(pageText()).not.toContain(DELETED_TEXT);
    expect(pageText()).not.toContain("backend_unreachable");
  });

  it.each([
    ["퀴즈 기록은 지웠고 대화 이력이 남음", "deleted", "failed", 12, "대화"],
    ["대화 이력은 지웠고 퀴즈 기록이 남음", "failed", "deleted", null, "퀴즈 기록"],
  ])("반만 지워졌으면(503 not_fully_deleted · %s) '모두 지우지 못했다'와 남은 쪽을 알린다", async (_label, quiz, chat, deletedAttempts, remaining) => {
    const { user } = renderFooter({ counts: [counts(12, true)], deletions: [partlyDeleted(quiz, chat, deletedAttempts)] });
    await confirmDeletion(user);
    const alertText = await expectAlert(/모두 지우지 못했/);
    expect(alertText).toContain(remaining);
    expect(screen.queryAllByRole("status").map((status) => status.textContent ?? "").join(" ")).not.toMatch(/모두 지웠/);
    expect(pageText()).not.toContain("not_fully_deleted");
  });

  it("키보드만으로 — Tab 으로 단추에 가서 Enter, 확인의 '모두 지우기'에서 Enter 로 지운다", async () => {
    const { user, deleteCalls } = renderFooter({ counts: [counts(12, true)], deletions: [deletedAll()] });
    for (let pressed = 0; pressed < 10 && document.activeElement !== deleteButton(); pressed++) await user.tab();
    expect(deleteButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    const confirmation = await findConfirmation();
    const confirm = within(confirmation).getByRole("button", { name: CONFIRM_BUTTON_NAME });
    for (let pressed = 0; pressed < 10 && document.activeElement !== confirm; pressed++) await user.tab();
    expect(confirm).toHaveFocus();
    await user.keyboard("{Enter}");
    await expectStatus(/지웠습니다/);
    expect(deleteCalls()).toHaveLength(1);
  });
});

describe("내 기록 지우기 — 화면의 기록 표시", () => {
  function renderHomeParts(script: RouteScript) {
    const routes = frontRoutes(script);
    const user = userEvent.setup();
    render(<><TodayReview /><SiteFooter /></>);
    return { ...routes, user };
  }

  it("지우기에 성공하면 같은 화면의 '오늘 복습할 것' 구역이 사라진다", async () => {
    const { user } = renderHomeParts({
      reviews: [reviewResponse({ items: TWO_TOPIC_ITEMS })], counts: [counts(12, true)], deletions: [deletedAll()],
    });
    await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    await confirmDeletion(user);
    await expectStatus(/지웠습니다/);
    await waitFor(() => expect(screen.queryByRole("region", { name: REVIEW_REGION_NAME })).toBeNull());
    expect(pageText()).not.toMatch(/복습할 질문/);
  });

  it("퀴즈 기록을 지웠으면(대화 이력만 남음) 복습 구역은 사라진다", async () => {
    const { user } = renderHomeParts({
      reviews: [reviewResponse({ items: TWO_TOPIC_ITEMS })], counts: [counts(12, true)],
      deletions: [partlyDeleted("deleted", "failed", 12)],
    });
    await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    await confirmDeletion(user);
    await expectAlert(/모두 지우지 못했/);
    await waitFor(() => expect(screen.queryByRole("region", { name: REVIEW_REGION_NAME })).toBeNull());
  });

  it.each([
    ["퀴즈 기록이 남음(503 not_fully_deleted)", () => partlyDeleted("failed", "deleted", null)],
    ["지우지 못함(503 backend_unreachable)", () => fail(503, "backend_unreachable")],
  ])("%s — 복습 구역은 그대로 남는다(지워지지 않은 기록을 지운 것처럼 감추지 않는다)", async (_label, reply) => {
    const { user } = renderHomeParts({
      reviews: [reviewResponse({ items: TWO_TOPIC_ITEMS })], counts: [counts(12, true)], deletions: [reply()],
    });
    const region = await screen.findByRole("region", { name: REVIEW_REGION_NAME });
    await confirmDeletion(user);
    await expectAlert(/지우지 못했/);
    await settleNetwork();
    expect(screen.getByRole("region", { name: REVIEW_REGION_NAME })).toBe(region);
    expect(region).toHaveTextContent(/복습할 질문\s*2\s*개/);
  });
});

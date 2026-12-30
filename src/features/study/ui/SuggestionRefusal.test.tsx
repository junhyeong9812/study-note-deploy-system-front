// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { announceAccount, type Account } from "@/shared/lib/account";
import { REVIEW_ATTEMPT_ID, SUGGESTED_REVIEW, reviewItemAt, reviewTodayData, submittedReviewToday } from "@/features/review/lib/reviewFixtures.testing";
import ReviewTodayView from "@/features/review/ui/ReviewTodayView";
import { STUDY_TOPIC, studyTopicAt, submittedStudyTopic } from "@/features/study/lib/studyFixtures.testing";
import { SUGGESTED_Q1, TEST_ATTEMPT_ID, integrationAt, questionAt, quizOnSection2 } from "@/features/study/lib/studyRetrievalFixtures.testing";
import StudyTopicView from "./StudyTopicView";

/* 단계 학습과 오늘의 복습 — 채점 제안을 받지 못한 까닭(로그인 · 한도 · 바쁨)과 저장할 양이 찬 것(record_full) */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/review",
}));
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const LOGIN_GUIDE = "로그인하면 Claude 의 채점 제안을 받을 수 있습니다.";
const SESSION_ENDED_TEXT = "로그인이 풀려 이 답을 이어 갈 수 없습니다. 다시 로그인한 뒤 확정해 주세요.";
const RECORD_FULL_TEXT = "저장할 수 있는 양(50MB)을 모두 써서 저장하지 못했습니다. '내 기록 지우기'로 지우면 다시 쓸 수 있습니다.";
const MEMBER: Account = { kind: "member", login: "learner" };
const ANONYMOUS: Account = { kind: "anonymous" };
const memberReply = () => accountReply({ available: true, logged_in: true, login: "learner" });
const loggedOutReply = () => accountReply({ available: true, logged_in: false, login: null });

let suggestionReply: () => Response | Promise<Response>;
let writeReply: () => Response;
let accountAnswer: () => Response;
let stateReplies: Record<string, () => Response>;
let calls: BackendCall[];

beforeEach(() => {
  stateReplies = {};
  suggestionReply = () => backendRejection(503, "unavailable");
  writeReply = () => backendRejection(409, "record_full");
  accountAnswer = memberReply;
  ({ calls } = fakeFrontRoutes((call) => {
    const path = call.url.pathname;
    if (path === "/api/account/me") return accountAnswer();
    if (path.endsWith("/suggestions")) return suggestionReply();
    if (path === "/api/chat/history") return backendResponse(200, { success: true, data: { messages: [] } });
    if (stateReplies[path]) return stateReplies[path]();
    return call.method === "POST" ? writeReply() : backendRejection(404, "not_found");
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  announceAccount(undefined);
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
const accountCalls = () => calls.filter((call) => call.url.pathname === "/api/account/me");
const suggestionCalls = () => calls.filter((call) => call.url.pathname.endsWith("/suggestions"));
const statusText = () => screen.getAllByRole("status").map((element) => element.textContent).join(" ");
/** 확정 칸 — 제목과 요소의 radio 를 함께 품은 칸 */
const confirmStep = () => screen.getByRole("heading", { name: /^확정/ }).parentElement!;
/** 확정 칸 안의 알림 — 요소를 고르는 첫 칸보다 앞에 선다 */
function refusalText() {
  const status = within(confirmStep()).getByRole("status");
  expect(status.compareDocumentPosition(screen.getAllByRole("radiogroup")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  return status.textContent ?? "";
}
/** 확정 칸 밖(쪽 머리)의 알림 줄 */
const headText = () => screen.getAllByRole("status").filter((element) => !confirmStep().contains(element)).map((element) => element.textContent).join(" ");
const pageText = () => document.body.textContent ?? "";
const know = (account: Account) => act(() => announceAccount(account));

const SCREENS = [
  {
    screenName: "단계 학습",
    open: () => render(<StudyTopicView topic={STUDY_TOPIC} initialData={quizOnSection2(questionAt(1, "CONFIRM"))} />),
    suggested: () => submittedStudyTopic(quizOnSection2(questionAt(1, "CONFIRM", { attemptId: TEST_ATTEMPT_ID, suggestion: SUGGESTED_Q1 }))),
  },
  {
    screenName: "오늘의 복습",
    open: () => render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "CONFIRM")])} />),
    suggested: () => submittedReviewToday(reviewTodayData([reviewItemAt("elements", "CONFIRM", { attemptId: REVIEW_ATTEMPT_ID, suggestion: SUGGESTED_REVIEW })])),
  },
];

describe.each(SCREENS)("$screenName — 채점 제안을 받지 못한 까닭", ({ open, suggested }) => {
  async function openAs(account: Account | undefined) {
    if (account !== undefined) announceAccount(account);
    if (account?.kind === "anonymous") {
      accountAnswer = () => accountReply({ available: true, logged_in: false, login: null, applications_open: account.applicationsOpen === true });
    }
    open();
    await settle();
  }
  function expectSelfGradingWorks() {
    for (const choice of screen.getAllByRole("radio", { name: "있음" })) fireEvent.click(choice);
    expect(screen.getByRole("button", { name: "확정하기" })).toBeEnabled();
  }

  it("로그인하지 않은 것을 알면 청하지 않고, 까닭과 로그인하러 가는 길을 보이며, 직접 골라 확정할 수 있다", async () => {
    await openAs(ANONYMOUS);
    expect(suggestionCalls()).toHaveLength(0);
    expect(refusalText()).toContain(LOGIN_GUIDE);
    expect(screen.getByRole("link", { name: "GitHub 로 로그인" })).toHaveAttribute("href", expect.stringMatching(/^\/api\/account\/login\?return_to=/));
    expect(statusText()).not.toContain("살피는 중");
    expectSelfGradingWorks();
  });

  it("가입 신청을 받는 중이면 그 길이 신청이 될 수 있음을 말한다", async () => {
    await openAs({ kind: "anonymous", applicationsOpen: true });
    expect(screen.getByRole("link", { name: "GitHub 로 로그인 · 가입 신청" })).toBeInTheDocument();
  });

  it("로그인 기능이 꺼졌으면 청하지 않고, 갈 수 없는 로그인을 권하지 않는다", async () => {
    await openAs({ kind: "off" });
    expect(suggestionCalls()).toHaveLength(0);
    expect(pageText()).toContain("지금은 로그인을 열지 않아 Claude 의 채점 제안을 받을 수 없습니다.");
    expect(screen.queryByRole("link", { name: /로그인/ })).toBeNull();
  });

  it.each([
    ["로그인하지 않음", loggedOutReply], ["여전히 모름", () => backendRejection(503, "storage_unavailable")],
  ])("상태를 모르면 한 번 청하고, 403 login_required 면 같은 글이다 — 다시 물은 상태: %s", async (_, answer) => {
    accountAnswer = answer;
    suggestionReply = () => backendRejection(403, "login_required");
    await openAs(undefined);
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
    expect(refusalText()).toBe(`${LOGIN_GUIDE} GitHub 로 로그인`);
    expect(headText()).toBe("");
    expect(calls.filter((call) => call.url.pathname === "/api/account/me")).toHaveLength(1);   // 머리띠도 지금 상태를 보이게
    expectSelfGradingWorks();
  });

  it("살아 있지 않은 세션의 409 not_current 는 로그인 상태를 다시 물어 로그인하라고 알린다", async () => {
    accountAnswer = loggedOutReply;
    suggestionReply = () => backendRejection(409, "not_current");
    await openAs(MEMBER);
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
    expect(refusalText()).toContain("로그인이 풀려");
    expect(refusalText()).toContain(LOGIN_GUIDE);
    expect(headText()).toBe("");
  });

  it.each<[string, Account | undefined]>([["청할 때 알았다", MEMBER], ["기다리는 사이 알았다", undefined]])(
    "제안을 기다리는 사이 로그아웃되거나 정지된 403 login_required 는 로그인이 풀렸다고 알린다 — 로그인해 있던 것을 %s", async (_, first) => {
      let refuse: (response: Response) => void = () => {};
      suggestionReply = () => new Promise<Response>((resolve) => { refuse = resolve; });
      await openAs(first);
      know(MEMBER);
      accountAnswer = loggedOutReply;
      await act(async () => refuse(backendRejection(403, "login_required")));
      await settle();
      expect(suggestionCalls()).toHaveLength(1);
      expect(refusalText()).toContain(SESSION_ENDED_TEXT);
      expect(refusalText()).toContain(LOGIN_GUIDE);
      expect(screen.getByRole("link", { name: "GitHub 로 로그인" })).toBeInTheDocument();
      expect(headText()).toBe("");
    });

  it("로그인해 있던 사람의 403 login_required 뒤에 상태를 묻지 못하면 풀렸다고 단정하지 않는다", async () => {
    accountAnswer = () => backendRejection(503, "storage_unavailable");
    suggestionReply = () => backendRejection(403, "login_required");
    await openAs(MEMBER);
    expect(refusalText()).toBe(`${LOGIN_GUIDE} GitHub 로 로그인`);
  });

  it("로그인해 있던 사람의 403 login_required 뒤에 이미 다시 로그인해 있으면 한 번 더 청한다", async () => {
    suggestionReply = () => {
      suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
      return backendRejection(403, "login_required");
    };
    await openAs(MEMBER);
    expect(suggestionCalls()).toHaveLength(2);
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain("로그인이 풀려");
  });

  it.each<[string, Account | null | undefined]>([["받기 전", undefined], ["확인하지 못함", null]])(
    "로그인 상태를 모르고 청한 409 not_current 는 로그인해 있지 않으면 이어 갈 수 없다고 알리되 풀렸다고 하지 않고, 로그인한 것을 알면 한 번 더 청한다 — %s", async (_, first) => {
      accountAnswer = loggedOutReply;
      suggestionReply = () => backendRejection(409, "not_current");
      announceAccount(first);
      open();
      await settle();
      expect(refusalText()).toContain("이 답을 이어 갈 수 없습니다. 로그인하고 쓰던 답이면 다시 로그인한 뒤 확정해 주세요.");
      expect(refusalText()).toContain(LOGIN_GUIDE);
      expect(refusalText()).not.toContain("풀려");
      expect(headText()).toBe("");
      expectSelfGradingWorks();
      suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
      know(MEMBER);
      await settle();
      expect(suggestionCalls()).toHaveLength(2);
      expect(statusText()).toContain("제안을 채웠습니다");
      expect(pageText()).not.toContain("이어 갈 수 없습니다");
    });

  it("로그인 상태를 모르고 청한 409 not_current 뒤에도 상태를 묻지 못하면 로그인을 말하지 않는다", async () => {
    accountAnswer = () => backendRejection(503, "storage_unavailable");
    suggestionReply = () => backendRejection(409, "not_current");
    await openAs(undefined);
    expect(refusalText()).toBe("Claude 의 제안을 받지 못했습니다 — 요소마다 직접 골라 확정해 주세요.");
  });

  it("로그인한 사람의 409 not_current 에는 로그인하라고 하지 않는다", async () => {
    suggestionReply = () => backendRejection(409, "not_current");
    await openAs(MEMBER);
    expect(pageText()).not.toContain("로그인하면");
    expect(refusalText()).toContain("제안을 받지 못했습니다");
  });

  it("로그인하고 돌아온 것을 알면 그때 한 번 청하고 안내를 치운다", async () => {
    suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
    await openAs(ANONYMOUS);
    know(MEMBER);
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain(LOGIN_GUIDE);
  });

  it("옛 backend 가 상태를 모르는 사이에 제안을 주면, 뒤에 로그인하지 않은 것을 알아도 제안이 남고 안내가 없다", async () => {
    suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
    await openAs(undefined);
    know(ANONYMOUS);
    await settle();
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain(LOGIN_GUIDE);
  });

  it("다른 탭에서 로그인했으면 — 로그인하지 않은 것으로 알던 화면이 한 번 다시 묻고 제안을 청한다", async () => {
    suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
    announceAccount(ANONYMOUS);
    open();   // 다시 물으면 로그인한 사람이다
    await settle();
    expect(accountCalls()).toHaveLength(1);
    expect(suggestionCalls()).toHaveLength(1);
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain(LOGIN_GUIDE);
  });

  it("다시 묻지 못하면 청하지 않고 로그인 안내를 보이며, 같은 답이 또 와도 다시 묻지 않는다", async () => {
    announceAccount(ANONYMOUS);
    accountAnswer = () => backendRejection(503, "storage_unavailable");
    open();
    await settle();
    know({ ...ANONYMOUS });
    await settle();
    expect(accountCalls()).toHaveLength(1);
    expect(suggestionCalls()).toHaveLength(0);
    expect(refusalText()).toContain(LOGIN_GUIDE);
  });

  it("비로그인으로 거절된 뒤 로그인한 것을 알면 한 번 더 청하고, 기다리는 동안 로그인 안내를 치운다", async () => {
    accountAnswer = loggedOutReply;
    suggestionReply = () => backendRejection(403, "login_required");
    await openAs(undefined);
    expect(refusalText()).toContain(LOGIN_GUIDE);
    let answer: (response: Response) => void = () => {};
    suggestionReply = () => new Promise<Response>((resolve) => { answer = resolve; });
    know(MEMBER);
    await settle();
    expect(suggestionCalls()).toHaveLength(2);
    expect(refusalText()).toBe("");
    expect(headText()).toContain("살피는 중");
    await act(async () => answer(backendResponse(200, { success: true, data: suggested() })));
    await settle();
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain(LOGIN_GUIDE);
  });

  it("로그인 전에 보낸 요청의 거절이 로그인한 것을 안 뒤에 와도 한 번 더 청한다", async () => {
    let refuse: (response: Response) => void = () => {};
    suggestionReply = () => new Promise<Response>((resolve) => { refuse = resolve; });
    await openAs(undefined);
    know(MEMBER);
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
    suggestionReply = () => backendResponse(200, { success: true, data: suggested() });
    await act(async () => refuse(backendRejection(403, "login_required")));
    await settle();
    expect(suggestionCalls()).toHaveLength(2);
    expect(statusText()).toContain("제안을 채웠습니다");
    expect(pageText()).not.toContain(LOGIN_GUIDE);
  });

  it.each<[string, Account | undefined]>([["모름", undefined], ["로그인하지 않음", ANONYMOUS]])(
    "한 시도에 청하는 요청은 둘까지다 — 처음 상태: %s, 늘 login_required", async (_, first) => {
      suggestionReply = () => backendRejection(403, "login_required");
      await openAs(first);
      accountAnswer = memberReply;
      for (const account of [MEMBER, ANONYMOUS, { ...MEMBER }, { ...MEMBER }]) {
        know(account);
        await settle();
      }
      expect(suggestionCalls()).toHaveLength(2);
      expectSelfGradingWorks();
    });

  it("한 번 더 청한 것이 다른 까닭으로 거절되면 그 까닭만 보이고 더 청하지 않는다", async () => {
    accountAnswer = loggedOutReply;
    suggestionReply = () => backendRejection(403, "login_required");
    await openAs(undefined);
    suggestionReply = () => backendRejection(429, "daily_limit");
    know(MEMBER);
    await settle();
    know({ ...MEMBER });
    await settle();
    expect(suggestionCalls()).toHaveLength(2);
    expect(refusalText()).toBe("오늘 받을 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요.");
  });

  it("보던 사이에 끝난 세션의 거절은 다시 로그인해도 저절로 다시 청하지 않는다", async () => {
    accountAnswer = loggedOutReply;
    suggestionReply = () => backendRejection(409, "not_current");
    await openAs(MEMBER);
    know({ ...MEMBER });
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
  });

  it.each([
    ["daily_limit", "오늘 받을 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요."],
    ["daily_limit_all", "오늘 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요."],
    ["limit_reached", "지금 사이트 전체에서 쓸 수 있는 채점 제안을 모두 썼습니다. 스스로 채점해 주세요."],
    ["busy", "지금 Claude 가 다른 답을 살피는 중이라"],
    ["brand_new_code", "제안을 받지 못했습니다 — 요소마다 직접 골라"],
    ["toString", "제안을 받지 못했습니다 — 요소마다 직접 골라"],
  ])("429 %s — 까닭을 확정 칸의 고르는 자리에 한 번만 알리고(초점은 그대로), 로그인 상태가 다시 와도 저절로 다시 청하지 않으며, 다시 열면 한 번 청한다", async (code, text) => {
    suggestionReply = () => backendRejection(429, code);
    await openAs(MEMBER);
    expect(refusalText()).toContain(text);
    expect(headText()).toBe("");
    expect(pageText().split(text)).toHaveLength(2);
    expect(document.body).toHaveFocus();
    know({ ...MEMBER });
    await settle();
    expect(suggestionCalls()).toHaveLength(1);
    expect(pageText()).not.toContain(LOGIN_GUIDE);
    expectSelfGradingWorks();
    cleanup();
    await openAs(MEMBER);
    expect(suggestionCalls()).toHaveLength(2);
  });
});

it.each(SCREENS)("$screenName — 까닭이 늦게 와도 고르던 칸의 초점이 남고, 까닭이 들어갈 알림 칸은 먼저 서 있다", async ({ open }) => {
  let refuse = () => {};
  const gate = new Promise<void>((resolve) => { refuse = resolve; });
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
    if (String(request[0]).includes("/suggestions")) await gate;
    return answer(...request);
  });
  suggestionReply = () => backendRejection(429, "daily_limit");
  announceAccount(MEMBER);
  open();
  await settle();
  const announcer = within(confirmStep()).getByRole("status");
  expect(announcer).toBeEmptyDOMElement();
  expect(headText()).toContain("살피는 중");
  const picked = screen.getAllByRole("radio", { name: "없음" })[0];
  picked.focus();
  fireEvent.click(picked);
  refuse();
  await settle();
  expect(announcer).toHaveTextContent("오늘 받을 수 있는 채점 제안을 모두 썼습니다.");
  expect(headText()).toBe("");
  expect(picked).toHaveFocus();
  expect(picked).toBeChecked();
});

it.each([
  ["단계 학습", SCREENS[0].open, "/api/study/topic", quizOnSection2(questionAt(1, "CONFIRM"))],
  ["오늘의 복습", SCREENS[1].open, "/api/review/today", reviewTodayData([reviewItemAt("elements", "CONFIRM")])],
])("%s — 한도에 걸린 뒤 상태를 다시 받아도(저장된 제안이 없다) 저절로 다시 청하지 않는다", async (_, open, statePath, state) => {
  announceAccount(MEMBER);
  suggestionReply = () => backendRejection(429, "daily_limit");
  writeReply = () => backendRejection(409, "not_current");
  stateReplies[statePath] = () => backendResponse(200, { success: true, data: state });
  open();
  await settle();
  for (const choice of screen.getAllByRole("radio", { name: "있음" })) fireEvent.click(choice);
  fireEvent.click(screen.getByRole("button", { name: "확정하기" }));
  await settle();
  expect(calls.filter((call) => call.url.pathname === statePath)).toHaveLength(1);
  expect(suggestionCalls()).toHaveLength(1);
});

describe("저장할 수 있는 양을 모두 썼다(409 record_full) — 까닭을 알리고, 다시 내지 않고, 쓰던 글을 남긴다", () => {
  const LONG_TEXT = "남아 있어야 하는 글 — 열 글자는 넘는다";
  const openStudy = (data: Parameters<typeof StudyTopicView>[0]["initialData"]) => render(<StudyTopicView topic={STUDY_TOPIC} initialData={data} />);
  it.each([
    ["예측", () => openStudy(studyTopicAt("start")), "내 예측", "예측 내기", "/api/study/predictions"],
    ["단계 학습의 답", () => openStudy(quizOnSection2(questionAt(1, "ANSWER"))), "내 답", "답 내기", "/api/study/answers"],
    ["힌트의 초안", () => openStudy(quizOnSection2(questionAt(1, "ANSWER"))), "내 답", "힌트 보기", "/api/study/hints"],
    ["연결 쓰기", () => openStudy(integrationAt("CONNECT")), "연결 쓰기 1", "연결 쓰기 내기", "/api/study/connections"],
    ["복습의 답", () => render(<ReviewTodayView initialData={reviewTodayData([reviewItemAt("elements", "ANSWER")])} />), "내 답", "답 내기", "/api/review/answers"],
  ])("%s", async (_, open, label, submitName, path) => {
    announceAccount(MEMBER);
    open();
    fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value: LONG_TEXT } });
    fireEvent.click(screen.getByRole("button", { name: submitName }));
    await settle();
    expect(statusText()).toContain(RECORD_FULL_TEXT);
    expect(calls.filter((call) => call.url.pathname === path)).toHaveLength(1);
    expect(screen.getByText(RECORD_FULL_TEXT)).toHaveFocus();   // 긴 쪽의 머리에 있는 알림이 보이게
    expect(screen.getByRole("textbox", { name: label })).toHaveValue(LONG_TEXT);
    expect(screen.getByRole("button", { name: submitName })).toBeEnabled();
  });

  it("대조의 글", async () => {
    announceAccount(MEMBER);
    openStudy(studyTopicAt("predicted2"));
    fireEvent.click(screen.getByRole("button", { name: "달랐다" }));
    fireEvent.change(screen.getByRole("textbox", { name: /어디서 왜 달랐나/ }), { target: { value: LONG_TEXT } });
    fireEvent.click(screen.getByRole("button", { name: "대조 내기" }));
    await settle();
    expect(statusText()).toContain(RECORD_FULL_TEXT);
    expect(screen.getByRole("textbox", { name: /어디서 왜 달랐나/ })).toHaveValue(LONG_TEXT);
  });
});

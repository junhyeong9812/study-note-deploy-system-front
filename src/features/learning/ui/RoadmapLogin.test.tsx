// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { callsTo, envelope, learningPathsData, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { setRoadmapDraft } from "@/features/learning/lib/roadmapConversation";
import { announceAccount } from "@/shared/lib/account";
import SiteFooter from "@/shared/ui/SiteFooter";
import LearningPathsView from "./LearningPathsView";

/* 로드맵에게 묻기 — 로그인한 사람만 묻는다: 로그인 안내 · 401 · 끝난 세션 · 사이트 전체의 한도 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn",
}));

const MESSAGES = "/api/learning/roadmap/messages";
const QUESTIONS = "/api/learning/roadmap/questions";
const ACCOUNT = "/api/account/me";
const LOGIN_GUIDE = "로그인하면 로드맵에게 물을 수 있습니다.";
const OLD_CONVERSATION = [{ role: "user", content: "앞서 한 질문" }, { role: "assistant", content: "앞서 받은 답", recommendations: [] }];
const conversation = (messages: unknown[] = [], progress = "loaded") => envelope({ available: true, progress, messages });
const memberReply = () => envelope({ available: true, logged_in: true, login: "learner" });
const loggedOutReply = () => envelope({ available: true, logged_in: false, login: null });

let replies: Record<string, SiteReply>;
let calls: SiteCall[];
beforeEach(() => {
  replies = { [MESSAGES]: () => conversation(OLD_CONVERSATION), [QUESTIONS]: () => rejection(401, "login_required"), [ACCOUNT]: loggedOutReply };
  ({ calls } = stubSiteFetch(new Proxy({}, { get: (_, path: string) => replies[path] })));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  setRoadmapDraft("");
  announceAccount(undefined);
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
async function openPanel(): Promise<HTMLElement> {
  render(<><LearningPathsView data={learningPathsData()} /><SiteFooter /></>);
  fireEvent.click(await screen.findByRole("button", { name: "로드맵에게 묻기" }));
  await settle();
  return screen.getByRole("region", { name: "로드맵에게 묻기" });
}
async function ask(question: string) {
  fireEvent.change(screen.getByLabelText("질문"), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
  await settle();
}
const showTabAgain = async () => { act(() => { document.dispatchEvent(new Event("visibilitychange")); }); await settle(); };

describe("로그인하지 않았다", () => {
  it("질문 칸 대신 로그인하러 가는 길이 있고, 전에 나눈 대화는 그대로 보인다", async () => {
    const panel = await openPanel();
    expect(panel).toHaveTextContent(LOGIN_GUIDE);
    expect(within(panel).getByRole("link", { name: "GitHub 로 로그인" })).toHaveAttribute("href", expect.stringMatching(/^\/api\/account\/login\?return_to=/));
    expect(within(panel).getByText("앞서 받은 답")).toBeInTheDocument();
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect(within(panel).queryByRole("button", { name: "다음에 뭘 할까?" })).toBeNull();
    expect(callsTo(calls, QUESTIONS)).toHaveLength(0);
  });

  it("학습 기록도 없으면 시작 안내와 로그인 안내가 함께 있다", async () => {
    replies[MESSAGES] = () => conversation([], "none");
    const panel = await openPanel();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
    expect(panel).toHaveTextContent(LOGIN_GUIDE);
  });

  it("다른 탭에서 로그인하고 돌아오면 질문 칸이 선다", async () => {
    const panel = await openPanel();
    replies[ACCOUNT] = memberReply;
    await showTabAgain();
    expect(within(panel).getByLabelText("질문")).toBeEnabled();
    expect(panel).not.toHaveTextContent(LOGIN_GUIDE);
  });
});

describe("로그인하지 않은 사람이 로그인했다", () => {
  it("앞의 대화와 진행을 치운다 — 새 대화를 받지 못해도 되살리지 않는다", async () => {
    const panel = await openPanel();
    expect(within(panel).getByText("앞서 받은 답")).toBeInTheDocument();
    replies[ACCOUNT] = memberReply;
    replies[MESSAGES] = () => rejection(503, "storage_unavailable");
    await showTabAgain();
    expect(within(panel).queryByText("앞서 받은 답")).toBeNull();
    expect(panel).not.toHaveTextContent("끝낸 주제 20");
  });

  it.each([["같은 사람", "learner", "다음은?"], ["다른 사람", "next", ""]])(
    "세션이 끝나 보내지 못한 질문은 그 사람에게만 남는다 — 다시 로그인한 %s", async (_, login, expected) => {
      replies[ACCOUNT] = memberReply;
      const panel = await openPanel();
      replies[ACCOUNT] = loggedOutReply;
      await ask("다음은?");
      expect(panel).toHaveTextContent("보내지 못한 질문: 다음은?");
      replies[ACCOUNT] = () => envelope({ available: true, logged_in: true, login });
      await showTabAgain();
      expect(within(panel).getByLabelText("질문")).toHaveValue(expected);
      expect(within(panel).getByRole("status")).toBeEmptyDOMElement();
    });
});

it("답을 기다리는 사이 로그인하지 않은 것을 알고 로그인했으면, 버려질 질문을 입력 칸에 돌려놓는다", async () => {
  replies[ACCOUNT] = () => rejection(503, "storage_unavailable");
  replies[QUESTIONS] = () => new Promise<Response>(() => {});
  const panel = await openPanel();
  await ask("다음은?");
  replies[ACCOUNT] = loggedOutReply;
  await showTabAgain();
  replies[ACCOUNT] = memberReply;
  await showTabAgain();
  expect(within(panel).getByLabelText("질문")).toBeEnabled();
  expect(within(panel).getByLabelText("질문")).toHaveValue("다음은?");
});

it("로그인하기 전에 쓴 글은 로그인한 사람의 것이 된다 — 그 뒤 다른 계정으로 바뀌면 지운다", async () => {
  replies[ACCOUNT] = () => rejection(503, "storage_unavailable");
  const panel = await openPanel();
  await ask("다음은?");
  replies[ACCOUNT] = memberReply;
  await showTabAgain();
  expect(within(panel).getByLabelText("질문")).toHaveValue("다음은?");
  replies[ACCOUNT] = () => envelope({ available: true, logged_in: true, login: "next" });
  await showTabAgain();
  expect(within(panel).getByLabelText("질문")).toHaveValue("");
});

it("로그아웃하면 쓰던 글이 남지 않는다", async () => {
  replies[ACCOUNT] = memberReply;
  const panel = await openPanel();
  fireEvent.change(within(panel).getByLabelText("질문"), { target: { value: "쓰던 글" } });
  replies[ACCOUNT] = loggedOutReply;
  await showTabAgain();
  expect(panel).toHaveTextContent(LOGIN_GUIDE);
  expect(panel).not.toHaveTextContent("쓰던 글");
  replies[ACCOUNT] = memberReply;
  await showTabAgain();
  expect(within(panel).getByLabelText("질문")).toHaveValue("");
});

describe("질문 칸이 로그인 안내로 바뀔 때의 초점", () => {
  const guide = () => screen.getByText(LOGIN_GUIDE, { exact: false });
  let refuse: (response: Response) => void;
  async function sendFrom(pressed: (panel: HTMLElement) => HTMLElement) {
    replies[QUESTIONS] = () => new Promise<Response>((resolve) => { refuse = resolve; });
    replies[ACCOUNT] = memberReply;
    const panel = await openPanel();
    replies[ACCOUNT] = loggedOutReply;
    fireEvent.change(within(panel).getByLabelText("질문"), { target: { value: "다음은?" } });
    pressed(panel).focus();
    fireEvent.submit(within(panel).getByLabelText("질문").closest("form")!);
    await settle();
  }
  const refuseNow = async () => { await act(async () => refuse(rejection(401, "login_required"))); await settle(); };

  it("칸 안에서 보냈으면 안내로 옮긴다", async () => {
    await sendFrom((panel) => within(panel).getByLabelText("질문"));
    await refuseNow();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(guide());
  });

  it("기다리는 동안 다른 곳을 눌렀으면 옮기지 않는다", async () => {
    await sendFrom((panel) => within(panel).getByLabelText("질문"));
    fireEvent.pointerDown(document.body);
    await refuseNow();
    expect(guide()).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("칸 밖의 초점은 빼앗지 않는다", async () => {
    await sendFrom(() => screen.getByRole("button", { name: "내 기록 지우기" }));
    await refuseNow();
    expect(guide()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "내 기록 지우기" })).toHaveFocus();
  });

  it("쓰던 중에 로그아웃한 것을 알게 돼도 안내로 옮긴다", async () => {
    replies[ACCOUNT] = memberReply;
    const panel = await openPanel();
    within(panel).getByLabelText("질문").focus();
    replies[ACCOUNT] = loggedOutReply;
    await showTabAgain();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(guide());
  });

  it("처음부터 로그인하지 않았으면 초점을 옮기지 않는다", async () => {
    await openPanel();
    expect(guide()).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});

describe("로그인 상태를 모른다", () => {
  beforeEach(() => { replies[ACCOUNT] = () => rejection(503, "storage_unavailable"); });

  it("물을 수 있고, 401 이면 같은 안내로 바뀌며 보내지 못한 질문과 대화가 남는다", async () => {
    const panel = await openPanel();
    await ask("다음은?");
    expect(callsTo(calls, QUESTIONS)).toHaveLength(1);
    expect(panel).toHaveTextContent(LOGIN_GUIDE);
    expect(panel).toHaveTextContent("보내지 못한 질문: 다음은?");
    expect(within(panel).getByText("앞서 받은 답")).toBeInTheDocument();
    expect(within(panel).queryByRole("textbox")).toBeNull();
    await showTabAgain();
    expect(callsTo(calls, QUESTIONS)).toHaveLength(1);
    replies[ACCOUNT] = memberReply;
    await showTabAgain();
    expect(within(panel).getByLabelText("질문")).toBeEnabled();
    expect(within(panel).getByLabelText("질문")).toHaveValue("다음은?");   // 로그인한 뒤 그대로 보낼 수 있다
    expect(within(panel).getByRole("status")).toBeEmptyDOMElement();
  });

  it("보내기 직전에 로그인하지 않은 것을 알게 되면 보내지 않는다", async () => {
    const panel = await openPanel();
    replies[ACCOUNT] = loggedOutReply;
    await ask("다음은?");
    expect(callsTo(calls, QUESTIONS)).toHaveLength(0);
    expect(panel).toHaveTextContent(LOGIN_GUIDE);
    expect(panel).toHaveTextContent("보내지 못한 질문: 다음은?");
  });
});

it("보던 사이에 세션이 끝났으면 401 뒤에 그 사람의 대화와 진행을 치우고 로그인하라고 알린다", async () => {
  replies[ACCOUNT] = memberReply;
  const panel = await openPanel();
  replies[ACCOUNT] = loggedOutReply;
  replies[MESSAGES] = () => conversation([], "none");
  await ask("다음은?");
  expect(panel).toHaveTextContent(LOGIN_GUIDE);
  expect(panel).toHaveTextContent("보내지 못한 질문: 다음은?");
  expect(within(panel).queryByText("앞서 받은 답")).toBeNull();
  expect(panel).not.toHaveTextContent("끝낸 주제 20");
});

it("사이트 전체의 한도 — 까닭을 알리고, 질문은 입력 칸에 남고, 저절로 다시 보내지 않는다", async () => {
  replies[ACCOUNT] = memberReply;
  replies[QUESTIONS] = () => rejection(429, "daily_limit_all");
  const panel = await openPanel();
  await ask("다음은?");
  expect(within(panel).getByRole("status")).toHaveTextContent("오늘 사이트 전체에서 물을 수 있는 횟수를 모두 썼습니다. 내일 다시 열립니다.");
  expect(within(panel).getByLabelText("질문")).toHaveValue("다음은?");
  await showTabAgain();
  expect(callsTo(calls, QUESTIONS)).toHaveLength(1);
});

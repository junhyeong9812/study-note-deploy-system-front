// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { callsTo, envelope, learningPathsData, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { setRoadmapDraft } from "@/features/learning/lib/roadmapConversation";
import { announceAccount, type Account } from "@/shared/lib/account";
import SiteFooter, { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import LearningPathsView from "./LearningPathsView";

/* 로드맵에게 묻기 — 기다리는 사이의 변화(사람 · 기록 · 연결 · 쪽)와 입력 칸의 초점 · 길이 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn",
}));

const MESSAGES = "/api/learning/roadmap/messages";
const QUESTIONS = "/api/learning/roadmap/questions";
const exchange = (question: string, answer: string) => [{ role: "user", content: question }, { role: "assistant", content: answer, recommendations: [] }];
const conversation = (messages: unknown[] = [], progress = "loaded") => envelope({ available: true, progress, messages });
const answered = (changes: object = {}) => envelope({ answer: "늦게 온 답", truncated: false, saved: true, recommendations: [], ...changes });
const accountReply = (account: Account) => envelope(account.kind === "off" ? { available: false, logged_in: false, login: null }
  : { available: true, logged_in: account.kind === "member", login: account.kind === "member" ? account.login : null });

let replies: Record<string, SiteReply>;
let calls: SiteCall[];
let reply: (response: Response) => void;

beforeEach(() => {
  replies = {
    [MESSAGES]: () => conversation(), [QUESTIONS]: () => new Promise<Response>((resolve) => { reply = resolve; }),
    "/api/account/me": () => accountReply({ kind: "member", login: "learner" }),
  };
  ({ calls } = stubSiteFetch(new Proxy({}, { get: (_, path: string) => replies[path] })));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  setRoadmapDraft("");
  announceAccount(undefined);
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
async function openPanel() {
  render(<><LearningPathsView data={learningPathsData()} /><SiteFooter /></>);
  const toggle = await screen.findByRole("button", { name: "로드맵에게 묻기" });
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  await settle();
}
const input = () => screen.getByLabelText("질문");
const panelStatus = () => screen.getByRole("region", { name: "로드맵에게 묻기" }).querySelector("[role=status]")!;
function ask(question: string) {
  fireEvent.change(input(), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
}
const showTabAgain = async () => { act(() => { document.dispatchEvent(new Event("visibilitychange")); }); await settle(); };
const answer = async (response: Response) => { await act(async () => reply(response)); await settle(); };

describe("기다리는 사이 방문자가 바뀌면 앞사람의 것은 버린다", () => {
  const switchAccount = async () => { replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" }); await showTabAgain(); };
  const deleteRecords = async () => { act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); }); await settle(); };
  it.each<[string, () => Promise<void>, () => Response]>([
    ["다른 계정으로 바뀜 · 답", switchAccount, () => answered()], ["다른 계정으로 바뀜 · 저장되지 않은 답", switchAccount, () => answered({ saved: false })],
    ["다른 계정으로 바뀜 · 거절", switchAccount, () => rejection(429, "claude_busy")], ["기록 지우기 · 답", deleteRecords, () => answered({ saved: false })],
  ])("%s", async (_, change, response) => {
    await openPanel();
    ask("앞사람의 질문");
    fireEvent.change(input(), { target: { value: "앞사람이 쓰던 글" } });
    await change();
    expect(screen.queryByText("앞사람의 질문")).toBeNull();
    expect(input()).toBeEnabled();
    await answer(response());
    expect(screen.queryByText("앞사람의 질문")).toBeNull();
    expect(screen.queryByText("늦게 온 답")).toBeNull();
    expect(input()).toHaveValue("");
    expect(panelStatus()).toBeEmptyDOMElement();
  });

  it("탭으로 돌아온 적이 없어도 저장되지 않은 답이 오면 사람을 확인하고, 바뀌었으면 버린다", async () => {
    await openPanel();
    ask("앞사람의 질문");
    replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" });
    await answer(answered({ saved: false }));
    expect(screen.queryByText("늦게 온 답")).toBeNull();
  });

  it("칸이 없는 쪽에 다녀오는 사이 다른 계정으로 바뀌었으면 돌아와도 앞사람의 질문이 없다", async () => {
    await openPanel();
    ask("앞사람의 질문");
    cleanup();
    replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" });
    announceAccount({ kind: "member", login: "next" });
    await openPanel();
    expect(screen.queryByText("앞사람의 질문")).toBeNull();
    expect(screen.getByText(/끝낸 주제 20/)).toBeInTheDocument();   // 쪽도 새로 받았다 — 진행은 지금 사람의 것
  });

  it.each(["visitor_changed", "no_record"])("409 %s 로 안 것이면 돌려놓은 질문은 남는다", async (code) => {
    await openPanel();
    ask("다시 보낼 질문");
    await answer(rejection(409, code));
    expect(input()).toHaveValue("다시 보낼 질문");
    expect(panelStatus()).not.toBeEmptyDOMElement();
    // 그 뒤에 다른 계정인 것을 알게 돼도 남는다
    replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" });
    await showTabAgain();
    expect(input()).toHaveValue("다시 보낼 질문");
  });

  it("다른 탭에서 기록을 지웠으면(progress none) 받은 답이 모두 사라진다", async () => {
    await openPanel();
    ask("질문");
    await answer(answered({ saved: false }));
    expect(screen.getByText("늦게 온 답")).toBeInTheDocument();
    replies[MESSAGES] = () => conversation([], "none");
    await showTabAgain();
    expect(screen.queryByText("늦게 온 답")).toBeNull();
    expect(screen.getByRole("link", { name: "첫 경로 보기: architecture" })).toBeInTheDocument();
  });
});

describe("대화를 다시 받지 못한다", () => {
  it.each<[string, SiteReply]>([["unavailable", () => conversation([], "unavailable")], ["503", () => rejection(503, "storage_unavailable")]])(
    "%s — 보이던 대화는 그대로 두고 까닭을 알린다", async (_, failing) => {
      replies[MESSAGES] = () => conversation(exchange("앞 질문", "앞 답"));
      await openPanel();
      replies[MESSAGES] = failing;
      await showTabAgain();
      expect(screen.getByText("앞 답")).toBeInTheDocument();
      expect(panelStatus()).toHaveTextContent("다시 읽지 못해");
      expect(input()).toBeEnabled();
    });

  it("'다시 불러오기'는 부르는 중과 또 실패했음을 알린다", async () => {
    replies[MESSAGES] = () => conversation([], "unavailable");
    await openPanel();
    expect(panelStatus()).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(panelStatus()).toHaveTextContent("불러오는 중");
    await settle();
    expect(panelStatus()).toHaveTextContent("이번에도 불러오지 못했습니다");
    replies[MESSAGES] = () => conversation();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await settle();
    expect(input()).toBeEnabled();
    expect(panelStatus()).toBeEmptyDOMElement();
  });
});

describe("읽지 못함과 빈 대화", () => {
  it("대화가 아직 없는 사람이 다시 받다 읽지 못하면 질문 칸과 쓰던 글을 두고 까닭만 알린다", async () => {
    await openPanel();
    fireEvent.change(input(), { target: { value: "쓰던 글" } });
    replies[MESSAGES] = () => conversation([], "unavailable");
    await showTabAgain();
    expect(input()).toHaveValue("쓰던 글");
    expect(panelStatus()).toHaveTextContent("다시 읽지 못해");
  });

  it("사람이 바뀐 직후에 읽지 못하면 앞사람의 진행으로 묻게 두지 않는다", async () => {
    await openPanel();
    replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" });
    replies[MESSAGES] = () => conversation([], "unavailable");
    await showTabAgain();
    expect(screen.queryByLabelText("질문")).toBeNull();
    expect(screen.getByRole("button", { name: "다시 불러오기" })).toBeInTheDocument();
  });
});

describe("끊긴 뒤 답이 늦게 저장된다", () => {
  const recheck = async () => { fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" })); await settle(); };
  async function disconnect() {
    await openPanel();
    ask("복습은?");
    await answer(rejection(503, "backend_unreachable"));
    expect(panelStatus()).toHaveTextContent("늦게 저장될 수 있으니");
  }
  it("다시 불러와 답이 들어 있으면 돌려놓은 질문과 글을 치우고, 없으면 아직 없다고 알린다", async () => {
    await disconnect();
    const loads = callsTo(calls, MESSAGES).length;
    await settle();
    expect(callsTo(calls, MESSAGES)).toHaveLength(loads);   // 저절로 되풀이해 묻지 않는다
    await recheck();
    expect(panelStatus()).toHaveTextContent("아직 답이 저장되지 않았습니다");
    expect(input()).toHaveValue("복습은?");
    replies[MESSAGES] = () => conversation([...exchange("복습은?", "늦게 저장된 답"), ...exchange("다른 탭의 질문", "다른 답")]);
    await recheck();
    expect(screen.getByText("늦게 저장된 답")).toBeInTheDocument();
    expect(input()).toHaveValue("");
    expect(panelStatus()).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: "다시 불러오기" })).toBeNull();
  });

  it("그 사이 고친 질문은 치우지 않는다", async () => {
    await disconnect();
    fireEvent.change(input(), { target: { value: "복습은? 내일 말고" } });
    replies[MESSAGES] = () => conversation(exchange("복습은?", "늦게 저장된 답"));
    await recheck();
    expect(screen.getByText("늦게 저장된 답")).toBeInTheDocument();
    expect(input()).toHaveValue("복습은? 내일 말고");
  });

  it("다른 쪽에 다녀와도 답이 들어 있으면 돌려놓은 질문을 치운다", async () => {
    await disconnect();
    cleanup();
    replies[MESSAGES] = () => conversation(exchange("복습은?", "늦게 저장된 답"));
    await openPanel();
    expect(input()).toHaveValue("");
    expect(panelStatus()).toBeEmptyDOMElement();
  });

  it("거절에는 '다시 불러오기'가 없다", async () => {
    await openPanel();
    ask("복습은?");
    await answer(rejection(429, "claude_busy"));
    expect(screen.queryByRole("button", { name: "다시 불러오기" })).toBeNull();
  });
});

it("바뀐 사람이라 답을 버릴 때 대화를 다시 받고, 새 사람이 쓰던 글은 둔다", async () => {
  await openPanel();
  ask("로그인하기 전의 질문");
  replies["/api/account/me"] = () => accountReply({ kind: "member", login: "next" });
  await showTabAgain();
  fireEvent.change(input(), { target: { value: "새로 쓰는 글" } });
  replies[MESSAGES] = () => conversation(exchange("서버가 준 질문", "지금 사람의 대화"));
  await answer(answered());
  expect(screen.getByText("지금 사람의 대화")).toBeInTheDocument();
  expect(screen.queryByText("늦게 온 답")).toBeNull();
  expect(input()).toHaveValue("새로 쓰는 글");
});

describe("보낼 때 누구인지 몰랐다", () => {
  const unknown = () => rejection(503, "storage_unavailable");
  async function askUnknown(after: SiteReply, changes: object) {
    replies["/api/account/me"] = unknown;
    await openPanel();
    ask("질문");
    await settle();
    replies["/api/account/me"] = after;
    await answer(answered(changes));
  }
  it.each<[string, SiteReply]>([["여전히 모름", unknown], ["이제 앎", () => accountReply({ kind: "member", login: "next" })]])(
    "%s — 저장되지 않은 답은 붙이지 않고 까닭을 알리며 질문을 돌려놓는다", async (_, after) => {
      await askUnknown(after, { saved: false });
      expect(screen.queryByText("늦게 온 답")).toBeNull();
      expect(panelStatus()).toHaveTextContent("보여 줄 수 없습니다");
      expect(input()).toHaveValue("질문");
    });
  it("로그인 기능이 꺼져 있으면 바뀔 사람이 없어 답을 보인다", async () => {
    await askUnknown(() => accountReply({ kind: "off" }), { saved: false });
    expect(screen.getByText("늦게 온 답")).toBeInTheDocument();
  });
  it("저장된 답은 그대로 보인다", async () => {
    await askUnknown(unknown, { saved: true });
    expect(screen.getByText("늦게 온 답")).toBeInTheDocument();
  });
  it("보내기 직전에 다시 물어 알게 되면 그 사람과 견준다", async () => {
    replies["/api/account/me"] = unknown;
    await openPanel();
    replies["/api/account/me"] = () => accountReply({ kind: "member", login: "learner" });
    ask("질문");
    await settle();
    await answer(answered({ saved: false }));
    expect(screen.getByText("늦게 온 답")).toBeInTheDocument();
  });
});

describe("연결이 끊긴 뒤 답이 저장됐는지 본다", () => {
  const disconnections: [string, () => Response][] = [
    ["중계의 backend_unreachable", () => rejection(503, "backend_unreachable")], ["앞단의 HTML 504", () => new Response("<html>504</html>", { status: 504 })],
  ];
  it.each(disconnections)("%s — 새로 붙은 질문과 답이 있으면 답으로 다룬다", async (_, response) => {
    await openPanel();
    ask("복습은?");
    replies[MESSAGES] = () => conversation(exchange("복습은?", "저장된 답"));
    await answer(response());
    expect(screen.getByText("저장된 답")).toBeInTheDocument();
    expect(input()).toHaveValue("");
    expect(panelStatus()).toBeEmptyDOMElement();
    expect(callsTo(calls, MESSAGES)).toHaveLength(2);
  });

  it("예전에 한 같은 질문은 이번 답이 아니다", async () => {
    replies[MESSAGES] = () => conversation(exchange("복습은?", "예전 답"));
    await openPanel();
    ask("복습은?");
    await answer(disconnections[0][1]());
    expect(input()).toHaveValue("복습은?");
    expect(panelStatus()).toHaveTextContent("답을 받지 못했습니다");
  });

  it("항목 수가 상한(40)에 차서 길이가 같아도 밀린 대화의 새 답을 알아본다", async () => {
    const full = Array.from({ length: 20 }, (_, index) => exchange(`질문 ${index}`, `답 ${index}`)).flat();
    replies[MESSAGES] = () => conversation(full);
    await openPanel();
    ask("복습은?");
    replies[MESSAGES] = () => conversation([...full.slice(2), ...exchange("복습은?", "저장된 답")]);
    await answer(disconnections[0][1]());
    expect(screen.getByText("저장된 답")).toBeInTheDocument();
    expect(input()).toHaveValue("");
  });

  it("다른 거절에는 다시 조회하지 않는다", async () => {
    await openPanel();
    ask("질문");
    await answer(rejection(429, "claude_busy"));
    expect(callsTo(calls, MESSAGES)).toHaveLength(1);
  });
});

it("떠나 있는 동안 온 저장되지 않은 답은 대화의 맨 뒤에 있다", async () => {
  replies[MESSAGES] = () => conversation(exchange("앞 질문", "앞 답"));
  await openPanel();
  ask("뒤 질문");
  cleanup();
  await answer(answered({ saved: false }));
  await openPanel();
  const log = screen.queryByRole("log") ?? (fireEvent.click(screen.getByRole("button", { name: "로드맵에게 묻기" })), screen.getByRole("log"));
  expect([...log.querySelectorAll("p")].map((paragraph) => paragraph.textContent).slice(0, 4)).toEqual(["앞 질문", "앞 답", "뒤 질문", "늦게 온 답"]);
});

describe("입력 칸", () => {
  async function askFocused() {
    await openPanel();
    fireEvent.change(input(), { target: { value: "질문" } });
    input().focus();
    fireEvent.submit(input().closest("form")!);
    // 브라우저는 잠근 칸의 초점을 거둔다 — jsdom 은 두므로 초점을 받은 요소를 없애 같은 상태로 만든다
    const elsewhere = document.body.appendChild(document.createElement("button"));
    elsewhere.focus();
    elsewhere.remove();
    expect(document.body).toHaveFocus();
  }
  it("이 칸에서 보내고 아무것도 누르지 않았으면 초점을 돌려준다", async () => {
    await askFocused();
    await answer(answered());
    expect(input()).toHaveFocus();
  });
  it.each(["pointerDown", "keyDown"] as const)("기다리는 동안 %s 가 있었으면 초점을 옮기지 않는다", async (event) => {
    await askFocused();
    fireEvent[event](document.body);
    await answer(answered());
    expect(document.body).toHaveFocus();
  });
  it("초점이 칸 밖에 있을 때 보냈으면 옮기지 않는다", async () => {
    await openPanel();
    ask("질문");
    await answer(answered());
    expect(document.body).toHaveFocus();
  });
  it("1,000자까지는 보내고, 넘으면 자르지 않은 채 알리고 막는다(코드 포인트로 센다)", async () => {
    await openPanel();
    fireEvent.change(input(), { target: { value: "🙂".repeat(1_000) } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "보내기" })).toBeEnabled();
    fireEvent.change(input(), { target: { value: "가".repeat(1_001) } });
    expect(input()).toHaveValue("가".repeat(1_001));
    expect(input()).not.toHaveAttribute("maxlength");
    expect(screen.getByRole("alert")).toHaveTextContent("1000자를 넘어 보낼 수 없습니다");
    expect(screen.getByRole("button", { name: "보내기" })).toBeDisabled();
    fireEvent.submit(input().closest("form")!);
    expect(callsTo(calls, QUESTIONS)).toHaveLength(0);
  });
});

describe("고지", () => {
  const footerText = () => screen.getByRole("contentinfo").textContent;
  it("칸이 서면 푸터의 저장 고지와 지우기 확인이 로드맵 대화를 말한다", async () => {
    replies["/api/account/me"] = () => accountReply({ kind: "anonymous" });
    replies["/api/quiz/my-records"] = () => envelope({ quiz_attempts: 1, reading_marks: 0, chat_history: true });
    await openPanel();
    expect(footerText()).toContain("읽음 표시와 문서 질문 · 로드맵 대화를 서버에 저장합니다");
    fireEvent.click(screen.getByRole("button", { name: "내 기록 지우기" }));
    expect(await screen.findByText(/퀴즈 기록 1개와 문서 질문 · 로드맵 대화 이력을 지웁니다/)).toBeInTheDocument();
  });
  it("로그인한 사람의 질문 칸 아래에 Claude 에 보내는 것을 적는다", async () => {
    await openPanel();
    expect(screen.getByText(/지금 경로의 주제마다의 상태와 답한 수 · 맞은 수/)).toBeInTheDocument();
  });
  it("꺼졌으면 지금의 글 그대로다", async () => {
    replies[MESSAGES] = () => envelope({ available: false, progress: "loaded", messages: [] });
    render(<><LearningPathsView data={learningPathsData()} /><SiteFooter /></>);
    await settle();
    expect(footerText()).toContain("읽음 표시와 문서 질문 대화를 서버에 저장합니다");
    expect(footerText()).not.toContain("로드맵");
  });
  it("빈 알림 자리도 늘 있고 스타일이 감추지 않는다 — 감춰 두면 처음 들어온 글을 읽어 주지 않을 수 있다", async () => {
    await openPanel();
    expect(panelStatus()).toBeEmptyDOMElement();
    // 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다
    const statusRules = readFileSync("src/features/learning/ui/RoadmapAgentPanel.module.css", "utf8").match(/\.status[^{]*\{[^}]*\}/g) ?? [];
    expect(statusRules.length).toBeGreaterThan(0);
    expect(statusRules.join()).not.toMatch(/display|visibility/);
  });
});

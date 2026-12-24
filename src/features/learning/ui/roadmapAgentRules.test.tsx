// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
// @ts-expect-error — @types/react-dom 을 두지 않는다
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { accountReply, backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { learningPathsData } from "@/shared/api/fakeLearningBackend.testing";
import { setRoadmapDraft } from "@/features/learning/lib/roadmapConversation";
import { announceAccount } from "@/shared/lib/account";
import SiteFooter, { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import LearningPathsView from "./LearningPathsView";

/* `/learn` 의 "로드맵에게 묻기"가 지킬 것 — 설계(로드맵 에이전트 2절 · 3.3 · 4.1 · 불변식 I2 · I11 ~ I13)에서 뽑았다.
 * `RoadmapAgentPanel.test.tsx` 가 이미 지키는 경우는 여기서 되풀이하지 않는다. */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn",
}));

const PANEL = "로드맵에게 묻기";
const MESSAGES = "/api/learning/roadmap/messages";
const QUESTIONS = "/api/learning/roadmap/questions";
const ANSWERING = "Claude 가 답을 쓰는 중입니다";
const NOT_SAVED = /다시 열면 이 답이 보이지 않습니다/;
const TRUNCATED = /뒷부분을 잘랐습니다/;

type Reply = () => Response | Promise<Response>;
const succeeded = (data: unknown) => backendResponse(200, { success: true, data });
const conversation = (messages: unknown[] = [], progress = "loaded") => succeeded({ available: true, progress, messages });
const answered = (changes: object = {}) => succeeded({ answer: "새 답", truncated: false, saved: true, recommendations: [], ...changes });
const assistantSaid = (content: string) => ({ role: "assistant", content, recommendations: [] });
const userSaid = (content: string) => ({ role: "user", content });
const member = (login: string) => accountReply({ available: true, logged_in: true, login });
const loggedOut = () => accountReply({ available: true, logged_in: false, login: null });

let messagesReply: Reply;
let questionsReply: Reply;
let accountAnswer: Reply;
let calls: BackendCall[];
/** 아직 답하지 않은 가짜 — 칸의 상태가 모듈에 있어, 시험이 끝날 때 모두 답해 다음 시험에 기다리는 질문을 남기지 않는다 */
let unanswered: (() => void)[];

beforeEach(() => {
  messagesReply = () => conversation();
  questionsReply = () => answered();
  accountAnswer = () => accountReply();
  unanswered = [];
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  ({ calls } = fakeFrontRoutes((call) => {
    switch (call.url.pathname) {
      case MESSAGES: return messagesReply();
      case QUESTIONS: return questionsReply();
      case "/api/account/me": return accountAnswer();
      default: return backendRejection(404, "not_found");
    }
  }));
});
afterEach(async () => {
  for (const finish of unanswered) finish();
  await settle();
  cleanup();
  setRoadmapDraft("");
  announceAccount(undefined);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 이미 온 답이 화면에 닿을 때까지 작업 줄을 비운다 — "보이지 않는다"를 볼 때는 답이 닿은 뒤여야 한다 */
async function settle(): Promise<void> {
  await act(async () => { for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setImmediate(resolve)); });
}
/** 시험이 고른 때에 답하는 가짜 */
function heldReply(): { reply: Reply; answer: (response: Response) => Promise<void> } {
  let resolveReply: (response: Response) => void = () => undefined;
  const held = new Promise<Response>((resolve) => { resolveReply = resolve; });
  unanswered.push(() => resolveReply(backendRejection(503, "claude_unavailable")));
  return { reply: () => held, answer: async (response) => { resolveReply(response); await settle(); } };
}

const callsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname);
const sentQuestions = () => callsTo(QUESTIONS).map((call) => (JSON.parse(call.body) as { question: string }).question);
const view = (data = learningPathsData()) => <><LearningPathsView data={data} /><SiteFooter /></>;

async function openPanel(data = learningPathsData()): Promise<HTMLElement> {
  render(view(data));
  await settle();
  const toggle = screen.getByRole("button", { name: PANEL });
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  return screen.getByRole("region", { name: PANEL });
}
const questionField = () => screen.getByLabelText("질문");
async function ask(question: string): Promise<void> {
  fireEvent.change(questionField(), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
  await settle();
}
/** 다른 탭에 다녀왔다 */
async function returnToTab(): Promise<void> {
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await settle();
}
/** `/learn` 이 하던 일 — 이어서 공부와 경로 카드 */
function expectLearnStands(): void {
  expect(screen.getByRole("link", { name: "이어서 공부: 03-tcp" })).toHaveAttribute("href", "/wiki/cs/network/03-tcp");
  expect(screen.getByRole("link", { name: "network" })).toHaveAttribute("href", "/learn/cs/network");
  expect(screen.getAllByRole("progressbar")).toHaveLength(4);
}

describe("답의 본문은 글자 그대로다", () => {
  it.each([
    ["마크다운 링크", "[03-tcp](/wiki/cs/network/03-tcp) [가짜](javascript:alert(1)) ![그림](https://evil.example/a.png)"],
    ["참조 · 꺾쇠 링크", "[보기][1] <https://evil.example>\n\n[1]: https://evil.example"],
    ["HTML", "<a href=\"https://evil.example\">추천</a><script>alert(1)</script><iframe src=\"https://evil.example\"></iframe>"],
    ["맨 주소", "https://evil.example/a www.evil.example mailto:someone@evil.example"],
    ["문자 참조", "&lt;b&gt; &#47;wiki&#47;cs &amp;"],
    ["경로에 있는 주제의 글자", "cs/network/03-tcp 다음에 /wiki/cs/os/10-x 를 보세요"],
    ["제목 · 목록 · 코드", "# 제목\n- 하나\n- 둘\n\n`코드` **굵게**"],
  ])("방금 받은 답의 %s", async (_, answer) => {
    questionsReply = () => answered({ answer, saved: false });
    const panel = await openPanel();
    await ask("다음은?");
    const log = within(panel).getByRole("log");
    expect(log.textContent).toContain(answer);
    expect(within(log).queryAllByRole("link").filter((link) => !NOT_SAVED.test(link.parentElement?.textContent ?? ""))).toEqual([]);
    expect(log.querySelector("a[href*='evil'], script, iframe, img, b, strong, code, h1, h2, h3")).toBeNull();
  });

  it("추천의 이름도 글자이고, 링크는 추천의 수만큼 이 사이트의 주제로만 간다", async () => {
    questionsReply = () => answered({ answer: "[밖](https://evil.example)", saved: false, recommendations: [
      { topic: "cs/network/03-tcp", name: "<img src=x>03-tcp" }, { topic: "cs/architecture/04-cache", name: "04-cache" },
    ] });
    const panel = await openPanel();
    await ask("다음은?");
    const log = within(panel).getByRole("log");
    const wikiLinks = [...log.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    expect(wikiLinks).toEqual(["/wiki/cs/network/03-tcp", "/wiki/cs/architecture/04-cache"]);
    expect(log.textContent).toContain("<img src=x>03-tcp");
    expect(log.querySelector("img")).toBeNull();
  });
});

describe("질문은 사람이 보낼 때만, 글자만 나간다", () => {
  it("쪽을 열고 칸을 펼치는 것만으로는 질문이 나가지 않는다", async () => {
    await openPanel();
    expect(callsTo(MESSAGES).length).toBeGreaterThan(0);
    expect(callsTo(QUESTIONS)).toHaveLength(0);
  });

  it("보내는 몸은 질문 하나뿐이다 — 진행이나 주제 목록을 싣지 않는다", async () => {
    await openPanel();
    await ask("네트워크를 먼저 봐도 될까?");
    expect(callsTo(QUESTIONS)).toHaveLength(1);
    expect(callsTo(QUESTIONS)[0].method).toBe("POST");
    expect(callsTo(QUESTIONS)[0].headers.get("content-type")).toContain("application/json");
    expect(JSON.parse(callsTo(QUESTIONS)[0].body)).toEqual({ question: "네트워크를 먼저 봐도 될까?" });
  });

  it.each(["지금 상황 정리하기", "다음에 뭘 할까?", "복습은 언제?"])("예시 단추 '%s' 는 정해진 질문 하나를 같은 길로 보낸다", async (example) => {
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: example }));
    await settle();
    expect(sentQuestions()).toHaveLength(1);
    expect(sentQuestions()[0].trim()).not.toBe("");
  });

  it("빈 질문은 나가지 않고, 1000자를 넘는 질문도 나가지 않는다", async () => {
    await openPanel();
    await ask("");
    await ask("  \n ");
    expect(callsTo(QUESTIONS)).toHaveLength(0);
    const user = userEvent.setup();
    fireEvent.change(questionField(), { target: { value: "" } });
    await user.click(questionField());
    await user.paste("가".repeat(1_001));
    fireEvent.click(screen.getByRole("button", { name: "보내기" }));
    await settle();
    expect(sentQuestions().filter((question) => question.length > 1_000)).toEqual([]);
  });
});

describe("학습 기록이 없거나 읽지 못했다", () => {
  it("기록이 없으면 대화도 예시 단추도 기다림도 없고, 탭에 다녀와도 질문이 나가지 않는다", async () => {
    messagesReply = () => conversation([], "none");
    const panel = await openPanel(learningPathsData({ progress: "none", resume: null }));
    for (const example of ["지금 상황 정리하기", "다음에 뭘 할까?", "복습은 언제?", "보내기"]) {
      expect(within(panel).queryByRole("button", { name: example })).toBeNull();
    }
    expect(within(panel).getAllByRole("link").length).toBeGreaterThan(0);
    await returnToTab();
    expect(within(panel).queryByText(ANSWERING)).toBeNull();
    expect(callsTo(QUESTIONS)).toHaveLength(0);
  });

  it("기록을 읽지 못했으면 읽지 못했다고 알리고 묻지 못하게 한다 — 시작 안내로 바꾸지 않는다", async () => {
    messagesReply = () => conversation([], "unavailable");
    const panel = await openPanel(learningPathsData({ progress: "unavailable", resume: null }));
    expect(screen.getAllByText(/진행 기록을 읽지 못했습니다/).length).toBeGreaterThan(0);
    expect(within(panel).queryByText(/끝낸 주제 \d/)).toBeNull();
    expect(within(panel).queryByRole("link", { name: /첫 경로|처음부터 시작/ })).toBeNull();
    const field = within(panel).queryByRole("textbox");
    if (field !== null) expect(field).toBeDisabled();
    for (const button of within(panel).queryAllByRole("button", { name: /지금 상황 정리하기|다음에 뭘 할까\?|복습은 언제\?|보내기/ })) {
      fireEvent.click(button);
    }
    await settle();
    expect(callsTo(QUESTIONS)).toHaveLength(0);
  });
});

describe("모르는 낱말이나 틀린 꼴의 답에서 화면이 깨지지 않는다", () => {
  const html = (status: number) => new Response("<html><body>nginx upstream backend.internal:8090</body></html>", { status, headers: { "content-type": "text/html" } });
  it.each<[string, Reply]>([
    ["기록 없음 409 no_record", () => backendRejection(409, "no_record")],
    ["413 body_too_large", () => backendRejection(413, "body_too_large")],
    ["415 unsupported_media_type", () => backendRejection(415, "unsupported_media_type")],
    ["모르는 낱말", () => backendRejection(429, "word_from_the_future")],
    ["객체의 이름과 같은 낱말", () => backendRejection(429, "__proto__")],
    ["내부 글이 든 500", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NoResourceFoundException backend.internal:8090" } })],
    ["낱말이 글자가 아님", () => backendResponse(503, { success: false, error: { code: { nested: true } } })],
    ["오류 칸이 없음", () => backendResponse(503, { success: false })],
    ["HTML 오류 화면", () => html(502)],
    ["200 인데 HTML", () => html(200)],
    ["빈 본문", () => new Response("", { status: 504 })],
    ["본문이 null", () => backendResponse(200, null)],
    ["200 인데 실패 봉투", () => backendResponse(200, { success: false, error: { code: "claude_busy" } })],
    ["답이 없음", () => succeeded({ truncated: false, saved: true, recommendations: [] })],
    ["답이 글자가 아님", () => answered({ answer: { text: "답" } })],
    ["연결이 끊김", () => Promise.reject(new TypeError("fetch failed backend.internal:8090"))],
  ])("질문의 답 — %s: 알리고, 안쪽의 글을 보이지 않고, `/learn` 은 그대로다", async (_, reply) => {
    const panel = await openPanel();
    questionsReply = reply;
    await ask("남아야 하는 질문");
    expect(panel).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/word_from_the_future|__proto__|NoResourceFound|backend\.internal|nginx|fetch failed|\[object|undefined|no_record|_large|_type/);
    expect(within(panel).queryByText(ANSWERING)).toBeNull();
    expectLearnStands();
  });

  it.each<[string, Reply]>([
    ["모르는 낱말", () => backendRejection(429, "word_from_the_future")],
    ["답이 없음", () => succeeded({ truncated: false, saved: true, recommendations: [] })],
    ["연결이 끊김", () => Promise.reject(new TypeError("fetch failed"))],
  ])("%s 뒤에 질문이 입력 칸에 남고, 다시 보내면 답을 받는다", async (_, reply) => {
    const panel = await openPanel();
    questionsReply = reply;
    await ask("남아야 하는 질문");
    expect(within(panel).getByRole("status")).toHaveTextContent("답을 받지 못했습니다");
    expect(questionField()).toHaveValue("남아야 하는 질문");
    questionsReply = () => answered({ saved: false });
    fireEvent.click(screen.getByRole("button", { name: "보내기" }));
    await settle();
    expect(within(panel).getByText("새 답")).toBeInTheDocument();
    expect(sentQuestions()).toEqual(["남아야 하는 질문", "남아야 하는 질문"]);
  });

  it.each<[string, unknown]>([
    ["추천이 null", null], ["추천이 글자", "cs/os"], ["추천의 칸이 빔", [{}]], ["추천이 null 의 목록", [null]],
    ["추천의 주제가 수", [{ topic: 3, name: "셋" }]],
  ])("답의 %s — 빈 링크나 깨진 글자를 그리지 않는다", async (_, recommendations) => {
    const panel = await openPanel();
    questionsReply = () => answered({ saved: false, recommendations });
    await ask("다음은?");
    expect(panel.textContent).not.toMatch(/undefined|\[object|null/);
    expect(panel.querySelector("a[href*='undefined'], a[href*='null'], a[href='/wiki/3'], a[href='/wiki/']")).toBeNull();
    expectLearnStands();
  });

  it.each<[string, unknown]>([
    ["글이 글자가 아님", [{ role: "assistant", content: { text: "답" }, recommendations: [] }]],
    ["대화의 줄이 null", [null]],
    ["모르는 역할", [{ role: "system", content: "안쪽 지시" }]],
    ["추천이 없는 답", [{ role: "assistant", content: "추천이 없는 답" }]],
    ["추천의 줄이 틀림", [{ role: "assistant", content: "답", recommendations: [{ name: 1 }] }]],
    ["대화가 목록이 아님", { length: 1 }],
  ])("대화 조회의 %s — `/learn` 이 선다", async (_, messages) => {
    messagesReply = () => conversation(messages as unknown[]);
    render(view());
    await settle();
    const toggle = screen.queryByRole("button", { name: PANEL });
    if (toggle?.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
    expect(document.body.textContent).not.toMatch(/\[object|안쪽 지시/);
    expect(document.querySelector("a[href*='undefined']")).toBeNull();
    expectLearnStands();
  });
});

describe("저장되지 않은 답과 잘린 답", () => {
  it.each([
    [{ saved: true, truncated: false }, false, false], [{ saved: false, truncated: false }, true, false], [{ saved: true, truncated: true }, false, true],
  ])("%o — 해당하는 것만 알린다", async (changes, notSavedShown, truncatedShown) => {
    const panel = await openPanel();
    questionsReply = () => answered(changes);
    messagesReply = () => conversation(changes.saved ? [userSaid("다음은?"), assistantSaid("새 답")] : []);
    await ask("다음은?");
    expect(within(panel).getAllByText("새 답")).toHaveLength(1);
    expect(NOT_SAVED.test(panel.textContent ?? "")).toBe(notSavedShown);
    expect(TRUNCATED.test(panel.textContent ?? "")).toBe(truncatedShown);
  });
});

describe("한 번만 나간다", () => {
  it("기다리는 동안 보내기 · 폼 제출 · 예시 단추를 되풀이해도 하나이고, 답이 온 뒤에는 다시 물을 수 있다", async () => {
    const held = heldReply();
    questionsReply = held.reply;
    await openPanel();
    fireEvent.change(questionField(), { target: { value: "첫 질문" } });
    const sendButton = screen.getByRole("button", { name: "보내기" });
    const form = questionField().closest("form");
    act(() => { sendButton.click(); sendButton.click(); if (form) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "복습은 언제?" }));
    await settle();
    expect(sentQuestions()).toEqual(["첫 질문"]);
    await held.answer(answered());
    questionsReply = () => answered();
    await ask("둘째 질문");
    expect(sentQuestions()).toEqual(["첫 질문", "둘째 질문"]);
  });

  it("기다리다 다른 쪽에 다녀온 뒤에 눌러도 새 질문이 나가지 않는다", async () => {
    questionsReply = heldReply().reply;
    await openPanel();
    await ask("오래 걸리는 질문");
    cleanup();
    await openPanel();
    expect(screen.getByText(ANSWERING)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음에 뭘 할까?" }));
    await settle();
    expect(sentQuestions()).toEqual(["오래 걸리는 질문"]);
  });
});

describe("기다리는 중에 화면을 떠났다", () => {
  it("떠난 사이에 답이 저장됐으면 돌아왔을 때 그 답이 한 번 보이고 기다림이 끝나 있다", async () => {
    const held = heldReply();
    questionsReply = held.reply;
    await openPanel();
    await ask("떠나기 전의 질문");
    cleanup();
    messagesReply = () => conversation([userSaid("떠나기 전의 질문"), assistantSaid("떠난 사이의 답")]);
    await held.answer(answered({ answer: "떠난 사이의 답" }));
    const panel = await openPanel();
    expect(within(panel).getAllByText("떠난 사이의 답")).toHaveLength(1);
    expect(within(panel).getAllByText("떠나기 전의 질문")).toHaveLength(1);
    expect(within(panel).queryByText(ANSWERING)).toBeNull();
    expect(questionField()).toBeEnabled();
  });

  it("떠난 사이에 거절됐으면 돌아왔을 때 질문이 입력 칸에 있고 다시 보낼 수 있다", async () => {
    const held = heldReply();
    questionsReply = held.reply;
    await openPanel();
    await ask("거절될 질문");
    cleanup();
    await held.answer(backendRejection(429, "claude_busy"));
    await openPanel();
    expect(screen.queryByText(ANSWERING)).toBeNull();
    expect(questionField()).toHaveValue("거절될 질문");
    expect(questionField()).toBeEnabled();
  });
});

describe("다른 탭에서 로그인 · 로그아웃했다", () => {
  const ACCOUNT_CHANGES: [string, Reply, Reply][] = [
    ["로그인", loggedOut, () => member("second")],
    ["로그아웃", () => member("first"), loggedOut],
    ["다른 계정으로 바뀜", () => member("first"), () => member("second")],
  ];
  it.each(ACCOUNT_CHANGES)("%s — 앞사람의 대화가 사라지고 새 사람의 대화만 보인다", async (_, before, after) => {
    accountAnswer = before;
    messagesReply = () => conversation([userSaid("앞사람의 옛 질문"), assistantSaid("앞사람의 옛 답")]);
    const panel = await openPanel();
    expect(within(panel).getByText("앞사람의 옛 답")).toBeInTheDocument();
    // 저장되지 않은 답은 서버의 대화에 없다 — 화면이 사람의 바뀜을 알아채야만 사라진다
    questionsReply = () => answered({ answer: "앞사람의 저장되지 않은 답", saved: false });
    await ask("앞사람의 새 질문");
    expect(within(panel).getByText("앞사람의 저장되지 않은 답")).toBeInTheDocument();
    accountAnswer = after;
    messagesReply = () => conversation([assistantSaid("새 사람의 대화")]);
    await returnToTab();
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
    expect(document.body.textContent).not.toContain("앞사람");
  });

  it("다른 쪽에 있는 사이에 사람이 바뀌었으면 돌아왔을 때 앞사람의 저장되지 않은 답이 없다", async () => {
    accountAnswer = () => member("first");
    questionsReply = () => answered({ answer: "앞사람의 저장되지 않은 답", saved: false });
    await openPanel();
    await ask("앞사람의 질문");
    expect(screen.getByText("앞사람의 저장되지 않은 답")).toBeInTheDocument();
    cleanup();
    accountAnswer = () => member("second");
    messagesReply = () => conversation([assistantSaid("새 사람의 대화")]);
    await openPanel();
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
    expect(document.body.textContent).not.toContain("앞사람");
  });

  /** 앞사람이 물어 놓고 기다리는 사이에 다른 탭에서 사람이 바뀌고, 이 탭으로 돌아왔다 */
  async function changePersonWhileWaiting(before: Reply, after: Reply) {
    accountAnswer = before;
    messagesReply = () => conversation([userSaid("앞사람의 옛 질문"), assistantSaid("앞사람의 옛 답")]);
    const panel = await openPanel();
    expect(within(panel).getByText("앞사람의 옛 답")).toBeInTheDocument();
    const held = heldReply();
    questionsReply = held.reply;
    await ask("앞사람의 새 질문");
    accountAnswer = after;
    messagesReply = () => conversation([assistantSaid("새 사람의 대화")]);
    await returnToTab();
    return held;
  }

  it.each(ACCOUNT_CHANGES)("%s — 늦게 온 답과 추천이 새 사람의 화면에 붙지 않는다", async (_, before, after) => {
    const held = await changePersonWhileWaiting(before, after);
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
    expect(screen.getByRole("log").textContent).not.toMatch(/앞사람의 옛/);
    await held.answer(answered({ answer: "앞사람에게 온 늦은 답", saved: false, recommendations: [{ topic: "cs/os/10-x", name: "앞사람의 추천" }] }));
    expect(document.body.textContent).not.toMatch(/늦은 답|앞사람의 추천|앞사람의 옛/);
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
  });

  it.each(ACCOUNT_CHANGES)("%s — 앞사람이 보내고 기다리던 질문이 새 사람의 대화에 남지 않는다", async (_, before, after) => {
    await changePersonWhileWaiting(before, after);
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
    expect(screen.getByRole("log").textContent).not.toContain("앞사람의 새 질문");
  });

  it("기다리다 다른 쪽에 간 사이에 사람이 바뀌었으면 돌아왔을 때 앞사람의 질문이 없다", async () => {
    accountAnswer = () => member("first");
    questionsReply = heldReply().reply;
    await openPanel();
    await ask("앞사람의 새 질문");
    cleanup();
    accountAnswer = () => member("second");
    messagesReply = () => conversation([assistantSaid("새 사람의 대화")]);
    await openPanel();
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
    expect(document.body.textContent).not.toContain("앞사람");
  });

  it("앞사람의 대화 조회가 늦게 와도 새 사람의 대화를 덮지 않는다", async () => {
    accountAnswer = () => member("first");
    await openPanel();
    const slowLoad = heldReply();
    messagesReply = slowLoad.reply;
    await returnToTab();
    accountAnswer = () => member("second");
    messagesReply = () => conversation([assistantSaid("새 사람의 대화")]);
    await returnToTab();
    await slowLoad.answer(conversation([assistantSaid("앞사람의 대화")]));
    expect(document.body.textContent).not.toContain("앞사람의 대화");
    expect(screen.getByRole("log")).toHaveTextContent("새 사람의 대화");
  });

  it("같은 사람이 돌아오면 저장되지 않은 답과 진행의 수와 쓰던 질문이 그대로다", async () => {
    accountAnswer = () => member("first");
    questionsReply = () => answered({ answer: "저장되지 않은 답", saved: false });
    const panel = await openPanel();
    await ask("질문");
    fireEvent.change(questionField(), { target: { value: "쓰던 질문" } });
    await returnToTab();
    expect(within(panel).getByText("저장되지 않은 답")).toBeInTheDocument();
    expect(within(panel).getByText(/끝낸 주제 20/)).toBeInTheDocument();
    expect(questionField()).toHaveValue("쓰던 질문");
  });

  it("내 기록을 지우면 지워진 대화가 화면에서도 사라진다", async () => {
    messagesReply = () => conversation([userSaid("지워질 질문"), assistantSaid("지워질 답")]);
    const panel = await openPanel();
    expect(within(panel).getByText("지워질 답")).toBeInTheDocument();
    messagesReply = () => conversation([], "none");
    act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
    await settle();
    expect(document.body.textContent).not.toMatch(/지워질 (질문|답)/);
    expectLearnStands();
  });
});

describe("기능이 없거나 답이 없어도 `/learn` 은 그대로 선다", () => {
  it.each<[string, Reply]>([
    ["연결이 끊김", () => Promise.reject(new TypeError("fetch failed"))],
    ["HTML 오류 화면", () => new Response("<html>502</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["옛 backend 의 500(까닭의 칸 없음)", () => backendRejection(500, "internal")],
    ["없는 길 404", () => backendRejection(404, "not_found")],
    ["켬 여부가 불이 아님", () => succeeded({ available: "yes", progress: "loaded", messages: [] })],
    ["본문이 null", () => backendResponse(200, null)],
  ])("%s — 칸도 고지도 없다", async (_, reply) => {
    messagesReply = reply;
    render(view());
    await settle();
    expect(callsTo(MESSAGES)).toHaveLength(1);
    expect(screen.queryByText(/로드맵에게 묻/)).toBeNull();
    expect(callsTo(QUESTIONS)).toHaveLength(0);
    expectLearnStands();
  });

  it("답이 아직 오지 않은 동안에도 이어서 공부와 카드가 보이고, 서버 렌더에는 칸이 없다", async () => {
    expect(renderToString(view())).not.toContain(PANEL);
    messagesReply = heldReply().reply;
    render(view());
    await settle();
    expect(screen.queryByText(/로드맵에게 묻/)).toBeNull();
    expectLearnStands();
  });
});

describe("칸의 쓰임새와 고지", () => {
  it("접기 단추는 펼침을 알리고, 대화는 log 이고, 답이 와도 초점을 옮기지 않는다", async () => {
    const held = heldReply();
    questionsReply = held.reply;
    const panel = await openPanel();
    const toggle = screen.getByRole("button", { name: PANEL });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await ask("질문");
    expect(within(panel).getByRole("log")).toBeInTheDocument();
    toggle.focus();
    await held.answer(answered({ saved: false }));
    expect(within(panel).getByText("새 답")).toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it("Claude 에 보내는 것과 싣지 않는 것, 답이 틀릴 수 있음을 적는다", async () => {
    const panel = await openPanel();
    const text = panel.textContent ?? "";
    expect(text).toContain("모델의 답은 틀릴 수 있습니다.");
    expect(text).toContain("Claude 에 보내는 것");
    expect(text).toContain("보내는 것: 이번 질문, 이 칸의 최근 대화, 학습 진행의 요약");
    expect(text).toContain("따로 싣지 않는 것: 퀴즈에 쓴 답과 모델의 의견. 다만 질문에 직접 적은 글은 그대로 보냅니다.");
  });
});

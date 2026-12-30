// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { callsTo, envelope, learningPathsData, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { backendResponse } from "@/shared/api/fakeBackend.testing";
import { setRoadmapDraft } from "@/features/learning/lib/roadmapConversation";
import { announceAccount } from "@/shared/lib/account";
import SiteFooter from "@/shared/ui/SiteFooter";
import LearningPathsView from "./LearningPathsView";

/* `/learn` 의 "로드맵에게 묻기"(T6b) — 구현이 정한 것만 지킨다: 글자 그대로 · 시작 안내 · 거절의 글 · 한 번만 보내기 · 쪽을 떠났다 오기 · 방문자의 바뀜 · 꺼짐 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/learn",
}));

const MESSAGES = "/api/learning/roadmap/messages";
const QUESTIONS = "/api/learning/roadmap/questions";
const RECOMMENDATION = { topic: "cs/network/03-tcp", name: "03-tcp" };
const conversation = (messages: unknown[] = [], progress = "loaded") => envelope({ available: true, progress, messages });
const answered = (changes: object = {}) => envelope({ answer: "답입니다", truncated: false, saved: true, recommendations: [], ...changes });

let replies: Record<string, SiteReply>;
let calls: SiteCall[];

beforeEach(() => {
  replies = { [MESSAGES]: () => conversation(), [QUESTIONS]: () => answered(), "/api/account/me": () => envelope({ available: true, logged_in: true, login: "learner" }) };
  ({ calls } = stubSiteFetch(new Proxy({}, { get: (_, path: string) => replies[path] })));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  setRoadmapDraft("");
  announceAccount(undefined);
  vi.unstubAllGlobals();
});

const view = () => <><LearningPathsView data={learningPathsData()} /><SiteFooter /></>;
async function openPanel() {
  render(view());
  const toggle = await screen.findByRole("button", { name: "로드맵에게 묻기" });
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  return screen.getByRole("region", { name: "로드맵에게 묻기" });
}
function ask(question: string) {
  fireEvent.change(screen.getByLabelText("질문"), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "보내기" }));
}
/** 칸이 서는 자리 — 맨 위 구역의 오른쪽 */
const placeIn = (container: HTMLElement) => container.querySelector<HTMLElement>('main [class*="side"]')!;
const showTabAgain = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });

describe("답의 본문", () => {
  it("마크다운 · HTML · 주소를 글자 그대로 보이고, 링크는 추천의 주제뿐이다", async () => {
    const hostile = "[a](https://evil.example) <a href=\"https://evil.example\">b</a> https://evil.example **굵게** <img src=x onerror=alert(1)>";
    replies[MESSAGES] = () => conversation([{ role: "user", content: hostile }, { role: "assistant", content: hostile, recommendations: [RECOMMENDATION] }]);
    const panel = await openPanel();
    expect(within(panel).getAllByText(hostile)).toHaveLength(2);
    expect(within(panel).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/wiki/cs/network/03-tcp"]);
    expect(panel.querySelector("img, strong")).toBeNull();
  });

  it("저장하지 못한 답과 잘린 답은 그렇다고 알린다 — 대화를 다시 받아도 저장되지 않은 답은 남는다", async () => {
    replies[QUESTIONS] = () => answered({ saved: false, truncated: true });
    const panel = await openPanel();
    ask("다음은?");
    expect(await within(panel).findByText("답입니다")).toBeInTheDocument();
    expect(within(panel).getByText(/다시 열면 이 답이 보이지 않습니다/)).toBeInTheDocument();
    expect(within(panel).getByRole("status")).toHaveTextContent("뒷부분을 잘랐습니다");
    await waitFor(() => expect(callsTo(calls, MESSAGES)).toHaveLength(2));
    expect(within(panel).getByText("답입니다")).toBeInTheDocument();
  });
});

describe("묻기", () => {
  it("학습 기록이 없으면 시작 안내만 있고 질문을 보낼 곳이 없다", async () => {
    replies[MESSAGES] = () => conversation([], "none");
    const panel = await openPanel();
    expect(within(panel).getByRole("link", { name: "첫 경로 보기: architecture" })).toHaveAttribute("href", "/learn/cs/architecture");
    expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect(within(panel).getAllByRole("button")).toHaveLength(1);   // 접기뿐
    expect(callsTo(calls, QUESTIONS)).toHaveLength(0);
  });

  it.each([
    [429, "daily_limit", /내일 다시 열립니다/], [429, "claude_limit", /한 시간쯤 뒤나 내일/], [429, "claude_disabled", /꺼 두어/],
    [429, "claude_busy", /잠시 뒤 다시/], [504, "claude_timeout", /질문을 짧게/], [409, "visitor_changed", /로그인 상태나 기록이 바뀌었습니다. 다시 보내/],
    [503, "storage_unavailable", /읽지 못해/], [503, "content_unavailable", /읽지 못해/], [503, "claude_unavailable", /답을 받지 못했습니다/],
    [503, "backend_unreachable", /답을 받지 못했습니다/], [422, "invalid_request", /1000자 이하/], [500, "toString", /답을 받지 못했습니다/],
  ])("%d %s — 까닭과 다음에 할 일을 말하고 질문을 입력 칸에 남긴다", async (status, code, notice) => {
    replies[QUESTIONS] = () => rejection(status, code);
    const panel = await openPanel();
    ask("네트워크를 먼저 봐도 될까?");
    await waitFor(() => expect(within(panel).getByRole("status")).toHaveTextContent(notice));
    expect(screen.getByLabelText("질문")).toHaveValue("네트워크를 먼저 봐도 될까?");
    expect(screen.getByRole("button", { name: "보내기" })).toBeEnabled();
  });

  it("연속으로 눌러도 질문은 하나만 나간다", async () => {
    let reply: (response: Response) => void = () => undefined;
    replies[QUESTIONS] = () => new Promise<Response>((resolve) => { reply = resolve; });
    await openPanel();
    const example = screen.getByRole("button", { name: "복습은 언제?" });
    act(() => { example.click(); example.click(); screen.getByRole("button", { name: "다음에 뭘 할까?" }).click(); });
    expect(callsTo(calls, QUESTIONS)).toHaveLength(1);
    expect(screen.getByLabelText("질문")).toBeDisabled();
    await act(async () => reply(answered()));
    expect(await screen.findByText("답입니다")).toBeInTheDocument();
  });

  it("기다리다 다른 쪽에 다녀오면 기다리는 질문이 펼쳐진 채 남고, 답이 오면 대화를 다시 받는다", async () => {
    let reply: (response: Response) => void = () => undefined;
    replies[QUESTIONS] = () => new Promise<Response>((resolve) => { reply = resolve; });
    await openPanel();
    ask("오래 걸리는 질문");
    cleanup();
    render(view());
    expect(await screen.findByText("오래 걸리는 질문")).toBeInTheDocument();
    expect(screen.getByText("Claude 가 답을 쓰는 중입니다")).toBeInTheDocument();
    replies[MESSAGES] = () => conversation([{ role: "user", content: "오래 걸리는 질문" }, { role: "assistant", content: "저장된 답", recommendations: [] }]);
    await act(async () => reply(answered()));
    expect(await screen.findByText("저장된 답")).toBeInTheDocument();
    expect(screen.getAllByText("오래 걸리는 질문")).toHaveLength(1);
  });
});

describe("다른 탭에서 로그인하거나 로그아웃했다", () => {
  it("이 탭으로 돌아오면 앞사람의 대화와 저장되지 않은 답 · 진행의 수를 치우고 새 대화를 받는다", async () => {
    replies["/api/account/me"] = () => envelope({ available: true, logged_in: true, login: "first" });
    replies[MESSAGES] = () => conversation([{ role: "assistant", content: "앞사람의 대화", recommendations: [] }]);
    replies[QUESTIONS] = () => answered({ answer: "앞사람의 저장되지 않은 답", saved: false });
    const panel = await openPanel();
    expect(within(panel).getByText("끝낸 주제 20 · 공부 중 3 · 지금 경로 network 2/5")).toBeInTheDocument();
    ask("질문");
    expect(await screen.findByText("앞사람의 저장되지 않은 답")).toBeInTheDocument();
    replies["/api/account/me"] = () => envelope({ available: true, logged_in: false, login: null });
    replies[MESSAGES] = () => conversation([{ role: "assistant", content: "뒷사람의 대화", recommendations: [] }]);
    await showTabAgain();
    expect(await screen.findByText("뒷사람의 대화")).toBeInTheDocument();
    expect(within(panel).queryByText(/앞사람/)).toBeNull();
    expect(within(panel).queryByText(/끝낸 주제 20/)).toBeNull();
    expect(within(panel).getByRole("link", { name: "다시 열면" })).toHaveAttribute("href", "/learn");
  });
});

describe("기능이 없으면 `/learn` 은 칸이 없던 때와 같다", () => {
  it.each<[string, SiteReply]>([
    ["꺼짐", () => envelope({ available: false, progress: "loaded", messages: [] })],
    ["이 주소가 없는 옛 backend", () => backendResponse(500, { success: false, error: { code: "internal", detail: "NoResourceFoundException" } })],
    ["닿지 못함", () => rejection(503, "backend_unreachable")],
    ["꼴이 틀린 답", () => envelope({ available: true, progress: "loaded" })],
  ])("%s — 칸도 푸터의 고지도 없고 이어서 공부와 카드는 있다", async (_, reply) => {
    replies[MESSAGES] = reply;
    replies[QUESTIONS] = reply;
    const { container } = render(view());
    const before = container.innerHTML;
    await waitFor(() => expect(callsTo(calls, MESSAGES)).toHaveLength(1));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    const place = placeIn(container);
    expect(place).not.toBeVisible();   // 비워 둔 자리도 접는다 — 그것 말고는 받기 전과 같다
    place.removeAttribute("hidden");
    expect(container.querySelector("main")!.outerHTML).toBe(new DOMParser().parseFromString(before, "text/html").querySelector("main")!.outerHTML);
    expect(screen.queryByText(/로드맵에게 묻/)).toBeNull();
    expect(screen.getByRole("link", { name: "이어서 공부: 03-tcp" })).toBeInTheDocument();
  });

  it("답을 받기 전에는 자리를 비워 두고, 늦게 켜져도 그 자리에 선다 — 뒤에 꺼지면 자리도 접는다", async () => {
    let answer = (_reply: Response) => {};
    replies[MESSAGES] = () => new Promise<Response>((resolve) => { answer = resolve; });
    const { container } = render(view());
    await waitFor(() => expect(callsTo(calls, MESSAGES)).toHaveLength(1));
    const place = placeIn(container);
    expect(place).toBeEmptyDOMElement();
    expect(place).toBeVisible();
    await act(async () => { answer(conversation()); });
    expect(place).toContainElement(await screen.findByRole("button", { name: "로드맵에게 묻기" }));
    expect(place).toBeVisible();
    replies[MESSAGES] = () => envelope({ available: false });
    await showTabAgain();
    await waitFor(() => expect(place).not.toBeVisible());
  });

  it("켜졌으면 접힌 칸과 푸터의 고지가 있다", async () => {
    render(view());
    expect(await screen.findByRole("button", { name: "로드맵에게 묻기" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("로드맵에게 묻는 질문은 최근 대화, 학습 진행의 요약과 함께 Claude 에 보냅니다.")).toBeInTheDocument();
  });

  it("저장소 장애면 묻지 못하게 하고 다시 불러오면 선다", async () => {
    replies[MESSAGES] = () => rejection(503, "content_unavailable");
    const panel = await openPanel();
    expect(within(panel).queryByRole("textbox")).toBeNull();
    replies[MESSAGES] = () => conversation();
    fireEvent.click(within(panel).getByRole("button", { name: "다시 불러오기" }));
    expect(await within(panel).findByRole("textbox")).toBeInTheDocument();
  });
});

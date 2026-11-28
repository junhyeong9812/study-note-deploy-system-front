// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { ANSWER_PATH, SHA_NEW, SHA_OLD, SHA_RENAMED, SUMMARY_PATH, deferred, summaryHistory } from "@/features/history/lib/historyFixtures.testing";
import CsTopicView from "@/features/quiz/ui/CsTopicView";
import DocHistory from "./DocHistory";

/*
 * ⑧ H3 — cs 주제 화면의 "변경 이력"(브라우저 쪽 조각 `DocHistory`, props `{ docPath }`).
 * 고정하는 계약:
 * - 단추 "변경 이력"(aria-expanded) — 접힌 채로 시작하고, 펴기 전에는 아무것도 부르지 않는다. 처음 펼 때 한 번 `GET /api/history/doc?path=<docPath>`(front 의 중계).
 *   접었다 다시 펴면 다시 부르지 않는다(받은 것을 쓴다).
 * - 편 영역: `region "변경 이력"`. 판마다 목록의 줄: 시각 `YYYY-MM-DD HH:mm`(서울) · 제목(글로만) · 링크 "이 판 보기"
 *   (`/wiki/<docPath 에서 .md 를 뗀 것>?at=<sha>`, `rel` 에 nofollow — 옛 판의 주소를 검색이 따라가지 않게). 넘친 수는 "외 n개".
 * - 받는 중: "이력을 불러오는 중…" · 실패(중계의 503 · 404 · 닿지 못함): "지금은 이력을 불러올 수 없습니다." · 판이 없음: "이력이 없습니다."
 * - `complete:false` — shallow true: "이력을 다 갖고 있지 않습니다." · 그 밖: "이력을 확인하는 중입니다."(목록은 그대로)
 * - cs 주제 화면(`CsTopicView`)은 정리 글이 있을 때만 그 정리 글의 이력 단추를 둔다 — 정답 글의 이력은 펼 수 없다(부르지도 링크하지도 않는다).
 */

type Reply = Response | Error | (() => Response | Promise<Response>);
let historyCalls: URL[] = [];
let replies: Reply[] = [];

function historyRoute() {
  return fakeFrontRoutes(async (call: BackendCall) => {
    if (call.url.pathname === "/api/history/doc") {
      historyCalls.push(call.url);
      const reply = replies.shift() ?? backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
      if (reply instanceof Error) throw reply;
      return typeof reply === "function" ? reply() : reply;
    }
    if (call.url.pathname === "/api/chat/history") return backendResponse(200, { success: true, data: { messages: [] } });
    return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
  });
}
const ok = (data: unknown) => backendResponse(200, { success: true, data });

beforeEach(() => {
  historyCalls = [];
  replies = [ok(summaryHistory())];
  historyRoute();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

async function openHistory() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "변경 이력" }));
  return user;
}

describe("변경 이력 — 접힌 채로 시작", () => {
  it("단추는 접힌 채(aria-expanded=false)이고, 펴기 전에는 이력을 부르지 않는다", async () => {
    render(<DocHistory docPath={SUMMARY_PATH} />);
    expect(screen.getByRole("button", { name: "변경 이력" })).toHaveAttribute("aria-expanded", "false");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(historyCalls).toEqual([]);
    expect(screen.queryByRole("region", { name: "변경 이력" })).toBeNull();
  });

  it("펴면 그 글의 경로로 한 번 부르고, 접었다 다시 펴도 다시 부르지 않는다", async () => {
    render(<DocHistory docPath={SUMMARY_PATH} />);
    const user = await openHistory();
    expect(screen.getByRole("button", { name: "변경 이력" })).toHaveAttribute("aria-expanded", "true");
    await screen.findByText("프로세스 정리에 문맥 교환을 더함");
    await user.click(screen.getByRole("button", { name: "변경 이력" }));
    await user.click(screen.getByRole("button", { name: "변경 이력" }));
    expect(historyCalls.map((url) => [url.pathname, url.searchParams.get("path")])).toEqual([["/api/history/doc", SUMMARY_PATH]]);
  });
});

describe("변경 이력 — 목록", () => {
  it("판마다 시각(서울) · 제목 · '이 판 보기' 링크(/wiki/<글>?at=<sha>, nofollow)", async () => {
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    const region = await screen.findByRole("region", { name: "변경 이력" });
    const items = await within(region).findAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("2026-11-25 00:30");
    expect(items[0]).toHaveTextContent("프로세스 정리에 문맥 교환을 더함");
    expect(items[1]).toHaveTextContent("2026-11-20 09:05");
    const links = within(region).getAllByRole("link", { name: "이 판 보기" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `/wiki/cs/os/process/2-summary?at=${SHA_NEW}`, `/wiki/cs/os/process/2-summary?at=${SHA_OLD}`, `/wiki/cs/os/process/2-summary?at=${SHA_RENAMED}`,
    ]);
    for (const link of links) expect(link.getAttribute("rel") ?? "").toContain("nofollow");
  });

  it("판이 하나뿐인 글", async () => {
    replies = [ok(summaryHistory({ revisions: [summaryHistory().revisions[0]] }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    const region = await screen.findByRole("region", { name: "변경 이력" });
    expect(await within(region).findAllByRole("link", { name: "이 판 보기" })).toHaveLength(1);
  });

  it("판이 없으면 '이력이 없습니다.'", async () => {
    replies = [ok(summaryHistory({ revisions: [] }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText("이력이 없습니다.")).toBeVisible();
  });

  it("넘친 판의 수를 '외 n개'로", async () => {
    replies = [ok(summaryHistory({ more_revisions: 12 }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText(/외 12개/)).toBeVisible();
  });

  it("제목의 HTML 은 글로만", async () => {
    replies = [ok(summaryHistory({ revisions: [{ ...summaryHistory().revisions[0], title: "<b>굵게</b><script>x</script>" }] }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    const region = await screen.findByRole("region", { name: "변경 이력" });
    await within(region).findByText("<b>굵게</b><script>x</script>");
    expect(region.querySelector("b, script")).toBeNull();
  });
});

describe("변경 이력 — 제목의 서식 문자(리뷰 반영 §2)", () => {
  it("서식 문자(U+202E · U+200B · U+2066 · U+FEFF · ZWJ)를 빼고 보인다 — 한글 · 이모지는 그대로", async () => {
    replies = [ok(summaryHistory({ revisions: [{ ...summaryHistory().revisions[0], title: "앞\u202E뒤\u200B글\u2066x\uFEFF끝 😀 👨\u200D👩\u200D👧" }] }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    const region = await screen.findByRole("region", { name: "변경 이력" });
    expect(await within(region).findByText("앞뒤글x끝 😀 👨👩👧")).toBeVisible();
    for (const character of ["\u202E", "\u200B", "\u2066", "\uFEFF", "\u200D"]) expect(document.body.innerHTML).not.toContain(character);
  });
});

describe("변경 이력 — 받는 중 · 실패 · 이력을 다 갖지 않음", () => {
  it("받는 동안 '이력을 불러오는 중…'", async () => {
    const pending = deferred<Response>();
    replies = [() => pending.promise];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText("이력을 불러오는 중…")).toBeVisible();
    pending.resolve(ok(summaryHistory()));
    await screen.findByText("프로세스 정리에 문맥 교환을 더함");
    expect(screen.queryByText("이력을 불러오는 중…")).toBeNull();
  });

  it.each([
    ["503", () => backendResponse(503, { success: false, error: { code: "content_unavailable" } })],
    ["404", () => backendResponse(404, { success: false, error: { code: "not_found" } })],
    ["닿지 못함", () => { throw new TypeError("Failed to fetch"); }],
    ["봉투가 아님", () => new Response("<html>bad gateway</html>", { status: 502 })],
  ])("실패(%s) → '지금은 이력을 불러올 수 없습니다.' — 화면은 그대로", async (_label, reply) => {
    replies = [reply];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText("지금은 이력을 불러올 수 없습니다.")).toBeVisible();
    expect(screen.queryAllByRole("link", { name: "이 판 보기" })).toEqual([]);
  });

  it("complete:false · 얕음 모름 → '이력을 확인하는 중입니다.' — 목록은 그대로", async () => {
    replies = [ok(summaryHistory({ complete: false, history: { shallow: null, problem: null } }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText("이력을 확인하는 중입니다.")).toBeVisible();
    expect(screen.queryByText("이력을 다 갖고 있지 않습니다.")).toBeNull();
    expect(screen.getAllByRole("link", { name: "이 판 보기" })).toHaveLength(3);
  });

  it("complete:false · 얕음 → '이력을 다 갖고 있지 않습니다.' — backend 의 문구는 보이지 않는다", async () => {
    replies = [ok(summaryHistory({ complete: false, history: { shallow: true, problem: "잠금 파일이 남아 있다 /repo/.git/shallow.lock" } }))];
    render(<DocHistory docPath={SUMMARY_PATH} />);
    await openHistory();
    expect(await screen.findByText("이력을 다 갖고 있지 않습니다.")).toBeVisible();
    expect(document.body.textContent).not.toContain("shallow.lock");
  });
});

describe("cs 주제 화면의 변경 이력 — 정리 글만", () => {
  const quiz = <p>퀴즈 자리</p>;

  it("정리 글이 있으면 그 정리 글의 이력 단추가 하나 있고, 펴면 정리 글의 경로만 부른다", async () => {
    render(<CsTopicView title="프로세스" summary={{ path: SUMMARY_PATH, markdown: "정리 글" }} quiz={quiz} chatDocPath={SUMMARY_PATH} />);
    expect(screen.getAllByRole("button", { name: "변경 이력" })).toHaveLength(1);
    expect(historyCalls).toEqual([]);
    await openHistory();
    await screen.findByText("프로세스 정리에 문맥 교환을 더함");
    expect(historyCalls.map((url) => url.searchParams.get("path"))).toEqual([SUMMARY_PATH]);
    expect(document.body.innerHTML).not.toContain("3-answer");
  });

  it("정리 글이 없으면 이력 단추가 없다", () => {
    render(<CsTopicView title="프로세스" summary={null} quiz={quiz} chatDocPath={null} />);
    expect(screen.queryByRole("button", { name: "변경 이력" })).toBeNull();
  });

  it("정답 글의 경로를 받아도 이력을 펴지 않는다(단추가 없고 부르지 않는다)", async () => {
    render(<DocHistory docPath={ANSWER_PATH} />);
    expect(screen.queryByRole("button", { name: "변경 이력" })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(historyCalls).toEqual([]);
  });
});

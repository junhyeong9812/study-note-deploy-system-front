// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import { RELINK_REASONS } from "@/features/git-record/lib/gitRecordTexts";
import GitRecordView from "./GitRecordView";

/* 깃 저장의 쪽 — 상태마다의 글, 연결 · 저장 · 끊기의 걸음, 답을 받지 못했을 때의 말, 저장 중의 되묻기 */

const NOW = new Date("2026-12-26T03:00:00Z");
const INSTALL_URL = "https://github.com/apps/study-note/installations/new";
const SETTINGS_URL = "https://github.com/settings/installations/42";
const LINK_ID = "11111111-1111-4111-8111-111111111111";
const LINK = {
  link_id: LINK_ID, repository_name: "octocat/study", private: true, state: "linked", reason: null, saving: false,
  last_success_at: "2026-12-25T20:00:00Z", last_attempt_at: "2026-12-25T20:00:00Z", next_manual_save_at: null, settings_url: SETTINGS_URL,
};
const REPOSITORY = { id: 7, name: "octocat/study", private: true, fork: false };
const SAVING = { ...LINK, saving: true };

type Answer = () => Response | Promise<Response>;
let statusAnswer: Answer;
let actionAnswers: Record<string, Answer>;
let calls: BackendCall[];
const succeeded = (data: unknown, status = 200) => backendResponse(status, { success: true, data });
const on = (link: unknown, installUrl: unknown = INSTALL_URL): Answer => () => succeeded({ available: true, install_url: installUrl, link });
const callsTo = (path: string) => calls.filter((call) => call.url.pathname === `/api/account/git-record${path}`);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  setVisibility("visible");
  statusAnswer = on(null);
  actionAnswers = {
    check: () => succeeded({ repository: REPOSITORY }), link: () => succeeded({ link: SAVING }),
    save: () => succeeded({ link: SAVING }, 202), unlink: () => succeeded({ unlinked: true }),
  };
  ({ calls } = fakeFrontRoutes((call) => {
    const action = call.url.pathname.replace("/api/account/git-record", "").slice(1);
    return action === "" ? statusAnswer() : (actionAnswers[action] ?? (() => backendRejection(404, "not_found")))();
  }));
});
afterEach(() => {
  cleanup(); announceAccount(undefined); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  document.dispatchEvent(new Event("visibilitychange"));
}
const settle = (milliseconds = 0) => act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
async function open(answer: Answer = statusAnswer) {
  statusAnswer = answer;
  render(<GitRecordView />);
  await settle();
}
const button = (name: string) => screen.getByRole("button", { name });
async function press(name: string) {
  fireEvent.click(button(name));
  await settle();
}
const panel = () => screen.getByRole("region");

describe("상태마다의 화면", () => {
  it.each<[string, Answer]>([
    ["꺼짐", () => succeeded({ available: false, install_url: null, link: null })],
    ["꺼짐 — 로그인하지 않은 사람에게도", () => succeeded({ available: false })],
  ])("꺼져 있으면 준비 중이라고만 말하고 누를 것이 없다: %s", async (_label, answer) => {
    await open(answer);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("아직 준비 중입니다");
    expect(screen.queryByRole("button")).toBeNull();
    expect(within(panel()).queryByRole("link")).toBeNull();
    expect(panel()).not.toHaveTextContent("저장했습니다");
  });

  it("로그인하지 않았으면 로그인으로 잇고, 주소의 질의를 돌아올 경로에 싣지 않는다", async () => {
    window.history.replaceState(null, "", "/account/git-record?installation_id=99&setup_action=install");
    await open(() => backendRejection(401, "login_required"));
    expect(screen.getByRole("link", { name: "GitHub 로 로그인" })).toHaveAttribute("href", "/api/account/login?return_to=%2Faccount%2Fgit-record");
    expect(document.body.innerHTML).not.toContain("99");
    expect(calls.every((call) => call.url.search === "")).toBe(true);
  });

  it.each<[string, Answer]>([
    ["503", () => backendRejection(503, "storage_unavailable")],
    ["이 경로가 없는 옛 backend 의 404", () => backendRejection(404, "not_found")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
    ["꼴이 틀린 답", on({ ...LINK, private: undefined })],
    ["모르는 상태", on({ ...LINK, state: "paused" })],
  ])("상태를 받지 못하면 꺼졌다거나 연결이 없다고 말하지 않고 다시 확인하게 한다: %s", async (_label, answer) => {
    await open(answer);
    expect(panel()).toHaveTextContent("지금의 상태를 확인하지 못했습니다");
    expect(panel()).not.toHaveTextContent(/준비 중|저장소 연결하기/);
    statusAnswer = on(LINK);
    await press("다시 확인");
    expect(panel()).toHaveTextContent("octocat/study");
  });

  it("연결됨 — 저장소 · 공개 여부 · 한국 시간의 마지막 저장 · GitHub 설정", async () => {
    await open(on(LINK));
    expect(panel()).toHaveTextContent("octocat/study");
    expect(panel()).toHaveTextContent("비공개");
    expect(panel()).toHaveTextContent("2026-12-26 05:00 (한국 시간)");
    const settings = screen.getByRole("link", { name: /GitHub 설정/ });
    expect(settings).toHaveAttribute("href", SETTINGS_URL);
    expect(settings).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("GitHub 의 주소가 아니면 링크로 그리지 않는다", async () => {
    await open(on(null, "https://github.com.evil.example/apps/x"));
    expect(screen.queryByRole("link", { name: /저장소 고르기/ })).toBeNull();
    expect(document.body.innerHTML).not.toContain("evil.example");
    cleanup();
    await open(on({ ...LINK, settings_url: "javascript:alert(1)" }));
    expect(screen.getByRole("link", { name: /GitHub 설정/ })).toHaveAttribute("href", "https://github.com/settings/installations");
  });

  it("모르는 까닭은 낱말을 그리지 않고 저장하지 못했다고만 말한다", async () => {
    await open(on({ ...LINK, reason: "<b>brand_new</b>" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/^저장하지 못했습니다\.$/);
    expect(document.body.innerHTML).not.toContain("brand_new");
  });

  it("공개로 바뀌어 멈췄으면 옛 값인 비공개라고 말하지 않는다", async () => {
    await open(on({ ...LINK, state: "stopped", reason: "became_public" }));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("저장이 멈췄습니다");
    expect(panel()).toHaveTextContent("공개 여부공개로 바뀜");
    expect(button("지금 저장")).toBeEnabled();
  });

  it.each([...RELINK_REASONS.map((reason) => [reason, true] as const), ["branch_protected", false] as const])(
    "멈춤 %s — 다시 연결하는 길을 함께 보인다: %s", async (reason, shown) => {
      await open(on({ ...LINK, state: "stopped", reason }));
      expect(screen.queryByRole("button", { name: "연결 확인" }) !== null).toBe(shown);
    });
});

describe("연결", () => {
  it("확인한 저장소를 보이고, 연결을 누르면 그 번호로 한 번 보낸 뒤 저장 중을 보인다", async () => {
    await open();
    expect(screen.getByRole("link", { name: /저장소 고르기/ })).toHaveAttribute("href", INSTALL_URL);
    await press("연결 확인");
    const confirmation = screen.getByRole("group", { name: "연결할 저장소 확인" });
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveTextContent("octocat/study (비공개)");
    expect(callsTo("/link")).toEqual([]);
    await press("연결");
    expect(callsTo("/link").map((call) => JSON.parse(call.body))).toEqual([{ repository_id: 7, public_confirmed: false }]);
    expect(screen.getByRole("status")).toHaveTextContent("연결했습니다. 첫 저장을 시작했습니다.");
    expect(panel()).toHaveFocus();
    expect(button("지금 저장")).toBeDisabled();
  });

  it("공개 저장소는 누구에게나 보임을 따로 확인해야 연결할 수 있다", async () => {
    actionAnswers.check = () => succeeded({ repository: { ...REPOSITORY, private: false, fork: true } });
    await open();
    await press("연결 확인");
    const confirmation = screen.getByRole("group", { name: "연결할 저장소 확인" });
    expect(confirmation).toHaveTextContent("쓴 답이 누구에게나 보입니다");
    expect(confirmation).toHaveTextContent("기여 그래프");
    expect(button("연결")).toBeDisabled();
    await press("연결");
    expect(callsTo("/link")).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox"));
    await press("연결");
    expect(callsTo("/link").map((call) => JSON.parse(call.body))).toEqual([{ repository_id: 7, public_confirmed: true }]);
  });

  it("다시 확인한 저장소에는 앞의 공개 확인이 남지 않는다", async () => {
    actionAnswers.check = () => succeeded({ repository: { ...REPOSITORY, private: false } });
    await open();
    await press("연결 확인");
    fireEvent.click(screen.getByRole("checkbox"));
    await press("그만두기");
    await press("연결 확인");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(button("연결")).toBeDisabled();
  });

  it.each([
    ["account_mismatch", "다시 로그인"], ["not_installed", "고르지 않았습니다"], ["installation_suspended", "멈춰"], ["permission_missing", "권한"],
    ["all_repositories", "모든 저장소"], ["no_repository", "고른 저장소가 없습니다"], ["too_many_repositories", "둘 이상"], ["repository_archived", "보관"],
    ["brand_new", "처리하지 못했습니다"],
  ])("확인의 거절 %s 는 까닭과 할 일을 말한다", async (code, text) => {
    actionAnswers.check = () => backendRejection(409, code);
    await open();
    await press("연결 확인");
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("alert")).not.toHaveTextContent(code);
    expect(button("연결 확인")).toBeEnabled();
  });

  it("공개 여부가 없는 확인의 답은 비공개로 짐작하지 않는다", async () => {
    actionAnswers.check = () => succeeded({ repository: { id: 7, name: "octocat/study" } });
    await open();
    await press("연결 확인");
    expect(screen.getByRole("alert")).toHaveTextContent("저장소를 확인하지 못했습니다");
    expect(screen.queryByRole("button", { name: "연결" })).toBeNull();
  });
});

describe("답을 받지 못한 일 — 되었다고도 안 되었다고도 말하지 않고 상태를 다시 읽는다", () => {
  const UNREAD: [string, Answer][] = [
    ["중계의 기한 초과", () => backendRejection(503, "backend_unreachable")],
    ["까닭을 모르는 500", () => backendRejection(500, "internal")],
    ["엣지의 오류 화면", () => new Response("<html>502</html>", { status: 502 })],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
    ["꼴이 틀린 200", () => succeeded({})],
  ];
  const ACTIONS: [string, string, unknown, () => Promise<void>][] = [
    ["연결", "link", null, async () => { await press("연결 확인"); await press("연결"); }],
    ["저장", "save", LINK, () => press("지금 저장")],
    ["연결 끊기", "unlink", LINK, async () => { await press("연결 끊기"); await press("연결 끊기 확인"); }],
  ];
  it.each(ACTIONS.flatMap(([name, action, link, run]) => UNREAD.map(([label, answer]) => [name, label, action, link, run, answer] as const)))(
    "%s — %s", async (name, _label, action, link, run, answer) => {
      actionAnswers[action] = answer;
      await open(on(link));
      await run();
      expect(callsTo(`/${action}`)).toHaveLength(1);
      expect(callsTo("")).toHaveLength(2);
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(`${name}에 대한 답을 받지 못했습니다`);
      expect(alert).not.toHaveTextContent(/연결했습니다|저장했습니다|끊었습니다|하지 못했습니다/);
      expect(button("다시 확인")).toBeEnabled();
    });

  it("실은 연결되었으면 다시 읽은 상태가 그것을 보인다", async () => {
    actionAnswers.link = () => backendRejection(503, "backend_unreachable");
    await open();
    await press("연결 확인");
    statusAnswer = on(LINK);
    await press("연결");
    expect(panel()).toHaveTextContent("연결된 저장소");
  });
});

describe("지금 저장", () => {
  it("성공 시각이 새로워졌을 때만 저장했다고 말한다", async () => {
    await open(on(LINK));
    await press("지금 저장");
    expect(callsTo("/save").map((call) => call.body)).toEqual(["{}"]);
    expect(screen.getByRole("status")).toHaveTextContent("저장하는 중");
    statusAnswer = on({ ...LINK, last_success_at: "2026-12-26T03:00:02Z" });
    await settle(3_000);
    expect(screen.getByRole("status")).toHaveTextContent("저장했습니다.");
    await settle(30_000);
    expect(callsTo("")).toHaveLength(2);
  });

  it("성공 시각이 그대로인 채 끝났으면 저장했다고 말하지 않는다", async () => {
    await open(on(SAVING));
    statusAnswer = on(LINK);
    await settle(3_000);
    expect(screen.getByRole("status")).toHaveTextContent("");
    expect(screen.getByRole("alert")).toHaveTextContent("저장하지 않고 끝났습니다");
  });

  it("실패로 끝나면 까닭을 알린다", async () => {
    await open(on(SAVING));
    statusAnswer = on({ ...LINK, reason: "rate_limited" });
    await settle(3_000);
    expect(screen.getByRole("alert")).toHaveTextContent("요청 수를 넘어");
    expect(panel()).toHaveTextContent("저장하지 못한 때");
  });

  it("5분이 지나기 전에는 누를 수 없고 언제부터인지 보인다 — 때가 되면 저절로 풀린다", async () => {
    await open(on({ ...LINK, next_manual_save_at: "2026-12-26T03:02:30Z" }));
    expect(button("지금 저장")).toBeDisabled();
    expect(button("지금 저장")).toHaveAccessibleDescription(/12:03부터/);
    await settle(150_000);
    expect(button("지금 저장")).toBeEnabled();
  });

  it.each([[429, "too_soon", "5분에 한 번"], [409, "not_linked", "연결된 저장소가 없어"], [409, "saving", "이미 저장하는 중"]])(
    "거절 %i %s 는 까닭을 말하고 상태를 다시 읽는다", async (status, code, text) => {
      actionAnswers.save = () => backendRejection(status, code);
      await open(on(LINK));
      await press("지금 저장");
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(callsTo("")).toHaveLength(2);
    });
});

describe("하지 못한 것이 확실한 거절", () => {
  it.each([[503, "storage_unavailable", "처리하지 못했습니다"], [503, "busy", "시작하지 못했습니다"], [400, "brand_new", "저장하지 못했습니다."]])(
    "저장의 %i %s — 그렇게 말하고 화면은 그대로 둔다", async (status, code, text) => {
      actionAnswers.save = () => backendRejection(status, code);
      await open(on(LINK));
      await press("지금 저장");
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(panel()).toHaveTextContent("octocat/study");
      expect(button("지금 저장")).toBeEnabled();
      expect(callsTo("")).toHaveLength(1);
    });

  it("끊기의 모르는 낱말은 처리하지 못했다고 말한다", async () => {
    actionAnswers.unlink = () => backendRejection(400, "brand_new");
    await open(on(LINK));
    await press("연결 끊기");
    await press("연결 끊기 확인");
    expect(screen.getByRole("alert")).toHaveTextContent("처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  });

  it("누르는 사이 기능이 꺼졌으면 준비 중으로 바뀐다", async () => {
    actionAnswers.save = () => backendRejection(404, "git_record_unavailable");
    await open(on(LINK));
    await press("지금 저장");
    expect(panel()).toHaveTextContent("아직 준비 중입니다");
  });
});

it.each([["check", 60_000], ["save", 20_000]])("답이 영영 오지 않아도 기한에 끊는다: %s", async (action, timeoutMs) => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  await open(on(action === "check" ? null : LINK));
  await press(action === "check" ? "연결 확인" : "지금 저장");
  expect(timeout.mock.calls.slice(0, 2)).toEqual([[20_000], [timeoutMs]]);
});

describe("저장 중의 되묻기", () => {
  it("3초마다 묻고, 숨은 탭에서는 멈추고, 돌아오면 이어 묻는다", async () => {
    await open(on(SAVING));
    await settle(2_999);
    expect(callsTo("")).toHaveLength(1);
    await settle(1);
    expect(callsTo("")).toHaveLength(2);
    act(() => setVisibility("hidden"));
    await settle(60_000);
    expect(callsTo("")).toHaveLength(2);
    act(() => setVisibility("visible"));
    await settle(3_000);
    expect(callsTo("")).toHaveLength(3);
  });

  it("묻는 도중에 숨겨지면 그 답을 받고 멈춘다", async () => {
    await open(on(SAVING));
    let answer: (response: Response) => void = () => {};
    statusAnswer = () => new Promise((resolve) => { answer = resolve; });
    await settle(3_000);
    act(() => setVisibility("hidden"));
    answer(await on(SAVING)());
    await settle(60_000);
    expect(callsTo("")).toHaveLength(2);
  });

  it("쪽을 떠나면 그만둔다", async () => {
    await open(on(SAVING));
    cleanup();
    await settle(60_000);
    expect(callsTo("")).toHaveLength(1);
  });

  it("연달아 3번 받지 못하면 멈추고, 다시 확인을 누르면 이어진다", async () => {
    await open(on(SAVING));
    statusAnswer = () => backendRejection(503, "backend_unreachable");
    await settle(6_000);
    statusAnswer = on(SAVING);
    await settle(3_000);   // 두 번 실패한 뒤의 성공은 셈을 되돌린다
    statusAnswer = () => backendRejection(503, "backend_unreachable");
    await settle(6_000);
    expect(screen.queryByRole("button", { name: "다시 확인" })).toBeNull();
    await settle(3_000);
    expect(callsTo("")).toHaveLength(7);
    expect(screen.getByRole("alert")).toHaveTextContent("저장이 끝났는지 확인하지 못했습니다");
    await settle(60_000);
    expect(callsTo("")).toHaveLength(7);
    statusAnswer = on(SAVING);
    await press("다시 확인");
    await settle(3_000);
    expect(callsTo("")).toHaveLength(9);
  });

  it("되묻는 중에 로그아웃되면 로그인 안 함으로 바꾸고 멈춘다", async () => {
    await open(on(SAVING));
    statusAnswer = () => backendRejection(401, "login_required");
    await settle(60_000);
    expect(panel()).toHaveTextContent("로그인이 필요합니다");
    expect(callsTo("")).toHaveLength(2);
  });

  it("끊는 동안 늦게 온 되묻기의 답이 끊은 연결을 되살리지 않는다", async () => {
    await open(on(SAVING));
    let answer: (response: Response) => void = () => {};
    statusAnswer = () => new Promise((resolve) => { answer = resolve; });
    await settle(3_000);
    await press("연결 끊기");
    await press("연결 끊기 확인");
    answer(await on(SAVING)());
    await settle(10_000);
    expect(screen.getByRole("status")).toHaveTextContent("연결을 끊었습니다");
    expect(panel()).not.toHaveTextContent("octocat/study");
  });
});

describe("연결 끊기", () => {
  it("두 걸음이다 — 파일이 남음을 말하고, 그만두면 초점이 돌아온다", async () => {
    await open(on(LINK));
    await press("연결 끊기");
    const confirmation = screen.getByRole("group", { name: "연결을 끊기 전 확인" });
    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveTextContent("저장소에 이미 올라간 파일은 그대로 남습니다");
    await press("그만두기");
    expect(button("연결 끊기")).toHaveFocus();
    expect(callsTo("/unlink")).toEqual([]);
    await press("연결 끊기");
    await press("연결 끊기 확인");
    expect(callsTo("/unlink").map((call) => call.body)).toEqual([JSON.stringify({ confirm: "unlink", link_id: LINK_ID })]);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("저장소 연결하기");
    expect(panel()).toHaveFocus();
  });

  it("다른 창에서 이미 끊었으면 끊었다고 말하지 않는다", async () => {
    actionAnswers.unlink = () => succeeded({ unlinked: false });
    await open(on(LINK));
    await press("연결 끊기");
    await press("연결 끊기 확인");
    expect(screen.getByRole("status")).toHaveTextContent("이미 끊겨 있었습니다.");
  });
});

it("이 쪽에서 기록을 지워 로그아웃되면 상태를 다시 읽는다", async () => {
  await open(on(LINK));
  statusAnswer = () => backendRejection(401, "login_required");
  act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
  await settle();
  expect(panel()).toHaveTextContent("로그인이 필요합니다");
  expect(panel()).not.toHaveTextContent("octocat/study");
});

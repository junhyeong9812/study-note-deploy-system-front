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
const OTHER_LINK_ID = "22222222-2222-4222-8222-222222222222";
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
    ["연결의 번호가 없는 답", on({ ...LINK, link_id: undefined })],
    ["success 가 참이 아닌 200", () => backendResponse(200, { success: false, data: { available: false, install_url: null, link: null } })],
    ["꼴이 틀린 답", on({ ...LINK, private: undefined })],
    ["모르는 상태", on({ ...LINK, state: "paused" })],
  ])("상태를 받지 못하면 꺼졌다거나 연결이 없다고 말하지 않고 다시 확인하게 한다: %s", async (_label, answer) => {
    await open(answer);
    expect(screen.getByRole("alert")).toHaveTextContent("지금의 상태를 확인하지 못했습니다");
    expect(panel()).not.toHaveTextContent(/준비 중|저장소 연결하기/);
    await press("다시 확인");
    expect(screen.getByRole("alert")).toHaveTextContent("지금의 상태를 확인하지 못했습니다");
    expect(panel()).toHaveFocus();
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
    expect(screen.getByRole("alert")).toHaveTextContent("이미 올린 답과 그 이력은 누구나 볼 수 있습니다");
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
    ["success 가 참이 아닌 200", () => backendResponse(200, { success: false, data: { link: LINK, unlinked: true } })],
    ["모르는 낱말의 503", () => backendRejection(503, "brand_new")],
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
    expect(callsTo("/save").map((call) => call.body)).toEqual([JSON.stringify({ link_id: LINK_ID })]);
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

  it.each([[429, "too_soon", "5분에 한 번"], [409, "not_linked", "연결된 저장소가 없어"]])(
    "거절 %i %s 는 까닭을 말하고 상태를 다시 읽는다", async (status, code, text) => {
      actionAnswers.save = () => backendRejection(status, code);
      await open(on(LINK));
      await press("지금 저장");
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(callsTo("")).toHaveLength(2);
    });
});

it("저장의 409 saving 은 다시 읽은 상태가 저장 중이면 이미 저장하는 중이라고 말한다", async () => {
  actionAnswers.save = () => backendRejection(409, "saving");
  await open(on(LINK));
  statusAnswer = on(SAVING);
  await press("지금 저장");
  expect(screen.getByRole("alert")).toHaveTextContent("이미 저장하는 중입니다.");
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

describe("공개 저장소와 올라가는 것", () => {
  it.each([[true, "비공개 · 마지막으로 확인한 때 기준"], [false, "공개(쓴 답이 누구에게나 보입니다) · 마지막으로 확인한 때 기준"]])(
    "연결된 저장소의 공개 여부 — 비공개 %s", async (isPrivate, text) => {
      await open(on({ ...LINK, private: isPrivate }));
      expect(screen.getByText("공개 여부").nextElementSibling?.textContent).toBe(text);
    });

  it("확인 묶음은 저장소 이름과 공개 경고로, 확인 칸은 경고로 설명된다", async () => {
    actionAnswers.check = () => succeeded({ repository: { ...REPOSITORY, private: false } });
    await open();
    await press("연결 확인");
    const confirmation = screen.getByRole("group", { name: "연결할 저장소 확인" });
    expect(confirmation).toHaveAccessibleDescription(/octocat\/study \(공개\).*쓴 답이 누구에게나 보입니다/);
    expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(/쓴 답이 누구에게나 보입니다/);
  });

  it("비공개 저장소의 확인 묶음은 이름과 비공개로 설명된다", async () => {
    await open();
    await press("연결 확인");
    expect(screen.getByRole("group", { name: "연결할 저장소 확인" })).toHaveAccessibleDescription("octocat/study (비공개)");
  });

  it("무엇이 올라가는지 빠짐없이 말한다", async () => {
    await open();
    expect(panel()).toHaveTextContent("쓴 답과 채점, 예측과 대조의 설명, 연결해 쓴 글, 읽음 표시");
  });
});

const deleteRecords = async () => {
  act(() => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
  await settle();
};
const OTHER_LINK = { ...LINK, link_id: OTHER_LINK_ID };
/** 부르는 쪽이 답할 때까지 기다리는 답 */
function held(): { answer: Answer; reply: (answer: Answer) => Promise<void> } {
  let resolve: (response: Response) => void = () => {};
  return {
    answer: () => new Promise((done) => { resolve = done; }),
    reply: async (answer) => { resolve(await answer()); await settle(); },
  };
}

describe("화면이 본 연결과 지금의 연결이 다를 때", () => {
  it("끊기의 409 link_changed 는 끊지 않았다고 알리고 상태를 다시 읽는다", async () => {
    actionAnswers.unlink = () => backendRejection(409, "link_changed");
    await open(on(LINK));
    statusAnswer = on({ ...OTHER_LINK, repository_name: "octocat/other" });
    await press("연결 끊기");
    await press("연결 끊기 확인");
    expect(callsTo("")).toHaveLength(2);
    expect(panel()).toHaveTextContent("octocat/other");
    expect(screen.getByRole("alert")).toHaveTextContent("연결이 바뀌어 처리하지 않았습니다");
  });

  it("저장의 409 link_changed 는 저장하지 않았다고 알리고, 다시 읽은 연결의 이름과 공개 여부를 보인다", async () => {
    actionAnswers.save = () => backendRejection(409, "link_changed");
    await open(on(LINK));
    statusAnswer = on({ ...OTHER_LINK, repository_name: "octocat/other", private: false, last_success_at: "2026-12-26T03:00:02Z" });
    await press("지금 저장");
    expect(callsTo("/save")).toHaveLength(1);
    expect(callsTo("")).toHaveLength(2);
    expect(screen.getByRole("alert")).toHaveTextContent("연결이 바뀌어 처리하지 않았습니다");
    expect(screen.getByText("저장소", { selector: "dt" }).nextElementSibling).toHaveTextContent("octocat/other");
    expect(screen.getByText("공개 여부").nextElementSibling).toHaveTextContent("공개(쓴 답이 누구에게나 보입니다)");
    expect(panel()).not.toHaveTextContent(/저장했습니다|octocat\/study/);
  });

  it("연결의 409 link_changed 도 상태를 다시 읽고 확인한 저장소를 비운다", async () => {
    actionAnswers.link = () => backendRejection(409, "link_changed");
    await open();
    await press("연결 확인");
    statusAnswer = on(OTHER_LINK);
    await press("연결");
    expect(callsTo("")).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("연결된 저장소");
    expect(screen.getByRole("alert")).toHaveTextContent("연결이 바뀌어 처리하지 않았습니다");
  });

  it("저장이 끝난 것이 다른 연결이면 저장했다고도 저장하지 않았다고도 말하지 않는다", async () => {
    await open(on(SAVING));
    statusAnswer = on({ ...OTHER_LINK, last_success_at: "2026-12-26T03:00:02Z" });
    await settle(3_000);
    expect(panel()).not.toHaveTextContent(/저장했습니다|저장하지 않고 끝났습니다/);
  });

  it("저장소 이름이 같아도 연결이 바뀌면 앞 연결에게 물은 끊기의 확인이 닫히고 초점은 칸에 남는다", async () => {
    await open(on(LINK));
    await press("연결 끊기");
    statusAnswer = on(OTHER_LINK);
    await deleteRecords();
    expect(screen.queryByRole("group", { name: "연결을 끊기 전 확인" })).toBeNull();
    expect(panel()).toHaveFocus();
  });
});

describe("앞선 일의 글과 확인해 둔 저장소", () => {
  it("화면의 종류가 바뀌면 앞선 글을 비우고, 초점이 칸 안에 있었으면 칸에 둔다", async () => {
    actionAnswers.check = () => backendRejection(409, "no_repository");
    await open();
    await press("연결 확인");
    act(() => button("연결 확인").focus());
    statusAnswer = () => backendRejection(401, "login_required");
    await deleteRecords();
    expect(panel()).toHaveTextContent("로그인이 필요합니다");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(panel()).toHaveFocus();
  });

  it("칸 밖에 있던 초점은 옮기지 않는다", async () => {
    await open(on(LINK));
    const outside = screen.getByRole("link", { name: "저장하는 정보와 지우는 법" });
    act(() => outside.focus());
    statusAnswer = () => backendRejection(401, "login_required");
    await deleteRecords();
    expect(outside).toHaveFocus();
  });

  it("앞선 글이 있어도 상태를 확인하지 못했으면 그렇게 말한다", async () => {
    actionAnswers.save = () => backendRejection(503, "busy");
    await open(on(LINK));
    await press("지금 저장");
    statusAnswer = () => backendRejection(503, "storage_unavailable");
    await deleteRecords();
    expect(screen.getByRole("alert")).toHaveTextContent(/^지금의 상태를 확인하지 못했습니다/);
  });

  it("거절의 글이 있어도 다시 읽기에 실패했으면 둘 다 말한다", async () => {
    actionAnswers.unlink = () => backendRejection(409, "link_changed");
    await open(on(LINK));
    statusAnswer = () => backendRejection(503, "storage_unavailable");
    await press("연결 끊기");
    await press("연결 끊기 확인");
    expect(screen.getByRole("alert")).toHaveTextContent(/연결이 바뀌어 처리하지 않았습니다.*지금의 상태를 확인하지 못했습니다/);
    expect(button("다시 확인")).toBeEnabled();
  });

  it.each([["repository_changed"], ["github_unavailable"]])("연결을 거절당하면 확인해 둔 저장소를 비운다: %s", async (code) => {
    actionAnswers.link = () => backendRejection(409, code);
    await open();
    await press("연결 확인");
    await press("연결");
    expect(screen.queryByRole("group", { name: "연결할 저장소 확인" })).toBeNull();
    expect(button("연결 확인")).toBeEnabled();
  });

  const STOPPED = { ...LINK, state: "stopped", reason: "became_public" };
  it.each<[string, () => Promise<void>]>([
    ["저장을 시작하면", async () => { actionAnswers.save = () => backendRejection(503, "busy"); await press("지금 저장"); }],
    ["끊기를 시작하면", async () => { actionAnswers.unlink = () => backendRejection(503, "storage_unavailable"); await press("연결 끊기"); await press("연결 끊기 확인"); }],
    ["연결이 바뀌면", async () => { statusAnswer = on({ ...STOPPED, link_id: OTHER_LINK_ID }); await deleteRecords(); }],
  ])("%s 확인해 둔 저장소를 비운다", async (_label, run) => {
    await open(on(STOPPED));
    await press("연결 확인");
    expect(screen.getByRole("group", { name: "연결할 저장소 확인" })).toBeInTheDocument();
    await run();
    expect(screen.queryByRole("group", { name: "연결할 저장소 확인" })).toBeNull();
  });

  it("확인을 그만두면 초점이 칸에 남는다", async () => {
    await open();
    await press("연결 확인");
    await press("그만두기");
    expect(panel()).toHaveFocus();
  });
});

describe("된 것보다 많이 말하지 않는다", () => {
  it("연결의 답이 저장 중이 아니면 연결했다고만 말한다 — 첫 저장이 이미 끝났을 수 있다", async () => {
    actionAnswers.link = () => succeeded({ link: LINK });
    await open();
    await press("연결 확인");
    await press("연결");
    expect(screen.getByRole("status").textContent).toBe("연결했습니다.");
  });

  it.each([["연결 없음", null], ["다시 연결하는 중", { ...LINK, state: "stopped", reason: "repository_gone" }]])(
    "확인의 답이 없으면 연결이 바뀌지 않았다고 말한다: %s", async (_label, link) => {
      actionAnswers.check = () => { throw new TypeError("fetch failed"); };
      await open(on(link));
      await press("연결 확인");
      expect(panel()).toHaveTextContent("저장소를 확인하지 못했습니다. 연결은 바뀌지 않았습니다.");
      expect(panel()).not.toHaveTextContent("아직 연결하지 않았습니다");
    });

  it("409 saving 뒤 다시 읽으니 끝나 있으면 저장하는 중이라고 말하지 않는다", async () => {
    actionAnswers.save = () => backendRejection(409, "saving");
    await open(on(LINK));
    await press("지금 저장");
    expect(panel()).not.toHaveTextContent("저장하는 중");
    expect(screen.getByRole("alert")).toHaveTextContent("다른 저장이 먼저 시작되어");
  });
});

describe("늦게 온 답과 겹친 일", () => {
  it("일하는 동안 기록을 지웠으면 답을 그린 뒤 상태를 한 번 더 읽는다", async () => {
    const saving = held();
    actionAnswers.save = saving.answer;
    await open(on(LINK));
    await press("지금 저장");
    statusAnswer = () => backendRejection(401, "login_required");
    await deleteRecords();
    await saving.reply(() => succeeded({ link: SAVING }, 202));
    expect(panel()).toHaveTextContent("로그인이 필요합니다");
    expect(panel()).not.toHaveTextContent("octocat/study");
  });

  it("일을 시작하기 전에 나간 물음의 답은 일하는 동안 와도 그리지 않는다", async () => {
    await open(on(LINK));
    const early = held();
    statusAnswer = early.answer;
    await deleteRecords();
    actionAnswers.save = held().answer;
    await press("지금 저장");
    await early.reply(on(null));
    expect(panel()).toHaveTextContent("octocat/study");
  });

  it("먼저 나간 물음의 늦은 답이 나중 물음의 답을 덮지 않는다", async () => {
    await open(on(LINK));
    const early = held();
    statusAnswer = early.answer;
    await deleteRecords();
    statusAnswer = () => backendRejection(401, "login_required");
    await deleteRecords();
    await early.reply(on(LINK));
    expect(panel()).toHaveTextContent("로그인이 필요합니다");
  });
});

describe("하루 한 번 저장", () => {
  const OVERDUE = "이틀 넘게 저장되지 않았습니다.";
  const RETRIES = "자동으로 다시 저장합니다.";
  const RESUMES = "저장되면 하루 한 번 저장도 다시 이어집니다.";
  /** 자동 저장이 있는 backend 의 연결 — 위의 LINK 에는 두 칸이 없다(옛 backend) */
  const DAILY = { ...LINK, overdue: false, next_auto_save_at: "2026-12-26T20:00:00Z" };
  const NOT_SCHEDULED = { ...DAILY, next_auto_save_at: null };
  const factOf = (name: string) => screen.queryByText(name, { selector: "dt" })?.nextElementSibling?.textContent;

  /** 까닭 | 앞 문장 | 저절로 다시 할 때 | 옛 backend | 멈췄을 때 */
  const AGAIN = "잠시 뒤 '지금 저장'을 다시 눌러 주세요.";
  const REASONS: [string, string, string, string, string][] = [
    ["github_unavailable", "GitHub 에서 답을 받지 못해 저장하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["rate_limited", "GitHub 이 정한 요청 수를 넘어 저장하지 못했습니다.", RETRIES, "한 시간쯤 뒤 '지금 저장'을 다시 눌러 주세요.", "한 시간쯤 뒤 '지금 저장'을 다시 눌러 주세요."],
    ["content_unavailable", "사이트가 노트를 읽지 못해 저장하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["storage_unavailable", "사이트가 학습 기록을 읽거나 쓰지 못해 저장하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["internal", "사이트 쪽 문제로 저장하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["branch_moved", "저장하는 동안 저장소에 다른 커밋이 올라와 저장하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["timed_out", "시간이 너무 오래 걸려 저장을 끝내지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["interrupted", "저장하는 도중에 끊겨 끝났는지 확인하지 못했습니다.", RETRIES, AGAIN, AGAIN],
    ["app_misconfigured", "사이트 쪽의 GitHub 설정이 잘못되어 저장하지 못했습니다.", "사이트에서 고치면 자동으로 다시 저장합니다.", "사이트에서 고칠 때까지는 저장되지 않습니다.", "사이트에서 고칠 때까지는 저장되지 않습니다."],
    ["rejected", "GitHub 이 저장을 거절했습니다.", RETRIES, "저장소의 설정을 확인한 뒤 '지금 저장'을 다시 눌러 주세요.", "저장소의 설정을 확인한 뒤 '지금 저장'을 눌러 주세요."],
  ];
  it.each(REASONS.flatMap(([reason, happened, automatic, old, stopped]) => [
    [reason, "연결됨", { ...DAILY, reason }, `${happened} ${automatic}`],
    [reason, "연결됨 · 옛 backend", { ...LINK, reason }, `${happened} ${old}`],
    [reason, "멈춤", { ...NOT_SCHEDULED, state: "stopped", reason }, `${happened} ${stopped}`],
    [reason, "멈춤인데 시각이 온 답", { ...DAILY, state: "stopped", reason }, `${happened} ${stopped}`],
  ] as const))("까닭 %s — %s: 저절로 다시 하는 연결에만 자동이라고 말한다", async (_reason, _label, link, text) => {
    await open(on(link));
    expect(screen.getByRole("alert").textContent).toBe(text);
  });

  it.each(REASONS.map(([reason]) => reason))("저절로 다시 하는 까닭 %s 는 누르라고 하지 않는다 — 실패한 직후에는 단추가 막혀 있다", async (reason) => {
    await open(on({ ...DAILY, reason, last_attempt_at: "2026-12-26T02:59:00Z", next_manual_save_at: "2026-12-26T03:04:00Z" }));
    expect(button("지금 저장")).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/자동으로 다시 저장합니다\.$/);
    expect(panel()).not.toHaveTextContent("눌러 주세요");
  });

  it.each([
    ["branch_protected", "규칙을 바꾼 뒤 '지금 저장'을 눌러 주세요."], ["path_conflict", "그것을 옮기거나 지운 뒤 '지금 저장'을 눌러 주세요."],
    ["became_public", "공개로 두려면 다시 연결해 주세요."],
  ])("고친 뒤 눌러야 하는 멈춤 %s 는 저장되면 자동 저장도 이어진다고 말한다", async (reason, todo) => {
    await open(on({ ...NOT_SCHEDULED, state: "stopped", reason }));
    expect(screen.getByRole("alert").textContent?.endsWith(`${todo} ${RESUMES}`)).toBe(true);
  });

  it.each(["installation_gone", "repository_gone", "permission_missing", "too_large", "tree_too_large", "brand_new"])(
    "그 밖의 까닭 %s 는 자동 저장을 말하지 않는다", async (reason) => {
      await open(on({ ...NOT_SCHEDULED, state: "stopped", reason }));
      expect(screen.getByRole("alert")).not.toHaveTextContent(/자동|하루 한 번/);
    });

  it.each<[string, unknown, string | undefined]>([
    ["앞날", DAILY, "2026-12-27 05:00 (한국 시간)"],
    ["지금", { ...DAILY, next_auto_save_at: NOW.toISOString() }, "곧 합니다"],
    ["지난 시각", { ...DAILY, next_auto_save_at: "2026-12-26T02:59:59Z" }, "곧 합니다"],
    ["null", NOT_SCHEDULED, undefined],
    ["옛 backend", LINK, undefined],
    ["시각이 아닌 글", { ...DAILY, next_auto_save_at: "내일" }, undefined],
    ["시각이 아닌 수", { ...DAILY, next_auto_save_at: 5 }, undefined],
  ])("다음 자동 저장의 줄: %s", async (_label, link, text) => {
    await open(on(link));
    expect(factOf("다음 자동 저장")).toBe(text);
    expect(factOf("마지막 저장")).toBe("2026-12-26 05:00 (한국 시간)");
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["까닭이 없으면 그것만", {}, OVERDUE],
    ["다시 하는 까닭 앞에", { reason: "github_unavailable" }, `${OVERDUE} GitHub 에서 답을 받지 못해 저장하지 못했습니다. ${RETRIES}`],
    ["멈춘 까닭 앞에", { state: "stopped", reason: "branch_protected", next_auto_save_at: null },
      `${OVERDUE} 저장소의 기본 브랜치에 바로 쓸 수 없게 되어 있습니다(브랜치 보호나 서명 규칙). 규칙을 바꾼 뒤 '지금 저장'을 눌러 주세요. ${RESUMES}`],
  ])("이틀 넘게 저장되지 않았음을 알림 하나로 말한다: %s", async (_label, changes, text) => {
    await open(on({ ...DAILY, overdue: true, ...changes }));
    expect(screen.getByRole("alert").textContent).toBe(text);
  });

  it.each<[string, unknown]>([
    ["거짓", DAILY], ["옛 backend", LINK], ["참거짓이 아닌 글", { ...DAILY, overdue: "true" }], ["저장 중", { ...NOT_SCHEDULED, saving: true, overdue: true }],
  ])("이틀 넘게라고 말하지 않는다: %s", async (_label, link) => {
    await open(on(link));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(panel()).toHaveTextContent("octocat/study");
  });

  it("자동 저장을 기다리며 상태를 되묻지 않는다", async () => {
    await open(on({ ...DAILY, next_auto_save_at: "2026-12-26T03:01:00Z", overdue: true, reason: "internal" }));
    await settle(10 * 60_000);
    expect(callsTo("")).toHaveLength(1);
  });

  it("연결하기 전에 하루 한 번 자동으로 저장함을 말한다", async () => {
    await open();
    expect(panel()).toHaveTextContent("연결하면 한 번 저장하고, 그 뒤에는 하루에 한 번(새벽 5시 무렵) 자동으로 저장합니다. '지금 저장'으로 바로 저장할 수도 있습니다.");
  });

  it.each([[false, true], [true, false]])("공개 저장소의 확인에만 새 답도 저절로 올라감을 말한다 — 비공개 %s", async (isPrivate, shown) => {
    actionAnswers.check = () => succeeded({ repository: { ...REPOSITORY, private: isPrivate } });
    await open();
    await press("연결 확인");
    const text = "연결해 두면 새로 쓴 답도 하루에 한 번 자동으로 올라갑니다. 연결을 끊으면 멈춥니다.";
    expect(screen.getByRole("group", { name: "연결할 저장소 확인" }).textContent?.includes(text)).toBe(shown);
  });
});

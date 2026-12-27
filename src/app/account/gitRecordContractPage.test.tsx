// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { accountReply, backendResponse } from "@/shared/api/fakeBackend.testing";
import {
  ANONYMOUS, GIT_RECORD, INSTALL_URL, LINK, LINK_ID, OFF, REPOSITORY, SETTINGS_URL, button, callsTo, content, contentText, edgeError, hasButton, loadPage,
  newTexts, openPage, pending, press, record, rejected, settle, shownTexts, startFakeScreen, statusReads, stopFakeScreen, succeeded, unlinkConfirmation, unreachable,
  type Answer, type FakeScreen,
} from "./gitRecordContract.testing";

/* 깃 저장의 쪽 — 상태마다의 화면과 단추가 보내는 요청. 되묻기는 gitRecordContractPolling.test.tsx */

const QUERY_MARK = "zqmark7";
const navigation = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/git-record",
  useSearchParams: () => new URLSearchParams(navigation.query),
}));

const UNKNOWN_TEXT = "저장하지 못했습니다";
const PUBLIC_WARNING = "답이 누구에게나 보입니다";

let fake: FakeScreen;
beforeEach(() => { navigation.query = ""; fake = startFakeScreen(); });
afterEach(stopFakeScreen);

const sentBodies = (action: string) => callsTo(fake, action).map((call) => JSON.parse(call.body));

async function openChecked(repository: typeof REPOSITORY = REPOSITORY) {
  fake.check = succeeded({ repository });
  await openPage();
  await press(button("연결 확인"));
}
/** 공개 저장소의 따로 누르는 확인 — 확인 칸이든 단추든 하나를 더 눌러 연결까지 간다 */
async function confirmPublic() {
  const box = within(content()).queryByRole("checkbox");
  if (box !== null) {
    await press(box);
    await press(button(/연결(?! 확인)/));
    return;
  }
  const choices = screen.getAllByRole<HTMLButtonElement>("button", { name: /공개|연결|확인/ })
    .filter((choice) => !choice.disabled && !/^연결 확인$|그만|취소/.test(choice.textContent ?? ""));
  await press(choices[choices.length - 1]);
  if (callsTo(fake, "link").length === 0) await press(button("연결"));
}

describe("쪽", () => {
  it("색인하지 않는다", async () => {
    const module = await loadPage();
    const metadata = module.metadata ?? await module.generateMetadata({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }, Promise.resolve({}));
    const { robots } = metadata;
    expect(typeof robots === "string" ? robots.includes("noindex") : robots?.index === false).toBe(true);
  });

  it("주소의 질의를 그리지도 보내지도 않는다", async () => {
    const query = { installation_id: `${QUERY_MARK}1`, setup_action: `${QUERY_MARK}2`, reason: `${QUERY_MARK}3` };
    navigation.query = new URLSearchParams(query).toString();
    window.history.replaceState(null, "", `/account/git-record?${navigation.query}`);
    await openPage(query);
    await press(button("연결 확인"));
    await press(button("연결"));
    expect(callsTo(fake, "link")).toHaveLength(1);
    expect(content().innerHTML).not.toContain(QUERY_MARK);
    const gitRecordCalls = fake.calls.filter((call) => call.url.pathname.startsWith(GIT_RECORD));
    expect(gitRecordCalls.map((call) => call.url.search).join("")).toBe("");
    expect(gitRecordCalls.map((call) => call.body).join("")).not.toContain(QUERY_MARK);
  });
});

describe("상태마다의 화면", () => {
  it.each<[string, Answer]>([
    ["로그인한 사람", () => accountReply({ available: true, logged_in: true, login: "octocat" })],
    ["로그인 기능도 꺼짐", () => accountReply()],
  ])("꺼짐 — 준비 중이라고만 하고 누를 것이 없다: %s", async (_label, account) => {
    fake.account = account;
    fake.record = OFF;
    await openPage();
    expect(contentText()).toContain("아직 준비 중입니다");
    expect(hasButton(/연결|저장/)).toBe(false);
  });

  it("로그인 안 함 — 로그인으로 가는 길이 있고 연결의 단추는 없다", async () => {
    fake.account = () => accountReply(ANONYMOUS);
    fake.record = rejected(401, "login_required");
    await openPage();
    expect(contentText()).toContain("로그인");
    expect(content().querySelector('a[href^="/api/account/login"]')).not.toBeNull();
    expect(contentText()).not.toContain("아직 준비 중입니다");
    expect(hasButton(/연결 확인|지금 저장|연결 끊기/)).toBe(false);
  });

  it("연결 없음 — 비공개 저장소 · 하나만 고르기 · '연결 확인'의 차례로 안내하고, 누르기 전에는 확인을 보내지 않는다", async () => {
    await openPage();
    const text = contentText();
    expect(text).toMatch(/비공개.*하나만.*연결 확인/);
    expect(content().querySelector(`a[href="${INSTALL_URL}"]`)).not.toBeNull();
    expect(button("연결 확인")).toBeEnabled();
    expect(fake.calls.filter((call) => call.method === "POST")).toEqual([]);
  });

  it.each<[string, Answer]>([["503", rejected(503, "storage_unavailable")], ["닿지 못함", unreachable], ["엣지의 오류 화면", edgeError]])(
    "상태를 받지 못하면 꺼짐 · 로그인 안 함 · 연결 없음 어느 것으로도 말하지 않는다: %s", async (_label, answer) => {
      fake.record = answer;
      await openPage();
      expect(contentText()).not.toContain("아직 준비 중입니다");
      expect(content().querySelector('a[href^="/api/account/login"]')).toBeNull();
      expect(hasButton(/연결 확인|지금 저장|연결 끊기/)).toBe(false);
      expect(contentText()).toMatch(/못했|없습니다|다시/);
    });

  it("연결됨 — 저장소의 이름 · 마지막 저장의 날 · '지금 저장' · '연결 끊기' · 설정의 링크", async () => {
    fake.record = record(LINK);
    await openPage();
    expect(contentText()).toContain("octocat/my-study");
    expect(contentText()).toContain("비공개");
    expect(contentText()).toMatch(/마지막 저장.*12\D{1,3}26/);
    expect(button("지금 저장")).toBeEnabled();
    expect(button("연결 끊기")).toBeEnabled();
    expect(content().querySelector(`a[href="${SETTINGS_URL}"]`)).not.toBeNull();
  });

  it("연결된 저장소가 공개인지 비공개인지에 따라 보이는 글이 다르다", async () => {
    fake.record = record(LINK);
    await openPage();
    const privateTexts = shownTexts();
    cleanup();
    fake.record = record({ ...LINK, private: false });
    await openPage();
    expect(newTexts(privateTexts)).toMatch(/(?<!비)공개/);
  });

  it("한 번도 저장하지 못했으면 날을 지어내지 않는다", async () => {
    fake.record = record({ ...LINK, last_success_at: null, last_attempt_at: null });
    await openPage();
    expect(contentText()).toContain("octocat/my-study");
    expect(contentText()).not.toMatch(/Invalid|1970|null|undefined|NaN/);
  });

  it("저장 중 — 그렇다고 말하고 '지금 저장'을 누를 수 없다", async () => {
    fake.record = record({ ...LINK, saving: true });
    await openPage();
    expect(contentText()).toMatch(/저장(하는)? 중/);
    expect(screen.queryAllByRole<HTMLButtonElement>("button", { name: "지금 저장" }).every((element) => element.disabled)).toBe(true);
  });
});

describe("실패의 낱말", () => {
  /** 까닭이 없는 화면에 없던 글만 */
  async function reasonTexts(state: string, reason: string): Promise<string> {
    fake.record = record(LINK);
    await openPage();
    const before = shownTexts();
    cleanup();
    fake.record = record({ ...LINK, state, reason });
    await openPage();
    return newTexts(before);
  }

  it.each<[string, string, RegExp]>([
    ["linked", "github_unavailable", /GitHub/], ["linked", "rate_limited", /한도|제한|많|요청 수/], ["linked", "content_unavailable", /글|노트|내용/],
    ["linked", "storage_unavailable", /저장|기록/], ["linked", "internal", /저장/], ["linked", "branch_moved", /브랜치|커밋|바뀌|움직/],
    ["linked", "app_misconfigured", /설정|사이트/], ["linked", "rejected", /거절|거부|받지/], ["linked", "timed_out", /시간|오래|10분/],
    ["linked", "interrupted", /도중|중간|중단|끊|멈/], ["stopped", "rejected", /거절|거부|받지/],
    ["stopped", "installation_gone", /설치|App|앱/], ["stopped", "repository_gone", /저장소/], ["stopped", "permission_missing", /권한/],
    ["stopped", "became_public", /공개/], ["stopped", "branch_protected", /보호|규칙|서명/], ["stopped", "path_conflict", /study-record|폴더|파일/],
    ["stopped", "too_large", /크|커|큽|넘/], ["stopped", "tree_too_large", /크|커|큽|많|넘/],
  ])("%s · %s — 까닭을 고정 문구로 말하고 낱말 자체는 그리지 않는다", async (state, reason, meaning) => {
    const texts = await reasonTexts(state, reason);
    expect(texts).toMatch(meaning);
    expect(contentText()).not.toContain(reason);
  });

  it("아는 낱말의 글은 모르는 낱말의 글과 다르다", async () => {
    const unknown = await reasonTexts("stopped", "brand_new_word");
    for (const reason of ["installation_gone", "repository_gone", "permission_missing", "became_public", "branch_protected", "path_conflict", "too_large", "tree_too_large"]) {
      cleanup();
      expect(await reasonTexts("stopped", reason), reason).not.toBe(unknown);
    }
  });

  it.each([["linked", "brand_new_word"], ["stopped", "brand_new_word"], ["stopped", "constructor"], ["linked", "<img src=x>"]])(
    "모르는 낱말(%s · %s)은 '저장하지 못했습니다'이고 받은 글자를 그리지 않는다", async (state, reason) => {
      expect(await reasonTexts(state, reason)).toContain(UNKNOWN_TEXT);
      expect(contentText()).not.toContain(reason);
      expect(content().querySelector("img")).toBeNull();
    });

  it.each(["became_public", "installation_gone", "repository_gone", "permission_missing"])("%s 는 다시 연결하는 길을 함께 보인다 — 확인까지 갈 수 있다", async (reason) => {
    fake.record = record({ ...LINK, state: "stopped", reason, private: reason !== "became_public" });
    await openPage();
    if (!hasButton("연결 확인")) await press(button(/다시 연결/));
    await press(button("연결 확인"));
    expect(sentBodies("check")).toEqual([{}]);
  });

  it("멈췄어도 '지금 저장'을 누를 수 있고, 받아들여지면 저장 중이 된다", async () => {
    fake.record = record({ ...LINK, state: "stopped", reason: "branch_protected" });
    await openPage();
    fake.record = record({ ...LINK, saving: true });
    await press(button("지금 저장"));
    expect(sentBodies("save")).toEqual([{ link_id: LINK_ID }]);
    expect(callsTo(fake, "save")[0].headers.get("content-type")).toBe("application/json");
    expect(contentText()).toMatch(/저장(하는)? 중/);
  });
});

describe("연결", () => {
  it("'연결 확인'은 빈 JSON 을 보내고, 찾은 저장소를 보일 뿐 아직 연결하지 않는다", async () => {
    await openChecked();
    expect(sentBodies("check")).toEqual([{}]);
    expect(callsTo(fake, "check")[0].headers.get("content-type")).toBe("application/json");
    expect(contentText()).toContain(REPOSITORY.name);
    expect(contentText()).not.toContain(PUBLIC_WARNING);
    expect(button("연결")).toBeEnabled();
    expect(callsTo(fake, "link")).toEqual([]);
  });

  it("비공개 저장소는 '연결' 한 번으로 화면이 본 번호를 보내고, 첫 저장이 도는 화면이 된다", async () => {
    await openChecked();
    fake.record = record({ ...LINK, saving: true });
    await press(button("연결"));
    expect(sentBodies("link")).toEqual([{ repository_id: 4242, public_confirmed: false }]);
    expect(callsTo(fake, "link")[0].headers.get("content-type")).toBe("application/json");
    expect(contentText()).toMatch(/저장(하는)? 중/);
    expect(hasButton("연결 끊기")).toBe(true);
  });

  it("첫 저장을 시작하지 못했어도(saving 거짓) 연결은 된 것이다", async () => {
    fake.link = succeeded({ link: { ...LINK, last_success_at: null } });
    await openChecked();
    fake.record = record({ ...LINK, last_success_at: null });
    await press(button("연결"));
    expect(button("지금 저장")).toBeEnabled();
    expect(contentText()).not.toContain("하지 못했습니다");
  });

  it("공개 저장소는 답이 보인다고 알리고, 따로 확인하기 전에는 보내지 않는다", async () => {
    await openChecked({ ...REPOSITORY, private: false });
    expect(contentText()).toContain(PUBLIC_WARNING);
    for (const linkButton of screen.queryAllByRole("button", { name: "연결" })) await press(linkButton);
    expect(callsTo(fake, "link")).toEqual([]);
    await confirmPublic();
    expect(sentBodies("link")).toEqual([{ repository_id: 4242, public_confirmed: true }]);
  });

  it.each<[string, number, string, RegExp]>([
    ["check", 409, "account_mismatch", /로그인|계정/], ["check", 409, "not_installed", /설치|고르|골라/],
    ["check", 409, "installation_suspended", /멈|정지|중지|중단/], ["check", 409, "permission_missing", /권한/],
    ["check", 409, "all_repositories", /하나|전체|모든/], ["check", 409, "no_repository", /저장소/],
    ["check", 409, "too_many_repositories", /하나/], ["check", 409, "repository_archived", /보관/],
    ["check", 503, "github_unavailable", /GitHub/], ["check", 503, "git_record_misconfigured", /설정|사이트/],
    ["check", 429, "too_many_requests", /잠시|분/], ["link", 409, "repository_changed", /바뀌|바뀐|달라|다릅|다른/],
    ["link", 409, "repository_public", /공개/], ["link", 409, "link_changed", /바뀌|바뀐|달라|다른/], ["link", 429, "too_many_requests", /잠시|분/],
  ])("%s 의 거절 %i %s 를 고정 문구로 알린다", async (action, status, code, meaning) => {
    if (action === "check") {
      await openPage();
      fake.check = rejected(status, code);
    } else {
      await openChecked();
      fake.link = rejected(status, code);
    }
    const before = shownTexts();
    await press(button(action === "check" ? "연결 확인" : "연결"));
    expect(newTexts(before)).toMatch(meaning);
    expect(contentText()).not.toContain(code);
    expect(hasButton("연결 끊기")).toBe(false);
  });

  it("GitHub 이나 backend 가 덧붙인 글은 그리지 않는다", async () => {
    fake.check = () => backendResponse(409, { success: false, error: { code: "strange_word", message: QUERY_MARK, detail: QUERY_MARK } });
    await openPage();
    const before = shownTexts();
    await press(button("연결 확인"));
    expect(newTexts(before)).not.toBe("");
    expect(contentText()).not.toMatch(new RegExp(`${QUERY_MARK}|strange_word`));
  });
});

describe("지금 저장과 연결 끊기", () => {
  beforeEach(() => { fake.record = record(LINK); });

  it.each<[number, string, RegExp]>([[429, "too_soon", /5분|잠시/], [503, "busy", /잠시|다시/]])(
    "저장의 거절 %i %s 를 알리고 연결된 화면을 지킨다", async (status, code, meaning) => {
      fake.save = rejected(status, code);
      await openPage();
      const before = shownTexts();
      await press(button("지금 저장"));
      expect(newTexts(before)).toMatch(meaning);
      expect(contentText()).not.toContain(code);
      expect(hasButton("연결 끊기")).toBe(true);
    });

  it("누르는 사이 로그아웃되었으면(401) 로그인하라고 알린다", async () => {
    await openPage();
    fake.save = rejected(401, "login_required");
    fake.record = rejected(401, "login_required");
    const before = shownTexts();
    await press(button("지금 저장"));
    expect(newTexts(before)).toMatch(/로그인/);
  });

  it("'연결 끊기'는 두 걸음이다 — 첫 누름은 보내지 않고, 둘째 누름이 확인 값을 보낸 뒤 연결 없음으로 돌아간다", async () => {
    await openPage();
    const first = button("연결 끊기");
    await press(first);
    expect(callsTo(fake, "unlink")).toEqual([]);
    fake.record = record(null);
    await press(unlinkConfirmation(first));
    expect(sentBodies("unlink")).toEqual([{ confirm: "unlink", link_id: LINK_ID }]);
    expect(callsTo(fake, "unlink")[0].headers.get("content-type")).toBe("application/json");
    expect(hasButton("연결 확인")).toBe(true);
    expect(hasButton("지금 저장")).toBe(false);
  });

  it("이미 끊겨 있었어도(unlinked 거짓) 연결 없음이다", async () => {
    fake.unlink = succeeded({ unlinked: false });
    await openPage();
    const first = button("연결 끊기");
    await press(first);
    fake.record = record(null);
    await press(unlinkConfirmation(first));
    expect(hasButton("연결 확인")).toBe(true);
  });
});

describe("두 번 눌러도 요청은 하나", () => {
  async function pressTwice(target: HTMLElement) {
    fireEvent.click(target);
    fireEvent.click(target);
    await settle();
  }

  it("연결 확인", async () => {
    fake.check = pending().reply;
    await openPage();
    await pressTwice(button("연결 확인"));
    expect(callsTo(fake, "check")).toHaveLength(1);
  });
  it("연결", async () => {
    fake.link = pending().reply;
    await openChecked();
    await pressTwice(button("연결"));
    expect(callsTo(fake, "link")).toHaveLength(1);
  });
  it("지금 저장", async () => {
    fake.record = record(LINK);
    fake.save = pending().reply;
    await openPage();
    await pressTwice(button("지금 저장"));
    expect(callsTo(fake, "save")).toHaveLength(1);
  });
  it("연결 끊기의 확인", async () => {
    fake.record = record(LINK);
    fake.unlink = pending().reply;
    await openPage();
    const first = button("연결 끊기");
    await press(first);
    await pressTwice(unlinkConfirmation(first));
    expect(callsTo(fake, "unlink")).toHaveLength(1);
  });
});

describe("답을 받지 못한 요청", () => {
  const CLAIMS = /(연결|저장|끊지|끊기)(하지| 하지)? 못했습니다|(연결|저장)(했|됐|되었)습니다|(끊었|끊겼|끊어졌)습니다/;
  const LOST: [string, Answer][] = [["닿지 못함", unreachable], ["중계의 기한 초과", rejected(503, "backend_unreachable")], ["엣지의 오류 화면", edgeError]];
  const ACTIONS = ["link", "save", "unlink"] as const;

  async function send(action: (typeof ACTIONS)[number], answer: Answer, nextRecord: Answer) {
    if (action === "link") {
      await openChecked();
    } else {
      fake.record = record(LINK);
      await openPage();
    }
    fake[action] = answer;
    if (action === "unlink") {
      const first = button("연결 끊기");
      await press(first);
      fake.record = nextRecord;
      const reads = statusReads(fake);
      await press(unlinkConfirmation(first));
      return reads;
    }
    fake.record = nextRecord;
    const reads = statusReads(fake);
    await press(button(action === "link" ? "연결" : "지금 저장"));
    return reads;
  }

  it.each(ACTIONS.flatMap((action) => LOST.map(([label, answer]) => [action, label, answer] as const)))(
    "%s · %s — 되풀이하지 않고 상태를 다시 읽는다", async (action, _label, answer) => {
      const reads = await send(action, answer, record(LINK));
      expect(callsTo(fake, action)).toHaveLength(1);
      expect(statusReads(fake)).toBeGreaterThan(reads);
    });

  it("다시 읽은 상태가 화면이 된다 — 답이 없던 연결이 실제로는 되었다", async () => {
    await send("link", unreachable, record({ ...LINK, saving: true }));
    expect(contentText()).toMatch(/저장(하는)? 중/);
    expect(hasButton("연결 끊기")).toBe(true);
  });

  it("다시 읽은 상태가 화면이 된다 — 답이 없던 끊기가 실제로는 되었다", async () => {
    await send("unlink", unreachable, record(null));
    expect(hasButton("연결 확인")).toBe(true);
    expect(hasButton("지금 저장")).toBe(false);
  });

  it.each(ACTIONS)("%s — 다시 읽는 동안에는 되었다고도 안 되었다고도 말하지 않는다", async (action) => {
    await send(action, unreachable, pending().reply);
    expect(contentText()).not.toMatch(CLAIMS);
  });

  it.each(ACTIONS)("%s — 다시 읽지도 못하면 확인하지 못했다고만 말한다", async (action) => {
    await send(action, unreachable, unreachable);
    expect(contentText()).toMatch(/확인하지 못|확인할 수 없|알 수 없|모릅니다/);
    expect(contentText()).not.toMatch(CLAIMS);
  });
});

describe("GitHub 의 주소", () => {
  const FOREIGN: [unknown][] = [
    ["https://github.com.evil.example/apps/x"], ["https://github.com@evil.example/"], ["https://evil.example/https://github.com/"],
    ["http://github.com/apps/x"], ["//github.com/apps/x"], ["javascript:alert('https://github.com/')"], ["https://github.com"], [null], [42],
  ];
  const addresses = () => [...content().querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));

  it.each(FOREIGN)("https://github.com/ 으로 시작하지 않는 install_url 은 링크로 그리지 않는다: %s", async (address) => {
    fake.record = record(null, { install_url: address });
    await openPage();
    expect(hasButton("연결 확인")).toBe(true);
    expect(addresses()).not.toContain(String(address));
  });

  it.each(FOREIGN)("https://github.com/ 으로 시작하지 않는 settings_url 은 링크로 그리지 않는다: %s", async (address) => {
    fake.record = record({ ...LINK, settings_url: address });
    await openPage();
    expect(contentText()).toContain("octocat/my-study");
    expect(addresses()).not.toContain(String(address));
  });

  it.each([["연결 없음", null, INSTALL_URL], ["연결됨", LINK, SETTINGS_URL]])("새 탭으로 여는 링크는 noopener noreferrer 다: %s", async (_label, link, address) => {
    fake.record = record(link);
    await openPage();
    expect(addresses()).toContain(address);
    for (const anchor of content().querySelectorAll('a[target="_blank"]')) {
      expect(anchor.getAttribute("rel")?.split(/\s+/)).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    }
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import LoginResultPage, { metadata } from "./page";

/* 로그인 결과 쪽 — 주소의 글자를 그리지 않고 낱말마다의 고정 문구만(설계 5.2 · 6절) */

afterEach(cleanup);

async function open(reason?: string | string[]) {
  return render(await LoginResultPage({ searchParams: Promise.resolve({ reason }) })).container;
}

const MISMATCH = "로그인 요청이 맞지 않습니다";
const EXPIRED = "시간이 지났습니다";
const GITHUB_UNAVAILABLE = "지금 GitHub 로그인을 쓸 수 없습니다";

describe("로그인 결과 쪽", () => {
  it.each([
    ["denied", "로그인을 취소했습니다"],
    ["state_mismatch", MISMATCH],
    ["state_reused", MISMATCH],
    ["state_expired", EXPIRED],
    ["code_rejected", EXPIRED],
    ["busy", "잠시 뒤 다시"],
    ["github_unavailable", GITHUB_UNAVAILABLE],
    ["login_unavailable", "로그인을 쓸 수 없습니다"],
    ["not_allowed", "이 GitHub 계정은 이 사이트에 로그인할 수 없습니다. 이 브라우저의 기록은 그대로입니다."],
    ["pending", "가입 신청을 받았습니다. 승인되면 다시 로그인해 주세요. 그때까지 이 브라우저의 기록은 그대로입니다."],
    ["closed", "지금은 가입 신청을 받지 않습니다. 이 브라우저의 기록은 그대로입니다."],
    // 아래 둘은 로그인하던 사람과 신청하던 사람이 함께 본다 — 어느 쪽이었는지, 승인되었는지를 단정하지 않는다
    ["storage_unavailable", "저장소에 문제가 있어 로그인이나 가입 신청을 마치지 못했습니다. 이 브라우저의 기록은 그대로입니다. 다시 시도해 주세요."],
    ["backend_unreachable", "로그인이나 가입 신청이 끝났는지 확인하지 못했습니다. 이 브라우저의 기록은 그대로이거나, 로그인이 끝났다면 계정에 합쳐졌습니다. 다시 로그인해 확인해 주세요."],
  ])("%s — %s", async (reason, text) => {
    expect(await open(reason)).toHaveTextContent(text);
  });

  it("state_reused 는 state_mismatch 와 글자까지 같다", async () => {
    const mismatch = (await open("state_mismatch")).innerHTML;
    cleanup();
    expect((await open("state_reused")).innerHTML).toBe(mismatch);
  });

  it.each([
    ["스크립트", "<script>alert(1)</script>"],
    ["요소", "<img src=x onerror=alert(1)>"],
    ["주소", "https://evil.example/login"],
    ["모르는 낱말", "secret-looking-value"],
    ["객체에 물려받은 이름", "constructor"],
    ["객체에 물려받은 이름 둘", "__proto__"],
    ["둘 이상", ["denied", "<script>alert(1)</script>"]],
    ["없음", undefined],
  ])("모르는 값은 unknown 과 같은 화면이고 주소의 글자를 그리지 않는다: %s", async (_label, reason) => {
    const unknown = (await open("unknown")).innerHTML;
    cleanup();
    expect((await open(reason)).innerHTML).toBe(unknown);
    expect(unknown).not.toBe("");
  });

  it.each([
    ["pending", ["돌아가기", "다시 로그인"]],
    ["closed", ["다시 로그인", "돌아가기"]],
    ["not_allowed", ["다시 로그인", "돌아가기"]],
  ])("신청을 받았을 때만 돌아가기가 앞에 있다: %s", async (reason, names) => {
    await open(reason);
    expect(screen.getAllByRole("link").map((link) => link.textContent).slice(0, 2)).toEqual(names);
  });

  it("나가는 길은 다시 로그인 · 첫 화면 · 저장하는 정보의 안내 셋뿐 — 바깥 자원이 없고 검색에 싣지 않는다", async () => {
    const container = await open("not_allowed");
    expect(screen.getByRole("link", { name: "다시 로그인" })).toHaveAttribute("href", "/api/account/login");
    expect(screen.getByRole("link", { name: "돌아가기" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "저장하는 정보와 지우는 법" })).toHaveAttribute("href", "/account/data-notice");
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(container.querySelector("img, script, iframe, link, style, [src]")).toBeNull();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { accountReply, backendRejection, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import DataNoticePage from "./page";

/* 저장하는 정보의 안내 — 깃 저장에 대해 글에 있어야 하는 사실들 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/data-notice",
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  fakeFrontRoutes((call) => call.url.pathname === "/api/account/me" ? accountReply() : backendRejection(404, "not_found"));
  render(<DataNoticePage />);
});
afterEach(() => { cleanup(); announceAccount(undefined); vi.unstubAllGlobals(); });

const noticeText = () => (screen.getByRole("main").textContent ?? "").replace(/\s+/g, " ");

describe("깃 저장의 안내", () => {
  it.each<[string, RegExp]>([
    ["연결한 저장소의 이름을 저장한다", /연결한[^.]{0,40}저장소[^.]{0,20}이름|저장소를 연결했을 때[^.]{0,20}저장소의 이름/],
    ["켜면 답이 내 저장소에 올라간다", /답[^.]{0,80}저장소[^.]{0,40}(올라|올립|올려)|저장소[^.]{0,60}답[^.]{0,40}(올라|올립|올려)/],
    ["공개 저장소면 누구나 읽는다", /(?<!비)공개[^.]{0,40}누구나/],
    ["비공개를 공개로 바꾸면 이미 올라간 답과 이력도 공개된다", /비공개[^.]{0,60}(?<!비)공개로[^.]{0,80}이력/],
    ["연결을 끊어도 올라간 파일은 남는다", /끊[^.]{0,80}남/],
    ["탈퇴해도 올라간 파일은 남는다", /탈퇴[^.]{0,60}파일[^.]{0,30}남/],
    ["App 이 갖는 권한", /App[^.]{0,80}권한|권한[^.]{0,80}App/],
  ])("%s", (_label, fact) => {
    expect(noticeText()).toMatch(fact);
  });

  it("App 설치는 GitHub 에서 지운다 — 한 항목이 설치 · GitHub 설정 · 지울 수 있음을 함께 말한다", () => {
    const items = screen.getAllByRole("listitem").map((item) => item.textContent ?? "");
    expect(items.filter((text) => ["설치", "GitHub 설정", "지울 수 있습니다"].every((fact) => text.includes(fact)))).toHaveLength(1);
  });
});

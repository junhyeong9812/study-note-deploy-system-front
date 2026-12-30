// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { accountReply, backendRejection, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import { announceAccount } from "@/shared/lib/account";
import DataNoticePage, { dynamic } from "./page";

/* 저장하는 정보의 안내 — 약속한 사실이 글에 있다 */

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

describe("저장하는 정보의 안내", () => {
  it.each([
    ["저장하는 것", ["GitHub 계정의 번호와 이름", "가입을 신청한 시각", "마지막으로 로그인한 시각(승인된 뒤 로그인했을 때)", "학습 기록"]],
    ["신청만 해도 남는 것", ["가입을 신청만 해도 GitHub 계정의 번호와 이름, 신청한 시각이 저장됩니다"]],
    ["답이 보내지는 곳", ["채점이나 의견을 청할 때 쓴 답을 Claude(Anthropic 의 모델) 또는 이 사이트의 로컬 모델에 보냅니다"]],
    ["하루 한 번의 자동 저장", ["연결해 두면 새로 쓴 답도 하루에 한 번 자동으로 올라갑니다. 연결을 끊으면 멈춥니다."]],
    ["Claude 로 가는 것은 로그인한 사람의 것", ["채점 제안: Claude. 로그인한 사람의 답만 보냅니다", "로드맵에게 묻는 질문: Claude. 로그인한 사람만 물을 수 있고"]],
    ["하루 한도", ["Claude 의 채점 제안을 하루 15번, 로드맵 질문을 하루 3번까지"]],
    ["저장 상한", ["쓴 글은 한 사람에 50MB까지 저장합니다"]],
    ["백업에 남는 동안", ["백업에는 보통 14일 남습니다", "실패하면 옛 백업을 지우지 않아 더 오래 남을 수 있습니다"]],
    ["지우는 법", ["내 기록 지우기", "탈퇴", "되돌릴 수 없습니다"]],
    ["로그인할 수 없는 사람", ["스스로 지울 수 없습니다", "이슈는 누구나 볼 수 있습니다"]],
  ])("%s", (_label, texts) => {
    for (const text of texts) expect(screen.getByRole("main")).toHaveTextContent(text);
  });

  it("지움을 청할 길은 저장소의 이슈다", () => {
    expect(screen.getByRole("link", { name: "GitHub 저장소의 이슈" })).toHaveAttribute("href", "https://github.com/junhyeong9812/study-note/issues");
  });

  it("빌드 때 그려 두지 않는다 — 푸터의 방문 기록 고지는 뜬 서버의 설정을 따른다", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("연결을 끊는 곳으로 이어진다", () => {
    expect(screen.getByRole("link", { name: "GitHub 저장소에 기록 저장" })).toHaveAttribute("href", "/account/git-record");
  });
});

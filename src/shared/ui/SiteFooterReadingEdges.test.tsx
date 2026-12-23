// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountReply, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import SiteFooter from "./SiteFooter";

/*
 * ⑩ S4 조각 2(T4) 리뷰의 반영 — 푸터의 읽음 기록.
 * - 지워질 수의 `reading_marks` 가 숫자가 아니면 지워질 것을 확인하지 못한 것이다.
 * - 일부만 지운 503 에서 퀴즈 기록이 남았으면 읽음 기록(있었다면)도 함께 남았다고 말한다(읽음 표시는 방문자 줄과 함께 지워진다).
 * - 저장의 고지에 읽음 표시와 그 보관(마지막 방문부터 1년).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const partlyDeleted = (quizRecords: string, chatHistory: string) => backendResponse(503, {
  success: false, error: { code: "not_fully_deleted" },
  data: { quiz_records: quizRecords, deleted_attempts: null, chat_history: chatHistory },
});

function routes(counts: Record<string, unknown>, deletion: Response = partlyDeleted("failed", "deleted")) {
  return fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/account/me") return accountReply();
    if (call.url.pathname !== "/api/quiz/my-records") return backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
    return call.method === "GET" ? backendResponse(200, { success: true, data: counts }) : deletion;
  });
}

async function pressDelete() {
  const user = userEvent.setup();
  render(<SiteFooter />);
  await user.click(within(screen.getByRole("contentinfo")).getByRole("button", { name: "내 기록 지우기" }));
  return user;
}

async function deleteAndReadAlert(): Promise<string> {
  const user = await pressDelete();
  const confirmation = await screen.findByRole("group", { name: "내 기록 지우기 확인" });
  await user.click(within(confirmation).getByRole("button", { name: "모두 지우기" }));
  const alert = await screen.findByRole("alert");
  return alert.textContent ?? "";
}

describe("내 기록 지우기 — 읽음 기록의 가장자리", () => {
  it.each([["글자", "2"], ["null", null]])("reading_marks 가 %s 이면 확인하지 못한 것 — 확인이 뜨지 않는다", async (_label, readingMarks) => {
    routes({ quiz_attempts: 3, chat_history: false, reading_marks: readingMarks });
    await pressDelete();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("지워질 기록을 확인하지 못했습니다.");
    expect(screen.queryByRole("group", { name: "내 기록 지우기 확인" })).toBeNull();
  });

  it("퀴즈 기록이 남은 503 이고 읽음 기록이 있었으면 '퀴즈 기록과 읽음 기록이 남아 있습니다'", async () => {
    routes({ quiz_attempts: 3, chat_history: true, reading_marks: 2 });
    expect(await deleteAndReadAlert()).toContain("퀴즈 기록과 읽음 기록이 남아 있습니다");
  });

  it("셋 모두 남았으면 '퀴즈 기록, 읽음 기록과 대화 이력이 남아 있습니다'", async () => {
    routes({ quiz_attempts: 3, chat_history: true, reading_marks: 2 }, partlyDeleted("failed", "failed"));
    expect(await deleteAndReadAlert()).toContain("퀴즈 기록, 읽음 기록과 대화 이력이 남아 있습니다");
  });

  it("읽음 기록이 없었으면 남은 쪽에 읽음을 말하지 않는다", async () => {
    routes({ quiz_attempts: 3, chat_history: true, reading_marks: 0 });
    const text = await deleteAndReadAlert();
    expect(text).toContain("퀴즈 기록이 남아 있습니다");
    expect(text).not.toContain("읽음");
  });

  it("대화 이력만 남았으면 읽음 기록이 있었어도 읽음을 말하지 않는다(퀴즈 기록과 함께 지워졌다)", async () => {
    routes({ quiz_attempts: 3, chat_history: true, reading_marks: 2 }, partlyDeleted("deleted", "failed"));
    const text = await deleteAndReadAlert();
    expect(text).toContain("대화 이력이 남아 있습니다");
    expect(text).not.toContain("읽음");
  });
});

describe("푸터 — 저장의 고지", () => {
  it("읽음 표시를 저장하고 퀴즈 기록과 함께 마지막 방문부터 1년 뒤에 지운다고 적는다", () => {
    routes({});
    render(<SiteFooter />);
    const text = screen.getByRole("contentinfo").textContent ?? "";
    expect(text).toContain("퀴즈 기록(쓴 답 · 채점 · 모델의 의견), 읽음 표시와 문서 질문 대화를 서버에 저장합니다.");
    expect(text).toContain("퀴즈 기록과 읽음 표시는 마지막 방문부터 1년");
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountReply, backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import SiteFooter from "./SiteFooter";

/*
 * ⑩ S4 조각 2(T4) — 푸터의 "내 기록 지우기" 확인 문구에 읽음 기록의 수.
 * backend(T3 7항 · 설계 선검증 8항)의 `GET /api/quiz/my-records` 답에 `reading_marks`(지금 "읽음"인 서로 다른 글의 수)가 더해진다.
 * - 확인 문구: "퀴즈 기록 3개와 읽음 기록 2개를 지웁니다." — 한쪽이 0 이면 그쪽은 뺀다(지금의 문구 꼴 그대로).
 * - 시도는 0 이고 읽음만 있어도 확인(지우기)으로 간다 — "지울 기록이 없습니다."가 아니다.
 * - reading_marks 칸이 없는 답(옛 backend)은 지금과 같다.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** 가짜 front 경로 — 지워질 수(GET /api/quiz/my-records)만 답한다 */
function countsRoute(data: Record<string, unknown>) {
  return fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/account/me") return accountReply();
    return call.method === "GET" && call.url.pathname === "/api/quiz/my-records"
      ? backendResponse(200, { success: true, data })
      : backendResponse(500, { success: false, error: { code: "unexpected_call_in_test" } });
  });
}

async function openConfirmation(data: Record<string, unknown>): Promise<HTMLElement | null> {
  countsRoute(data);
  const user = userEvent.setup();
  render(<SiteFooter />);
  await user.click(within(screen.getByRole("contentinfo")).getByRole("button", { name: "내 기록 지우기" }));
  // 확인이 뜨거나 안내가 나올 때까지
  await vi.waitFor(() => {
    const confirmation = screen.queryByRole("group", { name: "내 기록 지우기 확인" });
    const notice = screen.queryAllByRole("status").some((status) => (status.textContent ?? "").length > 0);
    const alert = screen.queryAllByRole("alert").length > 0;
    expect(confirmation !== null || notice || alert).toBe(true);
  });
  return screen.queryByRole("group", { name: "내 기록 지우기 확인" });
}

describe("내 기록 지우기 — 확인 문구의 읽음 기록", () => {
  it("배포의 차례(잠금): reading_marks 가 더해진 답에도 확인이 뜬다", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 3, chat_history: false, reading_marks: 2 });
    expect(confirmation).not.toBeNull();
  });

  it("퀴즈 기록과 읽음 기록이 함께 있으면 '퀴즈 기록 3개와 읽음 기록 2개를 지웁니다.'", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 3, chat_history: false, reading_marks: 2 });
    expect(confirmation).toHaveTextContent("퀴즈 기록 3개와 읽음 기록 2개를 지웁니다.");
  });

  it("시도는 0 이고 읽음만 있어도 확인이 뜬다 — '읽음 기록 2개를 지웁니다.' · '모두 지우기' 단추", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 0, chat_history: false, reading_marks: 2 });
    expect(confirmation, "읽음만 있는데 확인이 뜨지 않았다").not.toBeNull();
    expect(confirmation).toHaveTextContent("읽음 기록 2개를 지웁니다.");
    expect(confirmation).not.toHaveTextContent("퀴즈 기록");
    expect(within(confirmation!).getByRole("button", { name: "모두 지우기" })).toBeEnabled();
    expect(document.body).not.toHaveTextContent("지울 기록이 없습니다.");
  });

  it("읽음 기록 · 대화 이력 · 퀴즈 기록이 모두 있으면 세 가지를 모두 말한다", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 3, chat_history: true, reading_marks: 2 });
    expect(confirmation).toHaveTextContent("퀴즈 기록 3개");
    expect(confirmation).toHaveTextContent("읽음 기록 2개");
    expect(confirmation).toHaveTextContent("문서 질문 대화 이력");
  });

  it("읽음 기록이 0 이면 읽음을 말하지 않는다 — '퀴즈 기록 3개를 지웁니다.'", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 3, chat_history: false, reading_marks: 0 });
    expect(confirmation).toHaveTextContent("퀴즈 기록 3개를 지웁니다.");
    expect(confirmation).not.toHaveTextContent("읽음");
  });

  it("reading_marks 칸이 없는 답(옛 backend)은 지금과 같다 — '퀴즈 기록 3개를 지웁니다.'", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 3, chat_history: false });
    expect(confirmation).toHaveTextContent("퀴즈 기록 3개를 지웁니다.");
    expect(confirmation).not.toHaveTextContent("읽음");
  });

  it("셋 모두 0 이면 지금처럼 '지울 기록이 없습니다.'", async () => {
    const confirmation = await openConfirmation({ quiz_attempts: 0, chat_history: false, reading_marks: 0 });
    expect(confirmation).toBeNull();
    expect(document.body).toHaveTextContent("지울 기록이 없습니다.");
  });
});

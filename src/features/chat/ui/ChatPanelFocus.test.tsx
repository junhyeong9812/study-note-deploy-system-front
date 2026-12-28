// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes } from "@/shared/api/fakeBackend.testing";
import ChatPanel from "./ChatPanel";

/* 답을 받는 중에 "이 절에 질문"으로 미뤄 둔 초점 — 답이 끝날 때, 그 사이 다른 곳으로 갔으면 빼앗지 않는다 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DOC = "cs/os/2-summary.md";
type Place = "그대로" | "다른 시트" | "자기 시트" | "다른 입력 칸";
function Screen({ focusRequest, place }: { focusRequest: number; place: Place }) {
  return (
    <>
      {place === "다른 시트" && <div role="dialog" aria-modal="true"><button type="button">목차 닫기</button></div>}
      <input aria-label="내 답" />
      <section role={place === "자기 시트" ? "dialog" : undefined} aria-modal={place === "자기 시트" ? true : undefined}>
        <ChatPanel docPath={DOC} focusRequest={focusRequest} />
      </section>
    </>
  );
}

it.each<[Place, boolean]>([["그대로", true], ["자기 시트", true], ["다른 시트", false], ["다른 입력 칸", false]])("%s — 질문 칸으로 옮긴다: %s", async (place, moves) => {
  Element.prototype.scrollTo ??= () => {};
  let finish = () => {};
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  fakeFrontRoutes(async (call) => {
    if (call.url.pathname !== "/api/chat") return backendResponse(200, { success: true, data: { messages: [], owner: false } });
    await finished;
    return new Response('event:token\ndata:{"text":"답"}\n\nevent:done\ndata:{}\n\n', { headers: { "content-type": "text/event-stream" } });
  });
  const { rerender } = render(<Screen focusRequest={0} place="그대로" />);
  const question = screen.getByPlaceholderText("질문 입력");
  await userEvent.type(question, "왜?{Enter}");
  expect(question).toBeDisabled();
  rerender(<Screen focusRequest={1} place="그대로" />);
  rerender(<Screen focusRequest={1} place={place} />);
  const elsewhere = place === "다른 시트" ? screen.getByRole("button", { name: "목차 닫기" }) : place === "다른 입력 칸" ? screen.getByLabelText("내 답") : null;
  act(() => elsewhere?.focus());
  await act(async () => { finish(); });
  await waitFor(() => expect(question).toBeEnabled());
  expect(moves ? question : elsewhere).toHaveFocus();
});

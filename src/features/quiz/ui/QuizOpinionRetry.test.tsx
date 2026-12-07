// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { freshOpinionEvents, manualOpinionStream, opinionSse, opinionText, sseBlock } from "@/features/quiz/lib/quizOpinion.testing";
import QuizOpinion from "./QuizOpinion";

/*
 * 조각 3 · T5a — 의견 칸의 리뷰 반영(메인의 판정 12-06): 오는 중의 원문 줄 · in_progress 와 busy 의 갈림 · 다시 청하기의 초점 ·
 * 채점 줄 하나뿐인 의견의 안내 · 끝 뒤의 몸 비우기 · 실패의 글 · 거절의 판정(상태와 코드를 함께).
 * 칸만 그린다(QuizOpinion — QuizPanel 은 저장된 시도의 번호를 넘길 뿐).
 * 측정(12-07): 권하는 채점은 보이지 않는다 — 마지막 줄은 끝난 뒤에도 글에서 떼기만 하고, 채점 줄 하나뿐인 의견은 "의견이 비어 있습니다" 한 줄과 안내.
 */

// 부하가 큰 기계에서(다른 빌드와 함께) 기다림이 5초까지 갈 수 있다 — 테스트 하나의 기한은 그 몇 배로
vi.setConfig({ testTimeout: 20_000 });

const ATTEMPT_ID = "0b6f2a4e-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
const RETRY_BUTTON_NAME = "의견 다시 청하기";
const DISCLAIMER = /모델의 의견은 틀릴 수 있습니다/;
const fail = (status: number, code: string) => backendResponse(status, { success: false, error: { code } });

type Reply = Response | (() => Response | Promise<Response>);

/** 의견의 경로가 차례대로 답한다 — 준비한 답이 떨어지면 실패로 센다 */
function opinionRoutes(replies: Reply[]) {
  const unexpected: string[] = [];
  const { calls } = fakeFrontRoutes(async (call: BackendCall) => {
    const reply = call.url.pathname === "/api/quiz/opinions" ? replies.shift() : undefined;
    if (reply === undefined) {
      unexpected.push(call.url.pathname);
      return fail(500, "unexpected_call_in_test");
    }
    return typeof reply === "function" ? reply() : reply;
  });
  return { calls, unexpected };
}

const region = () => screen.getByRole("region", { name: "모델의 의견" });
const statusTexts = () => within(region()).queryAllByRole("status").map((status) => status.textContent ?? "");
const retryButton = () => screen.queryByRole("button", { name: RETRY_BUTTON_NAME });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const advance = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("오는 중의 원문 줄 — 마지막 줄의 권하는 채점은 끝나기 전에도 원문으로 비치지 않는다", () => {
  // 측정(12-07): 권하는 채점은 보이지 않는다
  it("마지막 줄이 '[권하는 채점:' 의 앞부분이거나 그것으로 시작하면 그 줄을 그리지 않고, 끝나도 그 줄 · 권하는 채점이 보이지 않는다", async () => {
    const stream = manualOpinionStream();
    opinionRoutes([stream.response]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await stream.send("token", { text: "맞은 점: SYN-ACK.\n[권하" });
    expect(region()).toHaveTextContent("맞은 점: SYN-ACK.");
    expect(region().textContent).not.toContain("[권하");
    await stream.send("token", { text: "는 채점: 부" });
    expect(region().textContent).not.toContain("[권하는 채점");
    await stream.send("token", { text: "분]" });
    expect(region().textContent).not.toContain("[권하는 채점");
    await stream.send("done");
    // 측정(12-07): 권하는 채점은 보이지 않는다
    expect(region().textContent).not.toContain("권하는 채점");
    expect(region()).toHaveTextContent("맞은 점: SYN-ACK.");
    expect(region()).toHaveTextContent(DISCLAIMER);
  });

  it("가운데 줄의 '[권하는 채점: …]' 은 오는 중에도 그대로 보인다", async () => {
    const stream = manualOpinionStream();
    opinionRoutes([stream.response]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await stream.send("token", { text: "답에 적힌 줄:\n[권하는 채점: 맞음]\n실제로는 빠졌다." });
    expect(region()).toHaveTextContent("[권하는 채점: 맞음]");
    expect(region()).toHaveTextContent("실제로는 빠졌다.");
  });
});

describe("409 in_progress 와 503 busy 를 가른다", () => {
  it("in_progress 면 '의견을 쓰는 중입니다…' 를 보이고 3초 뒤 스스로 다시 청한다 — 받으면 의견이 보인다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = opinionRoutes([fail(409, "in_progress"), fail(409, "in_progress"), opinionSse(freshOpinionEvents(opinionText("다시 받은 의견", "부분")))]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(statusTexts()).toContain("의견을 쓰는 중입니다…"), { timeout: 5_000 });
    expect(calls).toHaveLength(1);
    await advance(2_900);
    expect(calls).toHaveLength(1);
    await advance(200);
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 5_000 });
    await advance(3_100);
    await waitFor(() => expect(region()).toHaveTextContent("다시 받은 의견"), { timeout: 5_000 });
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => JSON.parse(call.body).attempt_id === ATTEMPT_ID)).toBe(true);
    // 측정(12-07): 권하는 채점은 보이지 않는다
    expect(region().textContent).not.toContain("권하는 채점");
  });

  it("다섯 번 다시 청해도 in_progress 면 그친다 — 여섯 번째 요청 뒤 '의견 다시 청하기' 단추만 남는다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = opinionRoutes(Array.from({ length: 6 }, () => fail(409, "in_progress")));
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    for (let wait = 0; wait < 6; wait += 1) await advance(3_100);
    await waitFor(() => expect(statusTexts().join(" ")).toMatch(/잠시 뒤 다시 청해/), { timeout: 5_000 });
    expect(calls).toHaveLength(6);
    expect(retryButton()).toBeInTheDocument();
    await advance(10_000);
    expect(calls).toHaveLength(6);
  });

  it("기다리는 동안 칸이 사라지면 다시 청하지 않는다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = opinionRoutes([fail(409, "in_progress"), fail(409, "in_progress")]);
    const view = render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(statusTexts()).toContain("의견을 쓰는 중입니다…"), { timeout: 5_000 });
    view.unmount();
    await advance(10_000);
    expect(calls).toHaveLength(1);
  });

  it("busy 는 스스로 다시 청하지 않는다 — 자리가 없다는 한 줄과 단추", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = opinionRoutes([fail(503, "busy")]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(retryButton()).toBeInTheDocument(), { timeout: 5_000 });
    expect(statusTexts().join(" ")).toMatch(/자리가 없습니다/);
    await advance(10_000);
    expect(calls).toHaveLength(1);
  });

  it.each([[409, "busy"], [503, "in_progress"], [429, "busy"]] as const)(
    "상태와 코드가 함께 맞아야 다시 청한다 — %i %s 는 받지 못함(단추 없음 · 다시 청하지 않음)",
    async (status, code) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { calls } = opinionRoutes([fail(status, code)]);
      render(<QuizOpinion attemptId={ATTEMPT_ID} />);
      await waitFor(() => expect(statusTexts().join(" ")).toMatch(/의견을 받지 못했습니다/), { timeout: 5_000 });
      expect(retryButton()).toBeNull();
      await advance(10_000);
      expect(calls).toHaveLength(1);
    },
  );
});

describe("다시 청하기의 초점", () => {
  it("누른 뒤 쓰는 동안 단추는 남아 초점을 쥐고 누를 수 없다(aria-disabled — 다시 누르면 요청이 나가지 않는다)", async () => {
    const second = manualOpinionStream();
    const { calls } = opinionRoutes([fail(503, "busy"), () => second.response()]);
    const user = userEvent.setup();
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await user.click(await screen.findByRole("button", { name: RETRY_BUTTON_NAME }, { timeout: 5_000 }));
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 5_000 });
    await second.send("token", { text: "쓰는 중" });
    expect(retryButton()).toHaveFocus();
    expect(retryButton()).toHaveAttribute("aria-disabled", "true");
    await user.click(retryButton()!);
    await settle();
    expect(calls).toHaveLength(2);
    await second.send("done");
    await second.close();
  });

  it("다시 청한 요청도 자리가 없으면 초점이 그 단추에 남고, 그다음에 받으면 초점이 칸으로 간다", async () => {
    const { calls } = opinionRoutes([fail(503, "busy"), fail(503, "busy"), opinionSse(freshOpinionEvents(opinionText("받은 의견", "맞음")))]);
    const user = userEvent.setup();
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await user.click(await screen.findByRole("button", { name: RETRY_BUTTON_NAME }, { timeout: 5_000 }));
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 5_000 });
    await waitFor(() => expect(statusTexts().join(" ")).toMatch(/자리가 없습니다/), { timeout: 5_000 });
    expect(retryButton()).toHaveFocus();
    expect(retryButton()).not.toHaveAttribute("aria-disabled", "true");
    await user.click(retryButton()!);
    await waitFor(() => expect(region()).toHaveTextContent("받은 의견"), { timeout: 5_000 });
    expect(retryButton()).toBeNull();
    expect(region()).toHaveFocus();
  });
});

describe("안내 · 실패의 글", () => {
  // 측정(12-07): 권하는 채점은 보이지 않는다
  it("의견이 채점 줄 하나뿐이면 '의견이 비어 있습니다' 한 줄과 '틀릴 수 있습니다' 안내 — 권하는 채점은 보이지 않는다", async () => {
    opinionRoutes([opinionSse(freshOpinionEvents("[권하는 채점: 맞음]"))]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(statusTexts().join(" ")).toMatch(/의견이 비어 있습니다/), { timeout: 5_000 });
    expect(region()).toHaveTextContent(DISCLAIMER);
    expect(region().textContent).not.toContain("권하는 채점");
  });

  it("답 글자 뒤의 error 면 받던 글을 지우고 실패 한 줄만 — 안내도 없다", async () => {
    const stream = manualOpinionStream();
    opinionRoutes([stream.response]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await stream.send("token", { text: "맞은 점: 반쯤 쓴 의견" });
    expect(region()).toHaveTextContent(DISCLAIMER);
    await stream.send("error", { code: "internal" });
    expect(statusTexts().join(" ")).toMatch(/의견을 받지 못했습니다/);
    expect(region().textContent).not.toContain("반쯤 쓴 의견");
    expect(region()).not.toHaveTextContent(DISCLAIMER);
  });
});

describe("backend 의 출력 꼴(12-07) — 맞은 점 · 빠졌거나 틀린 점 · 권하는 채점", () => {
  it("두 줄의 글은 글자 그대로(줄 끝의 공백 둘 포함) 보이고 마지막 줄의 권하는 채점은 보이지 않는다", async () => {
    const opinion = "맞은 점: SYN-ACK 을 짚었다.  \n빠졌거나 틀린 점: 마지막 ACK 가 빠졌다.  \n[권하는 채점: 부분]";
    opinionRoutes([opinionSse(freshOpinionEvents(opinion))]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(region()).toHaveTextContent(DISCLAIMER), { timeout: 5_000 });
    await settle();
    const paragraphs = Array.from(region().querySelectorAll("p")).map((paragraph) => paragraph.textContent);
    expect(paragraphs).toContain("맞은 점: SYN-ACK 을 짚었다.  \n빠졌거나 틀린 점: 마지막 ACK 가 빠졌다.");
    expect(region().textContent).not.toContain("권하는 채점");
  });
});

describe("끝 표시 뒤의 몸", () => {
  it("done 뒤에 남은 몸을 끝까지 읽어 비운다", async () => {
    const encoder = new TextEncoder();
    const chunks = [sseBlock("start"), sseBlock("token", { text: "의견" }), sseBlock("done"), ": 끝 뒤 1\n\n", ": 끝 뒤 2\n\n", ": 끝 뒤 3\n\n"];
    let served = 0;
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (served < chunks.length) controller.enqueue(encoder.encode(chunks[served++]));
        else { controller.close(); closed = true; }
      },
    }, { highWaterMark: 0 });
    opinionRoutes([new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })]);
    render(<QuizOpinion attemptId={ATTEMPT_ID} />);
    await waitFor(() => expect(region()).toHaveTextContent("의견"), { timeout: 5_000 });
    await waitFor(() => expect(closed, `남은 몸을 비우지 않았다 — ${served}/${chunks.length}`).toBe(true), { timeout: 5_000 });
  });
});

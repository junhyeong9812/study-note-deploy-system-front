import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * 조각 3 · T5a — 의견 중계와 브라우저의 끊음(리뷰 반영 12-06):
 * - 브라우저가 끊으면 중계가 backend 로의 요청도 끊는다(그 요청의 signal).
 * - 브라우저가 먼저 끊어 생긴 거절은 "backend unreachable" error 로그로 남기지 않는다. 정말 닿지 못한 것은 남긴다.
 */

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/shared/lib/logger", () => ({
  log: (...args: unknown[]) => { logCalls.push(args); return Promise.resolve(); },
  formatLine: (requestId: string, message: string) => `${requestId}:front:${message}`,
}));

async function loadPost() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return (await import("./route")).POST;
}

function opinionRequest(signal?: AbortSignal) {
  return new NextRequest("http://front.test/api/quiz/opinions", {
    method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ attempt_id: "0b6f2a4e-1c3d-4e5f-8a9b-0c1d2e3f4a5b" }), signal,
  });
}

afterEach(() => { logCalls.length = 0; vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("의견의 중계 — 브라우저가 끊으면", () => {
  it("스트림 중에 브라우저가 끊으면 backend 로의 요청도 끊긴다", async () => {
    const POST = await loadPost();
    const { calls } = fakeBackend(() => new Response(new ReadableStream<Uint8Array>(), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const browser = new AbortController();
    await POST(opinionRequest(browser.signal));
    expect(calls).toHaveLength(1);
    expect(calls[0].signal.aborted).toBe(false);
    browser.abort();
    await waitForAbort(calls[0].signal);
    expect(calls[0].signal.aborted).toBe(true);
  });

  it("브라우저가 먼저 끊어 생긴 거절은 error 로그로 남기지 않는다", async () => {
    const POST = await loadPost();
    const browser = new AbortController();
    vi.stubGlobal("fetch", vi.fn(async () => {
      browser.abort();
      throw new DOMException("This operation was aborted", "AbortError");
    }));
    await POST(opinionRequest(browser.signal));
    expect(logCalls).toEqual([]);
  });

  it("정말 닿지 못한 것(브라우저는 그대로)은 error 로그로 남긴다", async () => {
    const POST = await loadPost();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed: connect ECONNREFUSED")));
    const response = await POST(opinionRequest());
    expect(response.status).toBe(503);
    expect(logCalls).toHaveLength(1);
    expect(String(logCalls[0][1])).toContain("backend unreachable /api/quiz/opinions");
  });
});

function waitForAbort(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
    setTimeout(resolve, 500);
  });
}

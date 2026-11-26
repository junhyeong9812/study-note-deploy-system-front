import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CHAT_COOKIE_ISSUED, TEST_BACKEND_URL, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * ⑪ 2c — Claude 로 묻는 중계 `POST /api/chat/escalate`. backend 가 주인을 쿠키(`study_owner`)로 판정하므로
 * front 는 브라우저의 Cookie 를 글자 그대로 옮겨야 한다(옮기지 않으면 주인도 403). 주인이 아니면 backend 의 403 `owner_only` 를 그대로 돌려준다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

const OWNER_COOKIE = "study_owner=ow1.1764300000000.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ; chat_session=123e4567-e89b-12d3-a456-426614174000";

async function postEscalate(cookie: string | null) {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  const { POST } = await import("./route");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  return POST(new NextRequest("http://front.test/api/chat/escalate", {
    method: "POST", headers, body: JSON.stringify({ doc_path: "cs/os/process/2-summary.md", question: "문맥 교환은?" }),
  }));
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Claude 중계 — 주인의 쿠키", () => {
  it("브라우저가 보낸 Cookie(study_owner 포함)를 글자 그대로 backend 로 옮긴다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { answer: "답" } }));
    await postEscalate(OWNER_COOKIE);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/chat/escalate`);
    expect(calls[0].headers.get("cookie")).toBe(OWNER_COOKIE);
    expect(JSON.parse(calls[0].body)).toEqual({ doc_path: "cs/os/process/2-summary.md", question: "문맥 교환은?" });
  });

  it("주인이 아니면 backend 의 403 owner_only 를 상태 · 봉투 그대로 돌려준다", async () => {
    fakeBackend(() => backendResponse(403, { success: false, error: { code: "owner_only" } }));
    const response = await postEscalate(null);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: { code: "owner_only" } });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("backend 의 Set-Cookie(채팅 세션)는 지금처럼 하나씩 옮긴다", async () => {
    fakeBackend(() => backendResponse(200, { success: true, data: { answer: "답" } }, [CHAT_COOKIE_ISSUED]));
    const response = await postEscalate(OWNER_COOKIE);
    expect(response.headers.getSetCookie()).toEqual([CHAT_COOKIE_ISSUED]);
  });
});

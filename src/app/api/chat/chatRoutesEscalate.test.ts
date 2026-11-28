import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * ⑪ 5b — front 의 중계는 자동 넘김의 새 것을 바꾸지 않고 옮긴다:
 * - `POST /api/chat` 은 backend 의 SSE 를 바이트 그대로 흘린다(`escalated` · `truncated` · 새 오류 코드도 — 변환 · 거르기 없음).
 * - `GET /api/chat/history` 는 항목의 `source` 를 그대로 옮긴다.
 * - `POST /api/chat/escalate` 는 200 의 `truncated` 와 429 · 504 · 503 의 상태 · 코드를 그대로 옮긴다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

async function loadRoute<T>(path: "./route" | "./history/route" | "./escalate/route"): Promise<T> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import(path) as Promise<T>;
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const ESCALATED_STREAM =
  "event:escalated\ndata:{}\n\nevent:token\ndata:{\"text\":\"Claude 의 답\"}\n\nevent:truncated\ndata:{}\n\nevent:done\ndata:{}\n\n" +
  ": keep-alive\n\nevent:error\ndata:{\"code\":\"claude_limit\"}\n\n";

describe("채팅 중계 — 자동 넘김의 이벤트를 그대로", () => {
  it("SSE 의 escalated · truncated · claude_* 를 바이트 그대로 흘린다", async () => {
    fakeBackend(() => new Response(ESCALATED_STREAM, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const { POST } = await loadRoute<{ POST: (request: NextRequest) => Promise<Response> }>("./route");
    const response = await POST(new NextRequest("http://front.test/api/chat", {
      method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream", cookie: "study_owner=x" },
      body: JSON.stringify({ doc_path: "a.md", question: "q" }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(await response.text()).toBe(ESCALATED_STREAM);
  });
});

describe("이력 중계 — source 를 그대로", () => {
  it("항목의 source 칸(있을 때만)을 그대로 옮긴다", async () => {
    const messages = [
      { role: "user", content: "물음" }, { role: "assistant", content: "Claude 의 답", source: "claude" },
      { role: "user", content: "물음 2" }, { role: "assistant", content: "로컬의 답" },
    ];
    fakeBackend(() => backendResponse(200, { success: true, data: { messages } }));
    const { GET } = await loadRoute<{ GET: (request: NextRequest) => Promise<Response> }>("./history/route");
    const response = await GET(new NextRequest("http://front.test/api/chat/history?doc_path=a.md"));
    expect(await response.json()).toEqual({ success: true, data: { messages } });
  });
});

describe("단추 중계 — 답의 truncated 와 거절의 상태 · 코드를 그대로", () => {
  it.each([
    [200, { success: true, data: { answer: "답", truncated: true } }],
    [429, { success: false, error: { code: "claude_limit" } }],
    [429, { success: false, error: { code: "claude_busy" } }],
    [504, { success: false, error: { code: "claude_timeout" } }],
    [503, { success: false, error: { code: "escalate_failed" } }],
  ])("%i %j", async (status, body) => {
    fakeBackend(() => backendResponse(status, body));
    const { POST } = await loadRoute<{ POST: (request: NextRequest) => Promise<Response> }>("./escalate/route");
    const response = await POST(new NextRequest("http://front.test/api/chat/escalate", {
      method: "POST", headers: { "content-type": "application/json", cookie: "study_owner=x" }, body: JSON.stringify({ doc_path: "a.md", question: "q" }),
    }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
  });
});

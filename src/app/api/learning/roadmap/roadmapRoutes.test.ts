import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./messages/route";
import { POST } from "./questions/route";

/* 로드맵에게 묻기의 중계 둘 — 공통 중계(`backendRelay.test.ts`)와 다른 것만: 기한이 backend 의 55초보다 길다 · 다른 사이트의 화면은 막는다 */
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function stubBackend() {
  const backendFetch = vi.fn(async (..._received: [string, RequestInit]) => Response.json({ success: true, data: {} }));
  vi.stubGlobal("fetch", backendFetch);
  return backendFetch;
}
const question = (headers: Record<string, string> = {}) => new NextRequest("http://front.test/api/learning/roadmap/questions", {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ question: "다음은?" }),
});

describe("로드맵의 중계", () => {
  it("질문은 backend 의 같은 경로로 가고 기한이 backend 의 55초보다 길다", async () => {
    const backendFetch = stubBackend();
    const deadline = vi.spyOn(AbortSignal, "timeout");
    expect((await POST(question({ "sec-fetch-site": "same-origin" }))).status).toBe(200);
    expect(new URL(backendFetch.mock.calls[0][0]).pathname).toBe("/api/learning/roadmap/questions");
    expect(deadline.mock.calls[0][0]).toBeGreaterThan(55_000);
  });

  it.each(["cross-site", "same-site"])("%s 화면이 보낸 질문은 옮기지 않고 403", async (site) => {
    const backendFetch = stubBackend();
    expect((await POST(question({ "sec-fetch-site": site }))).status).toBe(403);
    expect(backendFetch).not.toHaveBeenCalled();
  });

  it("대화 조회는 backend 의 같은 경로로 간다", async () => {
    const backendFetch = stubBackend();
    const response = await GET(new NextRequest("http://front.test/api/learning/roadmap/messages"));
    expect(new URL(backendFetch.mock.calls[0][0]).pathname).toBe("/api/learning/roadmap/messages");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

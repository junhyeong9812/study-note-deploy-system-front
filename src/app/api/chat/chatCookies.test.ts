import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  CHAT_COOKIE_ISSUED, TEST_BACKEND_URL, VISITOR_COOKIE_ISSUED, backendResponse, fakeBackend,
} from "@/shared/api/fakeBackend.testing";

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

type RouteHandler = (request: NextRequest) => Promise<Response>;

interface ChatRoute { name: string; load: () => Promise<RouteHandler>; request: () => NextRequest; backendPath: string }

async function withBackend<T>(load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return load();
}

const CHAT_ROUTES: ChatRoute[] = [
  {
    name: "POST /api/chat",
    load: () => withBackend(async () => (await import("./route")).POST),
    request: () => new NextRequest("http://front.test/api/chat", {
      method: "POST", headers: { accept: "text/event-stream", cookie: "chat_session=abc" },
      body: JSON.stringify({ question: "TCP 는?", doc_path: "cs/network/tcp-handshake/2-summary.md" }),
    }),
    backendPath: "/api/chat",
  },
  {
    name: "GET /api/chat/history",
    load: () => withBackend(async () => (await import("./history/route")).GET),
    request: () => new NextRequest("http://front.test/api/chat/history?doc_path=cs/network/tcp-handshake/2-summary.md", {
      headers: { cookie: "chat_session=abc" },
    }),
    backendPath: "/api/chat/history",
  },
  {
    name: "POST /api/chat/escalate",
    load: () => withBackend(async () => (await import("./escalate/route")).POST),
    request: () => new NextRequest("http://front.test/api/chat/escalate", {
      method: "POST", headers: { cookie: "chat_session=abc" }, body: JSON.stringify({ question: "TCP 는?" }),
    }),
    backendPath: "/api/chat/escalate",
  },
];

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("채팅 경로 셋 — Set-Cookie 를 개수 그대로 옮긴다", () => {
  it.each(CHAT_ROUTES.map((route) => [route.name, route] as const))(
    "%s: backend 의 Set-Cookie 가 둘이면 응답에도 둘이 하나씩 있다(Expires 의 쉼표에서 깨지지 않음)",
    async (_name, route) => {
      const handler = await route.load();
      fakeBackend(() => backendResponse(200, { success: true, data: {} }, [CHAT_COOKIE_ISSUED, VISITOR_COOKIE_ISSUED]));
      const response = await handler(route.request());
      expect(response.headers.getSetCookie()).toEqual([CHAT_COOKIE_ISSUED, VISITOR_COOKIE_ISSUED]);
    },
  );

  it.each(CHAT_ROUTES.map((route) => [route.name, route] as const))(
    "%s: backend 의 Set-Cookie 가 하나면 하나, 없으면 없다",
    async (_name, route) => {
      const handler = await route.load();
      fakeBackend(() => backendResponse(200, { success: true, data: {} }, [CHAT_COOKIE_ISSUED]));
      expect((await handler(route.request())).headers.getSetCookie()).toEqual([CHAT_COOKIE_ISSUED]);
      fakeBackend(() => backendResponse(200, { success: true, data: {} }));
      expect((await handler(route.request())).headers.getSetCookie()).toEqual([]);
    },
  );
});

describe("채팅 경로 셋 — 쿠키 밖의 동작은 그대로(지금 동작의 고정)", () => {
  it.each(CHAT_ROUTES.map((route) => [route.name, route] as const))(
    "%s: 요청의 cookie 를 넘기고 backend 의 상태 코드와 본문을 돌려준다",
    async (_name, route) => {
      const handler = await route.load();
      const envelope = { success: false, error: { code: "rate_limited" } };
      const { calls } = fakeBackend(() => backendResponse(429, envelope));
      const response = await handler(route.request());
      expect(calls[0].url.pathname).toBe(route.backendPath);
      expect(calls[0].url.origin).toBe(TEST_BACKEND_URL);
      expect(calls[0].headers.get("cookie")).toBe("chat_session=abc");
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual(envelope);
    },
  );

  it("POST /api/chat: 스트림 본문을 그대로 흘리고 버퍼링을 막는 헤더를 둔다", async () => {
    const handler = await CHAT_ROUTES[0].load();
    const stream = "event:start\ndata:{}\n\nevent:token\ndata:{\"text\":\"가\"}\n\nevent:done\ndata:{}\n\n";
    const { calls } = fakeBackend(() => new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const response = await handler(CHAT_ROUTES[0].request());
    expect(calls[0].headers.get("accept")).toBe("text/event-stream");
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(response.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(await response.text()).toBe(stream);
  });

  it.each([[0, 180_000], [2, 180_000]])("채팅 경로(%i)의 시간 제한은 180초 그대로", async (index, milliseconds) => {
    const handler = await CHAT_ROUTES[index].load();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await handler(CHAT_ROUTES[index].request());
    expect(timeoutSpy).toHaveBeenCalledWith(milliseconds);
  });
});

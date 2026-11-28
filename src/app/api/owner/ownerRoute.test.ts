import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { BROWSER_ONLY_HEADERS, TEST_BACKEND_URL, backendResponse, fakeBackend, unreachableBackend } from "@/shared/api/fakeBackend.testing";

/*
 * ⑪ 2c — front 의 경로 `GET /api/owner`: 이 브라우저가 사이트의 주인인가(채팅 패널이 Claude 단추 · 안내를 보일지 정한다).
 * 판정은 backend(`GET /api/owner` — 쿠키 `study_owner`, HttpOnly)가 한다. front 는 옮기기만 하고 닫힌 쪽으로 읽는다.
 * 고정하는 계약:
 * - GET 하나. backend 에는 `GET <BACKEND_URL>/api/owner` 로, 브라우저가 보낸 `Cookie` 를 글자 그대로(없으면 cookie 머리 없이) +
 *   들어온 `X-Request-Id`(꼴이 맞으면 그 값 · 아니면 front 가 새로 낸 값 — ⑬ T2) 만 보낸다 — 다른 머리글(`x-owner` · `authorization` · `x-forwarded-*` …)로 주인을 만들 수 없다.
 * - 응답은 언제나 200 `{success:true, data:{owner: boolean}}` · `cache-control: no-store` · Set-Cookie 없음(backend 가 보내도 넘기지 않는다).
 * - owner 가 true 인 것은 backend 가 200 으로 `{success:true, data:{owner:true}}`(불리언 true)를 줄 때뿐. 그 밖(false · 403 · 500 · 봉투 아님 ·
 *   `"true"` 글자 · 닿지 못함 · 2초 시간 초과)은 모두 false(닫힌 쪽).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

async function loadOwnerRoute() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./route") as Promise<Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", (request: NextRequest) => Promise<Response>>>>;
}

const OWNER_COOKIE = "study_owner=ow1.1764300000000.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ; chat_session=123e4567-e89b-12d3-a456-426614174000";

function ownerRequest(headers: Record<string, string> = { cookie: OWNER_COOKIE }): NextRequest {
  return new NextRequest("http://front.test/api/owner", { headers });
}

async function askOwner(headers?: Record<string, string>) {
  const route = await loadOwnerRoute();
  expect(route.GET, "GET 이 없다").toBeTypeOf("function");
  const response = await route.GET!(ownerRequest(headers));
  return { response, body: await response.json() };
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("주인 여부 경로 — backend 로 옮기는 것", () => {
  it("브라우저가 보낸 Cookie 를 글자 그대로 backend 의 GET /api/owner 로 옮긴다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { owner: true } }));
    await askOwner();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/owner`);
    expect(calls[0].headers.get("cookie")).toBe(OWNER_COOKIE);
  });

  it("다른 머리글은 옮기지 않는다 — cookie 와 x-request-id(들어온 추적의 ID) 만", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { owner: false } }));
    await askOwner({ ...BROWSER_ONLY_HEADERS, cookie: OWNER_COOKIE, "x-owner": "true", "x-study-owner": "ow1.1.x" });
    const sent = [...calls[0].headers.keys()].sort();
    expect(sent.filter((name) => !["cookie", "x-request-id", "x-caller-service"].includes(name))).toEqual([]);
    expect(calls[0].headers.get("x-request-id")).toBe("browser-chosen-id");   // ⑬ T2: 들어온 추적의 ID 를 잇는다(꼴이 맞음)
  });

  it("쿠키가 없으면 cookie 머리 없이(또는 빈 값으로) 묻는다 — 다른 데서 쿠키를 만들지 않는다", async () => {
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { owner: false } }));
    const { body } = await askOwner({});
    expect(calls[0].headers.get("cookie") ?? "").toBe("");
    expect(body).toEqual({ success: true, data: { owner: false } });
  });
});

describe("주인 여부 경로 — 답", () => {
  it("backend 가 주인이라고 하면 owner:true — no-store · Set-Cookie 없음", async () => {
    fakeBackend(() => backendResponse(200, { success: true, data: { owner: true } }, ["chat_session=x; Path=/; HttpOnly"]));
    const { response, body } = await askOwner();
    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, data: { owner: true } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    ["주인이 아님", () => backendResponse(200, { success: true, data: { owner: false } })],
    ["owner 가 글자 \"true\"", () => backendResponse(200, { success: true, data: { owner: "true" } })],
    ["owner 가 1", () => backendResponse(200, { success: true, data: { owner: 1 } })],
    ["owner 칸 없음", () => backendResponse(200, { success: true, data: {} })],
    ["실패 봉투", () => backendResponse(200, { success: false, error: { code: "internal" } })],
    ["403 인데 owner:true 를 실음", () => backendResponse(403, { success: true, data: { owner: true } })],
    ["500", () => backendResponse(500, { success: false, error: { code: "internal_error" } })],
    ["봉투가 아님(HTML)", () => new Response("<html>bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } })],
    ["깨진 JSON", () => new Response("{\"success\":true,\"data\":{\"owner\":tr", { status: 200, headers: { "content-type": "application/json" } })],
  ])("%s → owner:false(200 · no-store)", async (_label, reply) => {
    fakeBackend(reply);
    const { response, body } = await askOwner();
    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, data: { owner: false } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("backend 에 닿지 못하면 owner:false", async () => {
    unreachableBackend();
    const { response, body } = await askOwner();
    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, data: { owner: false } });
  });

  it("backend 가 답하지 않으면 2초쯤에 owner:false 로 답한다(3초를 넘기지 않는다)", async () => {
    vi.stubGlobal("fetch", vi.fn((_input: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true });
    })));
    const started = performance.now();
    const { body } = await askOwner();
    expect(performance.now() - started).toBeLessThan(3000);
    expect(body).toEqual({ success: true, data: { owner: false } });
  }, 6000);

  it("POST · PUT · PATCH · DELETE 는 열지 않는다", async () => {
    const route = await loadOwnerRoute();
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) expect(route[method], method).toBeUndefined();
  });
});

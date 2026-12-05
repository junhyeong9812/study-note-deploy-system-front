import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * ⑩ S4 조각 1(T2) 리뷰 반영 — `backendGet` 의 선택 인자.
 * - `timeoutMs`: 부르는 쪽이 고른 짧은 기한. 넘으면 BackendError(backend_unreachable, 503)이고 로그는 warning 한 줄(error 가 아니다).
 * - `quietErrorCodes`: 예상된 거절(옛 컬렉션의 주제에 대한 경로 조회의 404 not_found 등)은 warning 을 남기지 않는다.
 * - 로그에 싣는 path 는 200자까지.
 */

const { logMock } = vi.hoisted(() => ({ logMock: vi.fn() }));
vi.mock("@/shared/lib/logger", () => ({ log: logMock }));

async function loadBackend() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("@/shared/api/backend");
}

/** 기한이 끝날 때까지 답하지 않는 backend — 진짜 fetch 처럼 signal 이 끝나면 거절한다 */
function slowBackend() {
  vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  })));
}

beforeEach(() => logMock.mockReset());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("backendGet — 부르는 쪽이 고른 기한(timeoutMs)", () => {
  it("기한을 넘기면 그 기한 즈음에 backend_unreachable 로 끝나고 로그는 warning 한 줄이다", async () => {
    const { backendGet, BackendError } = await loadBackend();
    slowBackend();
    const startedAt = Date.now();
    const failure = await backendGet("/api/learning/paths", "req-timeout0001", { timeoutMs: 200 }).catch((error: unknown) => error);
    const elapsed = Date.now() - startedAt;
    expect(failure).toBeInstanceOf(BackendError);
    expect((failure as InstanceType<typeof BackendError>).code).toBe("backend_unreachable");
    expect(elapsed).toBeGreaterThanOrEqual(150);
    expect(elapsed).toBeLessThan(2_000);
    expect(logMock.mock.calls.map((call) => call[2])).toEqual(["warning"]);
  });

  it("기한을 고르지 않은 호출이 닿지 못하면 지금처럼 error", async () => {
    const { backendGet } = await loadBackend();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed: connect ECONNREFUSED")));
    await backendGet("/api/tree", "req-unreach0001").catch(() => undefined);
    expect(logMock.mock.calls.map((call) => call[2])).toEqual(["error"]);
  });
});

describe("backendGet — 예상된 거절(quietErrorCodes)과 로그의 길이", () => {
  it("예상된 거절 코드면 warning 을 남기지 않는다 — 그 밖의 거절은 지금처럼 warning", async () => {
    const { backendGet } = await loadBackend();
    fakeBackend(() => backendRejection(404, "not_found"));
    await backendGet("/api/learning/path?id=cs%2Ffoundations", "req-quiet000001", { quietErrorCodes: ["not_found"] }).catch(() => undefined);
    expect(logMock.mock.calls.some((call) => call[2] === "warning" || call[2] === "error")).toBe(false);

    logMock.mockReset();
    fakeBackend(() => backendRejection(422, "invalid_request"));
    await backendGet("/api/learning/path?id=x", "req-quiet000002", { quietErrorCodes: ["not_found"] }).catch(() => undefined);
    expect(logMock.mock.calls.map((call) => call[2])).toEqual(["warning"]);
  });

  it("로그에 싣는 path 는 200자에서 자른다", async () => {
    const { backendGet } = await loadBackend();
    fakeBackend(() => backendRejection(404, "not_found"));
    const longPath = `/api/learning/path?id=${"a".repeat(500)}`;
    await backendGet(longPath, "req-longpath001").catch(() => undefined);
    const message = String(logMock.mock.calls[0][1]);
    expect(message).toContain(longPath.slice(0, 200));
    expect(message).not.toContain(longPath.slice(0, 201));
  });

  it("성공한 호출의 결과는 그대로다", async () => {
    const { backendGet } = await loadBackend();
    fakeBackend(() => backendResponse(200, { success: true, data: { ok: 1 } }));
    expect(await backendGet("/api/tree", "req-success0001", { timeoutMs: 1_500 })).toEqual({ ok: 1 });
  });
});

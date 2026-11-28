import { afterEach, describe, expect, it, vi } from "vitest";
import { callQuizRoute } from "./browserQuizApi";

/*
 * ⑬ T4b — 브라우저에서 도는 코드의 fetch 는 대상이 아니다(자기 서버 front 를 부른다 — 부른 쪽은 nginx 가 바깥 · 엣지로 적는다).
 * 브라우저의 호출에 X-Caller-Service 를 싣지 않는다(동작이 바뀌지 않는다).
 */

afterEach(() => { vi.unstubAllGlobals(); });

describe("브라우저의 fetch 는 그대로", () => {
  it("퀴즈 경로를 부르는 브라우저 호출에 X-Caller-Service 가 없다", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await callQuizRoute("/api/quiz/answers", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init?.headers).get("x-caller-service")).toBeNull();
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });
});

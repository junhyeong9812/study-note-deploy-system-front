import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  BROWSER_ONLY_HEADERS, CHAT_COOKIE_ISSUED, FORWARDED_HEADER_NAMES, TEST_BACKEND_URL, backendRejection, backendResponse, fakeBackend,
} from "@/shared/api/fakeBackend.testing";

/* 로드맵에게 묻기의 중계 둘이 지킬 것(설계 4.1) — 넘기는 칸과 머리글 · 다른 사이트의 화면 · 기한 · 오류의 본문.
 * 경로와 "55초보다 길다"는 `roadmapRoutes.test.ts`, 공통 중계의 나머지는 `backendRelay.test.ts` 가 지킨다. */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const MESSAGES_ADDRESS = "http://front.test/api/learning/roadmap/messages";
const QUESTIONS_ADDRESS = "http://front.test/api/learning/roadmap/questions";
const COOKIE = "study_visitor=Q2xhdWRlVGVzdFRva2Vu; chat_session=123e4567-e89b-12d3-a456-426614174000";
const QUESTION_BODY = '{"question":"  네트워크를 먼저 봐도 될까?\\n<b>굵게</b> "}';

async function loadRoutes() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return { messages: await import("./messages/route"), questions: await import("./questions/route") };
}
const questionRequest = (headers: Record<string, string> = {}) => new NextRequest(QUESTIONS_ADDRESS, {
  method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers }, body: QUESTION_BODY,
});

/** 안쪽의 것 — 주소 · 포트 · 연결 오류의 글 · 예외의 이름 · 코드의 자리 */
const INTERNAL_TEXT = /backend\.internal|8090|10\.0\.0\.5|ECONN|fetch failed|TypeError|TimeoutError|aborted|\bat \S+:\d+/;

/** 닿지 못했을 때 Node 의 fetch 가 던지는 꼴 — 글과 원인에 안쪽 주소가 있다 */
function unreachableWithAddress(): TypeError {
  return new TypeError(`fetch failed: ${TEST_BACKEND_URL}`, { cause: new Error("connect ECONNREFUSED 10.0.0.5:8090") });
}

describe("넘기는 것은 허락한 칸과 머리글뿐이다", () => {
  it("질문 — 본문 · 쿠키 · 종류는 그대로, 브라우저의 다른 머리글은 backend 로 가지 않는다", async () => {
    const { questions } = await loadRoutes();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await questions.POST(questionRequest({ ...BROWSER_ONLY_HEADERS, cookie: COOKIE }));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.href).toBe(`${TEST_BACKEND_URL}/api/learning/roadmap/questions`);
    expect(calls[0].body).toBe(QUESTION_BODY);
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect(calls[0].headers.get("content-type")).toBe("application/json");
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
  });

  it("대화 조회 — 쿠키는 그대로, 브라우저의 다른 머리글은 backend 로 가지 않는다", async () => {
    const { messages } = await loadRoutes();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }));
    await messages.GET(new NextRequest(MESSAGES_ADDRESS, { headers: { ...BROWSER_ONLY_HEADERS, cookie: COOKIE } }));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].headers.get("cookie")).toBe(COOKIE);
    expect([...calls[0].headers.keys()].filter((name) => !FORWARDED_HEADER_NAMES.includes(name))).toEqual([]);
  });

  it("조회의 길에는 POST 가, 질문의 길에는 GET 이 없다", async () => {
    const { messages, questions } = await loadRoutes();
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
    expect(Object.keys(messages).filter((name) => methods.includes(name))).toEqual(["GET"]);
    expect(Object.keys(questions).filter((name) => methods.includes(name))).toEqual(["POST"]);
  });

  it("대화의 세션 쿠키를 브라우저에 그대로 전하고 답은 캐시되지 않는다", async () => {
    const { messages, questions } = await loadRoutes();
    fakeBackend(() => backendResponse(200, { success: true, data: {} }, [CHAT_COOKIE_ISSUED]));
    for (const response of [await messages.GET(new NextRequest(MESSAGES_ADDRESS)), await questions.POST(questionRequest())]) {
      expect(response.headers.getSetCookie()).toEqual([CHAT_COOKIE_ISSUED]);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });
});

describe("다른 사이트의 화면이 보낸 질문", () => {
  it.each(["cross-site", "same-site"])("%s — 쿠키가 있어도 옮기지 않고, 거절은 봉투이며 캐시되지 않는다", async (site) => {
    const { questions } = await loadRoutes();
    const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: {} }, [CHAT_COOKIE_ISSUED]));
    const response = await questions.POST(questionRequest({ cookie: COOKIE, "sec-fetch-site": site }));
    expect(calls).toHaveLength(0);
    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ success: false, error: { code: expect.any(String) } });
  });
});

describe("오류의 본문", () => {
  it.each(["messages", "questions"] as const)("%s — backend 에 닿지 못하면 503 이고 안쪽 주소와 오류의 글이 없다", async (route) => {
    const { messages, questions } = await loadRoutes();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(unreachableWithAddress()));
    const response = route === "messages" ? await messages.GET(new NextRequest(MESSAGES_ADDRESS)) : await questions.POST(questionRequest());
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ success: false, error: { code: "backend_unreachable" } });
    expect(`${text}${JSON.stringify([...response.headers])}`).not.toMatch(INTERNAL_TEXT);
  });

  it("질문의 기한은 70초이고, 지나면 backend 의 호출을 끊고 안쪽의 글 없이 503 으로 답한다", async () => {
    const { questions } = await loadRoutes();
    const deadline = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => deadline.signal);
    const backendFetch = vi.fn((_address: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
    }));
    vi.stubGlobal("fetch", backendFetch);
    const pending = questions.POST(questionRequest());
    await vi.waitFor(() => expect(backendFetch).toHaveBeenCalledTimes(1));
    expect(timeoutSpy.mock.calls).toEqual([[70_000]]);
    deadline.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    const response = await pending;
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(INTERNAL_TEXT);
  });

  it.each([
    [409, "no_record"], [409, "visitor_changed"], [429, "daily_limit"], [429, "claude_limit"], [429, "claude_disabled"], [429, "claude_busy"],
    [504, "claude_timeout"], [503, "claude_unavailable"], [503, "content_unavailable"], [503, "storage_unavailable"],
  ])("backend 의 거절 %d %s 는 상태와 낱말이 그대로 화면에 닿는다", async (status, code) => {
    const { questions } = await loadRoutes();
    fakeBackend(() => backendRejection(status, code));
    const response = await questions.POST(questionRequest());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ success: false, error: { code } });
  });
});

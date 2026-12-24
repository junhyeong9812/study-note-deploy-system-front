import { afterEach, describe, expect, it, vi } from "vitest";
import { backendResponse, fakeFrontRoutes, TEST_FRONT_ORIGIN } from "@/shared/api/fakeBackend.testing";
import { browserPracticeApi } from "./browserPracticeApi";
import type { SubmissionBody } from "./practiceContract";
import { PROBLEM_PATH, STARTER } from "./practiceFixtures.testing";

/*
 * api 어댑터(TESTING-practice.md "api") — 브라우저가 front 의 같은 출처 `/api/practice/…` 와 `/api/owner` 를 부른다.
 * - 질의 값(주제 · 문제 경로)은 받는 쪽이 글자 그대로 읽게 인코딩 · 제출 번호는 경로 조각 하나로 인코딩.
 * - 상태 코드와 읽은 본문을 그대로(2xx 가 아니어도 던지지 않는다 · JSON 이 아니면 null) · fetch 의 거절은 던진다.
 * - checkOwner 는 200 · 성공 봉투 · owner === true 일 때만 true — 그 밖은 모두 false(던지지 않는다).
 */

// 주소에 그대로 넣으면 뜻이 바뀌는 글자를 담은 값
const ODD_TOPIC = "cs/os/a&b=c#d e+f";
const ODD_PATH = "cs/x?y/practice/01-a&b";
const SUBMISSION_ID = "11111111-2222-4333-8444-555555555555";
const BODY: SubmissionBody = { path: PROBLEM_PATH, files: [...STARTER, { path: "notes.txt", content: "한글 · \"따옴표\" · \\역빗금\n" }] };
const OK_ENVELOPE = { success: true, data: { ok: true } };

afterEach(() => vi.unstubAllGlobals());

describe("browserPracticeApi — 부르는 곳", () => {
  it.each([
    ["loadProblems", () => browserPracticeApi.loadProblems(ODD_TOPIC), "/api/practice/problems", "topic", ODD_TOPIC],
    ["loadProblem", () => browserPracticeApi.loadProblem(ODD_PATH), "/api/practice/problem", "path", ODD_PATH],
    ["loadSolution", () => browserPracticeApi.loadSolution(ODD_PATH), "/api/practice/solution", "path", ODD_PATH],
    ["loadSubmissions", () => browserPracticeApi.loadSubmissions(ODD_PATH), "/api/practice/submissions", "path", ODD_PATH],
  ] as const)("%s 는 같은 출처의 %s 를 GET 으로 부르고, 질의는 %s 하나 — 값이 글자 그대로 읽힌다", async (_name, call, pathname, key, value) => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await call();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.origin).toBe(TEST_FRONT_ORIGIN);
    expect(calls[0].url.pathname).toBe(pathname);
    expect([...calls[0].url.searchParams.keys()]).toEqual([key]);
    expect(calls[0].url.searchParams.get(key)).toBe(value);
    expect(calls[0].url.hash).toBe("");
  });

  it("loadSubmission 은 /api/practice/submissions/<번호> 를 GET 으로 — 번호는 경로 조각 하나로 인코딩된다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserPracticeApi.loadSubmission(SUBMISSION_ID);
    await browserPracticeApi.loadSubmission("../../owner?x=1");
    expect(calls.map((call) => call.method)).toEqual(["GET", "GET"]);
    expect(calls[0].url.pathname).toBe(`/api/practice/submissions/${SUBMISSION_ID}`);
    expect(calls[1].url.pathname).toBe(`/api/practice/submissions/${encodeURIComponent("../../owner?x=1")}`);
    expect(calls[1].url.search).toBe("");
  });

  it("의견의 조회는 <번호>/review 를 GET 으로, 의견 받기는 같은 길에 몸 없이 POST — 번호는 경로 조각 하나로 인코딩된다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserPracticeApi.loadReview(SUBMISSION_ID);
    await browserPracticeApi.requestReview(SUBMISSION_ID);
    await browserPracticeApi.requestReview("../x?y");
    expect(calls.map((call) => [call.method, call.url.pathname, call.body])).toEqual([
      ["GET", `/api/practice/submissions/${SUBMISSION_ID}/review`, ""],
      ["POST", `/api/practice/submissions/${SUBMISSION_ID}/review`, ""],
      ["POST", `/api/practice/submissions/${encodeURIComponent("../x?y")}/review`, ""],
    ]);
  });

  it("submit 은 /api/practice/submissions 에 POST — application/json 이고 몸은 받은 값 그대로의 JSON", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserPracticeApi.submit(BODY);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/api/practice/submissions");
    expect(calls[0].url.search).toBe("");
    expect(calls[0].headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(calls[0].body)).toEqual(BODY);
  });

  it("checkOwner 는 /api/owner 를 GET 으로 부른다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, { success: true, data: { owner: true } }));
    await browserPracticeApi.checkOwner();
    expect(calls.map((call) => [call.method, call.url.pathname])).toEqual([["GET", "/api/owner"]]);
  });

  it("쿠키가 실리지 않게 막지 않는다(credentials 가 omit 이 아니다)", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserPracticeApi.loadProblem(PROBLEM_PATH);
    await browserPracticeApi.submit(BODY);
    await browserPracticeApi.loadSubmissions(PROBLEM_PATH);
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.credentials).not.toBe("omit");
  });
});

describe("browserPracticeApi — 응답의 꼴", () => {
  it("상태 코드와 봉투를 그대로 돌려준다 — 2xx 가 아니어도 던지지 않는다", async () => {
    const envelope = { success: false, error: { code: "runner_busy" } };
    fakeFrontRoutes(() => backendResponse(429, envelope));
    await expect(browserPracticeApi.submit(BODY)).resolves.toEqual({ status: 429, body: envelope });
  });

  it.each([
    { what: "글로 된 오류 본문", body: "Bad Gateway", contentType: "text/plain" },
    { what: "JSON 이라고 적혔지만 HTML", body: "<html>504 Gateway Time-out</html>", contentType: "application/json" },
    { what: "빈 본문", body: "", contentType: "application/json" },
  ])("JSON 으로 읽을 수 없는 본문($what)이면 body 는 null · 상태 코드는 그대로", async ({ body, contentType }) => {
    fakeFrontRoutes(() => new Response(body, { status: 504, headers: { "content-type": contentType } }));
    await expect(browserPracticeApi.submit(BODY)).resolves.toEqual({ status: 504, body: null });
  });

  it("fetch 가 거절하면 던진다(상태기계가 network_error 로 바꾼다)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(browserPracticeApi.submit(BODY)).rejects.toThrow();
    await expect(browserPracticeApi.loadProblem(PROBLEM_PATH)).rejects.toThrow();
  });
});

describe("browserPracticeApi — 주인 여부", () => {
  it("200 · 성공 봉투 · owner === true 일 때만 true", async () => {
    fakeFrontRoutes(() => backendResponse(200, { success: true, data: { owner: true } }));
    await expect(browserPracticeApi.checkOwner()).resolves.toBe(true);
  });

  it.each([
    ["owner: false", () => backendResponse(200, { success: true, data: { owner: false } })],
    ["owner: \"true\"(글자)", () => backendResponse(200, { success: true, data: { owner: "true" } })],
    ["실패 봉투", () => backendResponse(200, { success: false, error: { code: "x" } })],
    ["500", () => backendResponse(500, { success: true, data: { owner: true } })],
    ["403", () => backendResponse(403, { success: true, data: { owner: true } })],
    ["JSON 이 아닌 몸", () => new Response("<html>", { status: 200 })],
    ["data 없음", () => backendResponse(200, { success: true })],
  ])("%s 이면 false", async (_label, reply) => {
    fakeFrontRoutes(reply);
    await expect(browserPracticeApi.checkOwner()).resolves.toBe(false);
  });

  it("fetch 가 거절해도 던지지 않고 false", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(browserPracticeApi.checkOwner()).resolves.toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { backendResponse, fakeFrontRoutes, TEST_FRONT_ORIGIN } from "@/shared/api/fakeBackend.testing";
import { browserQuizApi } from "./browserQuizApi";
import { runQuizEffect, type AnswerBody, type GradeBody } from "./quizFlow";

// 주소에 그대로 넣으면 뜻이 바뀌는 글자(공백 · & · + · #)를 담은 주제 값
const TOPIC = "cs/network/tcp & udp+tls #1";

const ANSWER_BODY: AnswerBody = {
  attempt_id: "123e4567-e89b-42d3-a456-426614174000", topic: TOPIC, question_number: 2,
  answer: "세 번 주고받는다\n둘째 줄", content_sha: "a".repeat(40), question_hash: "f".repeat(64),
};
const GRADE_BODY: GradeBody = { attempt_id: ANSWER_BODY.attempt_id, grade: "PARTIAL" };

const OK_ENVELOPE = { success: true, data: { saved: true } };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("browserQuizApi — 부르는 곳과 실어 보내는 것", () => {
  it("질문 목록은 front 의 /api/quiz/questions 를 GET 으로 부르고, 주제 값은 받는 쪽이 글자 그대로 읽게 인코딩된다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserQuizApi.loadQuestions(TOPIC);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.method).toBe("GET");
    expect(call.url.origin).toBe(TEST_FRONT_ORIGIN);
    expect(call.url.pathname).toBe("/api/quiz/questions");
    expect([...call.url.searchParams.keys()]).toEqual(["topic"]);
    expect(call.url.searchParams.get("topic")).toBe(TOPIC);
    expect(call.url.hash).toBe("");
    expect(call.body).toBe("");
  });

  it("답 내기는 /api/quiz/answers 에 POST — content-type 이 application/json 이고 본문은 받은 값 그대로의 JSON 이다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserQuizApi.submitAnswer(ANSWER_BODY);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.method).toBe("POST");
    expect(call.url.origin).toBe(TEST_FRONT_ORIGIN);
    expect(call.url.pathname).toBe("/api/quiz/answers");
    expect(call.url.search).toBe("");
    expect(call.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(call.body)).toEqual(ANSWER_BODY);
  });

  it("채점은 /api/quiz/grades 에 POST — content-type 이 application/json 이고 본문은 {attempt_id, grade} 그대로다", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserQuizApi.submitGrade(GRADE_BODY);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.method).toBe("POST");
    expect(call.url.pathname).toBe("/api/quiz/grades");
    expect(call.url.search).toBe("");
    expect(call.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(call.body)).toEqual(GRADE_BODY);
  });

  it("쿠키가 실리지 않게 막지 않는다(credentials 가 omit 이 아니다 — 같은 출처의 기본값이면 방문자 쿠키가 간다)", async () => {
    const { calls } = fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await browserQuizApi.loadQuestions(TOPIC);
    await browserQuizApi.submitAnswer(ANSWER_BODY);
    await browserQuizApi.submitGrade(GRADE_BODY);
    expect(calls.map((call) => call.credentials)).toHaveLength(3);
    for (const call of calls) expect(call.credentials).not.toBe("omit");
  });
});

describe("browserQuizApi — 응답을 돌려주는 꼴", () => {
  it("상태 코드와 읽은 봉투를 그대로 돌려준다(2xx 가 아니어도 던지지 않는다)", async () => {
    const envelope = { success: false, error: { code: "question_changed" } };
    fakeFrontRoutes(() => backendResponse(409, envelope));
    await expect(browserQuizApi.submitAnswer(ANSWER_BODY)).resolves.toEqual({ status: 409, body: envelope });
  });

  it("성공 응답도 상태 코드와 봉투 그대로다", async () => {
    fakeFrontRoutes(() => backendResponse(200, OK_ENVELOPE));
    await expect(browserQuizApi.loadQuestions(TOPIC)).resolves.toEqual({ status: 200, body: OK_ENVELOPE });
  });

  it.each([
    { what: "글로 된 오류 본문", body: "Bad Gateway", contentType: "text/plain" },
    { what: "JSON 이라고 적혔지만 JSON 이 아닌 본문", body: "<html>gateway</html>", contentType: "application/json" },
    { what: "빈 본문", body: "", contentType: "application/json" },
  ])("JSON 으로 읽을 수 없는 본문($what)이면 body 는 null 이고 상태 코드는 그대로다", async ({ body, contentType }) => {
    fakeFrontRoutes(() => new Response(body, { status: 502, headers: { "content-type": contentType } }));
    await expect(browserQuizApi.submitGrade(GRADE_BODY)).resolves.toEqual({ status: 502, body: null });
  });

  it("fetch 가 거절하면(닿지 못함) 던진다 — runQuizEffect 가 그것을 503 backend_unreachable 사건으로 바꾼다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(browserQuizApi.loadQuestions(TOPIC)).rejects.toThrow();
    await expect(browserQuizApi.submitAnswer(ANSWER_BODY)).rejects.toThrow();
    await expect(browserQuizApi.submitGrade(GRADE_BODY)).rejects.toThrow();
    const event = await runQuizEffect({ type: "load_questions", topic: TOPIC }, browserQuizApi);
    expect(event).toEqual({
      type: "questions_response",
      response: { status: 503, body: { success: false, error: { code: "backend_unreachable" } } },
    });
  });
});

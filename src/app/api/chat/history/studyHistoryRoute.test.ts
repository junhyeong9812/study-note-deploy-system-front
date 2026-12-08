import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";

/*
 * 대화 기록의 중계(`GET /api/chat/history`) — 단계 학습(S3a)의 기록은 `study_topic` 으로 묻는다(backend: `GET /api/chat/history?study_topic=<주제>` — doc_path 없이).
 * 정본: 명세(study-note) "조각 3a 의 계약 — 고침 1"의 학습 채팅(기록) · backend 의 `TESTING-study-predict.md`.
 * - `study_topic` 이 오면 backend 주소의 질의는 `study_topic` 하나(doc_path 를 싣지 않는다 — 둘 다 와도).
 * - `doc_path` 만 오면 지금처럼 `doc_path` 하나.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));

async function loadHistoryRoute() {
  vi.resetModules();
  vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
  return import("./route");
}

const STUDY_TOPIC = "cs/os/kernel-mode";
const DOC_PATH = "cs/os/kernel-mode/2-summary.md";
const HISTORY = { success: true, data: { messages: [] } };

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function backendQueryFor(query: string): Promise<URL> {
  const { GET } = await loadHistoryRoute();
  const { calls } = fakeBackend(() => backendResponse(200, HISTORY));
  const response = await GET(new NextRequest(`http://front.test/api/chat/history${query}`, { headers: { cookie: "chat_session=abc" } }));
  expect(response.status).toBe(200);
  expect(calls, "backend 를 한 번 부르지 않았다").toHaveLength(1);
  expect(calls[0].url.pathname).toBe("/api/chat/history");
  return calls[0].url;
}

describe("대화 기록의 중계 — 단계 학습의 기록(study_topic)", () => {
  it("?study_topic=<주제> 면 backend 의 질의는 study_topic 하나 — doc_path 가 없다", async () => {
    const url = await backendQueryFor(`?study_topic=${encodeURIComponent(STUDY_TOPIC)}`);
    expect([...url.searchParams.keys()]).toEqual(["study_topic"]);
    expect(url.searchParams.get("study_topic")).toBe(STUDY_TOPIC);
  });

  it("study_topic 과 doc_path 가 함께 오면 study_topic 만 옮긴다", async () => {
    const url = await backendQueryFor(`?doc_path=${encodeURIComponent(DOC_PATH)}&study_topic=${encodeURIComponent(STUDY_TOPIC)}`);
    expect([...url.searchParams.keys()]).toEqual(["study_topic"]);
    expect(url.searchParams.get("study_topic")).toBe(STUDY_TOPIC);
  });

  it("doc_path 만 오면 지금처럼 doc_path 하나", async () => {
    const url = await backendQueryFor(`?doc_path=${encodeURIComponent(DOC_PATH)}`);
    expect([...url.searchParams.keys()]).toEqual(["doc_path"]);
    expect(url.searchParams.get("doc_path")).toBe(DOC_PATH);
  });

  it("backend 의 답(봉투)을 그대로 돌려준다", async () => {
    const { GET } = await loadHistoryRoute();
    const messages = { success: true, data: { messages: [{ role: "user", content: "학습기록표지" }] } };
    fakeBackend(() => backendResponse(200, messages));
    const response = await GET(new NextRequest(`http://front.test/api/chat/history?study_topic=${encodeURIComponent(STUDY_TOPIC)}`));
    expect(await response.json()).toEqual(messages);
  });
});

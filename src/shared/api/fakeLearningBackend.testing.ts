/** 테스트 전용 — 학습 경로(⑩ S4 조각 1)의 화면 테스트가 쓰는 가짜 backend 와 응답.
 *  응답의 꼴은 명세(`docs/cross-cutting/plans/2026-12-06/learning-path/requirement-spec.md` 9절 "T1 의 계약") 그대로다.
 *  fetch 하나를 갈아 끼워 서버(`BACKEND_URL` + 경로)의 호출과 브라우저(front 의 상대 주소)의 호출을 함께 받는다 —
 *  화면이 경로를 서버에서 부르든 브라우저에서 부르든 경로 이름(pathname)으로 같은 답을 준다. */
import { vi } from "vitest";
import { backendResponse, TEST_FRONT_ORIGIN } from "@/shared/api/fakeBackend.testing";

export interface SiteCall { url: URL; headers: Headers }
export type SiteReply = (url: URL) => Response | Promise<Response>;

/** 성공 봉투 */
export function envelope(data: unknown): Response {
  return backendResponse(200, { success: true, data });
}

/** 거절 봉투 */
export function rejection(status: number, code: string): Response {
  return backendResponse(status, { success: false, error: { code } });
}

/** fetch 를 갈아 끼운다 — 경로 이름마다 `replies` 의 답, 없는 경로는 404 `not_found`. 받은 요청(주소 · 머리글)을 적어 둔다 */
export function stubSiteFetch(replies: Record<string, SiteReply>) {
  const calls: SiteCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const isRequest = typeof Request !== "undefined" && input instanceof Request;
    const url = new URL(isRequest ? (input as Request).url : String(input), TEST_FRONT_ORIGIN);
    const headers = new Headers(init?.headers ?? (isRequest ? (input as Request).headers : undefined));
    calls.push({ url, headers });
    const reply = replies[url.pathname];
    return reply ? reply(url) : rejection(404, "not_found");
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

/** 받은 요청 가운데 그 경로 이름의 것 */
export function callsTo(calls: SiteCall[], pathname: string): SiteCall[] {
  return calls.filter((call) => call.url.pathname === pathname);
}

export interface TopicRef { topic: string; name: string }

export interface LearningPathSummary {
  id: string; name: string; topics_total: number; topics_completed: number; topics_started: number; next_topic: TopicRef | null;
}
export interface LearningGroup { id: string; title: string; parallel: boolean; paths: LearningPathSummary[] }
export interface LearningPathsData {
  progress: "none" | "loaded" | "unavailable"; content_sha: string;
  resume: { path_id: string; topic: string; name: string } | null;
  groups: LearningGroup[];
}

export interface LearningTopic {
  topic: string; name: string; state: "completed" | "in_progress" | "not_started" | "no_quiz";
  questions_total: number; questions_answered: number; questions_correct: number;
}
export interface LearningPathData {
  id: string; name: string; progress: "none" | "loaded" | "unavailable"; content_sha: string;
  next_topic: TopicRef | null; topics: LearningTopic[];
}

const CONTENT_SHA = "d".repeat(40);

/** `GET /api/learning/paths` 의 data — Part 0(병행 · math) · Part 1(architecture 22 가운데 3 · os 모두 끝냄) · Part 2(network 5 가운데 2).
 *  이어서 공부 = network 의 03-tcp */
export function learningPathsData(overrides: Partial<LearningPathsData> = {}): LearningPathsData {
  return {
    progress: "loaded", content_sha: CONTENT_SHA,
    resume: { path_id: "cs/network", topic: "cs/network/03-tcp", name: "03-tcp" },
    groups: [
      { id: "part-0", title: "Part 0", parallel: true, paths: [
        { id: "cs/math", name: "math", topics_total: 8, topics_completed: 0, topics_started: 0,
          next_topic: { topic: "cs/math/01-sets", name: "01-sets" } },
      ] },
      { id: "part-1", title: "Part 1", parallel: false, paths: [
        { id: "cs/architecture", name: "architecture", topics_total: 22, topics_completed: 3, topics_started: 5,
          next_topic: { topic: "cs/architecture/04-cache", name: "04-cache" } },
        { id: "cs/os", name: "os", topics_total: 15, topics_completed: 15, topics_started: 15, next_topic: null },
      ] },
      { id: "part-2", title: "Part 2", parallel: false, paths: [
        { id: "cs/network", name: "network", topics_total: 5, topics_completed: 2, topics_started: 3,
          next_topic: { topic: "cs/network/03-tcp", name: "03-tcp" } },
      ] },
    ],
    ...overrides,
  };
}

/** network 경로의 주제 다섯 — 끝냄 둘 · 진행 중(10 가운데 4 맞음) · 시작 전 · 퀴즈 없음 */
export const NETWORK_TOPICS: LearningTopic[] = [
  { topic: "cs/network/01-osi", name: "01-osi", state: "completed", questions_total: 10, questions_answered: 10, questions_correct: 10 },
  { topic: "cs/network/02-ip", name: "02-ip", state: "completed", questions_total: 6, questions_answered: 6, questions_correct: 6 },
  { topic: "cs/network/03-tcp", name: "03-tcp", state: "in_progress", questions_total: 10, questions_answered: 6, questions_correct: 4 },
  { topic: "cs/network/04-udp", name: "04-udp", state: "not_started", questions_total: 7, questions_answered: 0, questions_correct: 0 },
  { topic: "cs/network/05-dns", name: "05-dns", state: "no_quiz", questions_total: 0, questions_answered: 0, questions_correct: 0 },
];

/** `GET /api/learning/path?id=cs/network` 의 data */
export function networkPathData(overrides: Partial<LearningPathData> = {}): LearningPathData {
  return {
    id: "cs/network", name: "network", progress: "loaded", content_sha: CONTENT_SHA,
    next_topic: { topic: "cs/network/03-tcp", name: "03-tcp" }, topics: NETWORK_TOPICS,
    ...overrides,
  };
}

/** `GET /api/learning/path?id=` 의 답 — network 만 있고 다른 id 는 404 `not_found`(설정에 없는 경로) */
export function learningPathReply(data: LearningPathData = networkPathData()): SiteReply {
  return (url) => (url.searchParams.get("id") === data.id ? envelope(data) : rejection(404, "not_found"));
}

/** 서버 컴포넌트가 읽는 `next/headers` 의 `cookies()` 흉내 — 머리글의 cookie 에서 읽는다 */
export function cookieStoreOf(requestHeaders: Headers) {
  const entries = (requestHeaders.get("cookie") ?? "").split(";").map((part) => part.trim()).filter((part) => part.includes("="))
    .map((part) => ({ name: part.slice(0, part.indexOf("=")), value: part.slice(part.indexOf("=") + 1) }));
  return {
    get: (name: string) => entries.find((entry) => entry.name === name),
    getAll: (name?: string) => (name === undefined ? entries : entries.filter((entry) => entry.name === name)),
    has: (name: string) => entries.some((entry) => entry.name === name),
    toString: () => requestHeaders.get("cookie") ?? "",
    get size() { return entries.length; },
  };
}

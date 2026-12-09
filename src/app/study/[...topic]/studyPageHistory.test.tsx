// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { envelope, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import { studyTopicAt } from "@/features/study/lib/studyFixtures.testing";
import * as studyPageModule from "./page";

/*
 * 변천사(`history/`) 갱신 task 02 — front 2 · 3(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 쪽 `/study/history/<갈래>/<편>`: 한글 편 이름의 주소 조각을 풀어 주제로 묻고, backend 가 준 정리 글의 경로(`summary_path`)를 화면까지 넘긴다.
 * 준비는 `studyPage.test.tsx` 의 관례(쪽 함수가 돌려준 요소를 JSON 으로 펴서 props 를 본다).
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/study/history/rust/01-소유권",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const HISTORY_TOPIC = "history/rust/01-소유권";
const HISTORY_POST_PATH = `${HISTORY_TOPIC}/post.md`;

let studyTopicReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  nextRequest.headers = new Headers({ cookie: "study_visitor=VisitorTokenForHistoryPage01", "x-request-id": "trace-history_page01" });
  studyTopicReply = () => envelope({ ...studyTopicAt("start"), topic: HISTORY_TOPIC, summary_path: HISTORY_POST_PATH });
  ({ calls } = stubSiteFetch({ "/api/study/topic": (url) => studyTopicReply(url) }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 주소의 조각 — 브라우저가 보내는 꼴(한글은 퍼센트 인코딩) */
const encodedSegments = (topic: string) => topic.split("/").map(encodeURIComponent);

async function studyPage(segments: string[]): Promise<ReactElement> {
  const page = studyPageModule.default as unknown as (props: unknown) => Promise<ReactElement>;
  const element = await page({ params: Promise.resolve({ topic: segments }), searchParams: Promise.resolve({}) });
  expect(isValidElement(element), "쪽은 요소를 돌려준다").toBe(true);
  return element;
}

/** 요소 나무를 JSON 으로 — 클라이언트 컴포넌트로 넘기는 props 가 글자로 나온다 */
function propsPayload(element: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(element, (key, value) => {
    if (key.startsWith("_") || typeof value === "function" || typeof value === "symbol") return undefined;
    if (typeof value === "object" && value !== null) {
      if (seen.has(value)) return undefined;
      seen.add(value);
    }
    return value;
  }) ?? "";
}

describe("쪽 /study/history/<갈래>/<편>", () => {
  it("한글 편 이름의 주소 조각을 풀어 주제 history/rust/01-소유권 으로 학습 API 를 묻는다", async () => {
    await studyPage(encodedSegments(HISTORY_TOPIC));
    const topics = calls.filter((call) => call.url.pathname === "/api/study/topic").map((call) => call.url.searchParams.get("topic"));
    expect(topics).toEqual([HISTORY_TOPIC]);
  });

  it("backend 가 준 summary_path(<주제>/post.md)가 화면(클라이언트 컴포넌트)의 props 까지 간다", async () => {
    const payload = propsPayload(await studyPage(encodedSegments(HISTORY_TOPIC)));
    expect(payload).toContain(`"summary_path":"${HISTORY_POST_PATH}"`);
  });

  it("학습 API 가 404(콘텐츠 없는 편)면 쪽은 404 다 — 지금 규칙 그대로", async () => {
    studyTopicReply = () => rejection(404, "not_found");
    await expect(studyPage(encodedSegments(HISTORY_TOPIC))).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

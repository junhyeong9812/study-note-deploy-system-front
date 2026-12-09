// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { envelope, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import type { ReviewKey } from "@/features/review/lib/reviewFixtures.testing";
import {
  LEAK_FILLER_MARKS, REVIEW_TRUTHS, hiddenReviewMarks, leakingTruth, reviewItemAt, reviewTodayData,
} from "@/features/review/lib/reviewFixtures.testing";
import * as reviewPageModule from "./page";

/*
 * 쪽 `/review`(서버 컴포넌트) — 오늘의 복습. 정본: 명세(study-note) "조각 4 의 계약"(불변식 "복습 목록 · 답 전에는 정답 · 요소 · 바꾼 질문의 답이
 * 응답 · 화면에 없다 — front(서버 렌더)") · "고침 1" 의 2.
 * 설계(테스트 워커가 정함 — `/study/<주제>` 쪽과 같은 꼴): 쪽은 요청마다(force-dynamic) 서버의 방문자 쿠키를 실어 backend `GET /api/review/today` 를 부르고,
 * 상태로 거른 목록을 클라이언트 화면에 넘긴다. 서버 렌더의 HTML 과 넘기는 props(RSC 내용)에 답 전 항목의 요소 · 정답 글 · 바꾼 질문의 답이 없다.
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/review",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const VISITOR_COOKIE = "study_visitor=VisitorTokenForReviewPage1";
const INCOMING_COOKIE = `${VISITOR_COOKIE}; chat_session=123e4567-e89b-12d3-a456-426614174000; other=1`;
const INCOMING_REQUEST_ID = "trace-review_page01";
const KEYS: ReviewKey[] = ["elements", "self", "plain"];

let todayReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  todayReply = () => envelope(reviewTodayData(KEYS.map((key) => reviewItemAt(key, "ANSWER"))));
  nextRequest.headers = new Headers({ cookie: INCOMING_COOKIE, "x-request-id": INCOMING_REQUEST_ID });
  ({ calls } = stubSiteFetch({ "/api/review/today": (url) => todayReply(url) }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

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

async function renderReviewPageOnServer(): Promise<{ html: string; payload: string }> {
  const page = reviewPageModule.default as unknown as (props: unknown) => Promise<ReactElement | null>;
  const element = await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });
  expect(element === null || isValidElement(element), "쪽은 요소(또는 null)를 돌려준다").toBe(true);
  const serverModule = "react-dom/server";
  const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
  const html = element === null ? "" : renderToString(element);
  return { html, payload: propsPayload(element) };
}

const allHiddenMarks = () => KEYS.flatMap(hiddenReviewMarks);

describe("쪽 /review — 요청마다 · 방문자 쿠키로 오늘의 복습을 부른다", () => {
  it("쪽은 force-dynamic 이다(방문자마다 다른 목록 — 담아 두지 않는다)", () => {
    expect((reviewPageModule as { dynamic?: unknown }).dynamic).toBe("force-dynamic");
  });

  it("서버는 backend 의 GET /api/review/today 를 서버의 방문자 쿠키(study_visitor 하나) · 들어온 추적의 ID 로 부른다", async () => {
    await renderReviewPageOnServer();
    const todayCall = calls.find((call) => call.url.pathname === "/api/review/today");
    expect(todayCall, "서버가 GET /api/review/today 를 부르지 않았다").toBeDefined();
    expect(todayCall!.headers.get("cookie")).toBe(VISITOR_COOKIE);
    expect(todayCall!.headers.get("x-request-id")).toBe(INCOMING_REQUEST_ID);
  });
});

describe("쪽 /review — 서버 렌더에 답 전의 정답 · 요소 · 바꾼 질문의 답이 없다", () => {
  it("HTML 에 첫 문제의 질문이 있고 어느 문제의 요소 · 정답 글 · 바꾼 질문의 답도 없다", async () => {
    const { html, payload } = await renderReviewPageOnServer();
    expect(html, "빈 쪽에서 거저 통과하지 않게 — 첫 문제의 질문이 서버의 HTML 에 있어야 한다").toContain(REVIEW_TRUTHS.elements.text);
    for (const mark of allHiddenMarks()) {
      expect(html, `HTML: ${mark}`).not.toContain(mark);
      expect(payload, `props: ${mark}`).not.toContain(mark);
    }
  });

  it("backend 가 ANSWER 항목에 요소 · 정답 글 · 바꾼 질문의 답 · 제안을 잘못 실어도 HTML · props 에 싣지 않는다", async () => {
    todayReply = () => envelope(reviewTodayData(KEYS.map((key) => leakingTruth(reviewItemAt(key, "ANSWER")))));
    const { html, payload } = await renderReviewPageOnServer();
    expect(html).toContain(REVIEW_TRUTHS.elements.text);
    for (const mark of [...allHiddenMarks(), ...LEAK_FILLER_MARKS]) {
      expect(html, `HTML: ${mark}`).not.toContain(mark);
      expect(payload, `props: ${mark}`).not.toContain(mark);
    }
  });
});

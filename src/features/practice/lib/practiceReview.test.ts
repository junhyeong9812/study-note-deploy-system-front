import { describe, expect, it } from "vitest";
import { readReview, readReviewLookup, readReviewReply } from "./practiceReview";

const LOCATION = { file: "lru/cache.py", line: 30, quote: "self.map[key] = node" };
const NO_LOCATION = { file: null, line: null, quote: null };
const ISSUE = { look: "볼 곳", why: "까닭", direction: "방향" };
const EMPTY = { summary: null, good: [], issues: [], next: null, dropped: 0, created_at: "2026-12-24T10:00:00Z" };
const succeeded = (data: unknown) => ({ status: 200, body: { success: true, data } });
const refused = (status: number, code: string) => ({ status, body: { success: false, error: { code } } });

describe("의견을 읽는다", () => {
  it("backend 의 칸을 그대로 옮긴다 — 위치는 세 칸이 모두 있을 때만", () => {
    const review = readReview({ ...EMPTY, summary: "요약", next: "다음", dropped: 2, good: [{ text: "좋다", ...LOCATION }], issues: [{ ...ISSUE, ...NO_LOCATION }] });
    expect(review).toEqual({
      summary: "요약", next: "다음", dropped: 2, unreadable: 0,
      good: [{ text: "좋다", location: LOCATION }], issues: [{ ...ISSUE, location: null }],
    });
  });

  it.each([
    ["줄 번호가 글자", { ...LOCATION, line: "30" }], ["줄 번호가 0", { ...LOCATION, line: 0 }], ["줄 번호가 소수", { ...LOCATION, line: 1.5 }],
    ["인용이 없음", { file: "a.py", line: 1 }], ["경로가 없음", { ...LOCATION, file: null }],
  ])("위치가 어긋나면(%s) 의견은 남기고 위치만 없는 것으로", (_label, location) => {
    expect(readReview({ ...EMPTY, issues: [{ ...ISSUE, ...location }] })?.issues).toEqual([{ ...ISSUE, location: null }]);
  });

  it("꼴이 틀린 항목은 빼고 센다 — 나머지는 남는다", () => {
    const review = readReview({ ...EMPTY, good: [null, "글", { text: 3 }], issues: [{ ...ISSUE, why: undefined }, { ...ISSUE, direction: " " }, ISSUE] });
    expect(review).toMatchObject({ good: [], issues: [{ ...ISSUE, location: null }], unreadable: 5 });
  });

  it.each([
    ["null", null], ["글자", "의견"], ["배열", []], ["빈 의견", EMPTY], ["모르는 칸만", { opinions: [ISSUE] }],
    ["항목이 모두 틀림", { ...EMPTY, issues: [{}] }], ["목록이 아닌 목록", { ...EMPTY, good: "좋다", issues: { look: "x" } }],
  ])("보일 글이 없는 것(%s)은 의견이 아니다", (_label, value) => {
    expect(readReview(value)).toBeNull();
  });
});

describe("조회의 답", () => {
  it("available 은 true 일 때만 새로 받을 수 있다", () => {
    expect(readReviewLookup(succeeded({ available: true, review: null }))).toEqual({ kind: "found", available: true, review: null });
    expect(readReviewLookup(succeeded({ available: "true", review: null }))).toMatchObject({ available: false });
  });

  it.each([
    ["옛 backend 의 500", refused(500, "internal")], ["404", refused(404, "not_found")], ["JSON 이 아닌 몸", { status: 200, body: null }],
    ["성공 봉투의 503", { status: 503, body: { success: true, data: { available: true } } }],
  ])("%s 이면 칸이 없다", (_label, response) => {
    expect(readReviewLookup(response)).toEqual({ kind: "none" });
  });

  it("owner_only 를 가른다", () => {
    expect(readReviewLookup(refused(403, "owner_only"))).toEqual({ kind: "owner_only" });
    expect(readReviewReply(refused(403, "owner_only"))).toEqual({ kind: "owner_only" });
  });
});

describe("의견 받기의 답", () => {
  const CODES = [
    "claude_busy", "claude_limit", "claude_disabled", "claude_timeout", "claude_unavailable", "review_malformed", "too_large_for_review",
    "not_reviewable", "submission_not_found", "content_unavailable", "storage_unavailable", "backend_unreachable",
  ];
  const noticeOf = (code: string) => {
    const reply = readReviewReply(refused(500, code));
    return reply.kind === "refused" ? reply.notice : null;
  };

  it("거절의 낱말마다 다른 글이 있고 낱말은 글에 없다", () => {
    const notices = CODES.map(noticeOf);
    expect(new Set(notices).size).toBe(CODES.length);
    for (const notice of notices) expect(notice).not.toMatch(/[a-z]+_[a-z]+/);
    expect(notices).not.toContain(noticeOf("something_new"));
  });

  it("모르는 낱말 · 내장 속성의 이름 · 읽을 수 없는 몸도 까닭의 글이 있다", () => {
    const general = noticeOf("something_new");
    expect(general).toMatch(/의견을 받지 못했습니다/);
    expect(noticeOf("constructor")).toBe(general);
    expect(readReviewReply({ status: 502, body: null })).toEqual({ kind: "refused", notice: general });
  });

  it("받았지만 읽을 수 없는 의견은 받지 못한 것으로 답한다", () => {
    expect(readReviewReply(succeeded({ review: { ...EMPTY }, saved: true }))).toMatchObject({ kind: "refused" });
  });

  it("saved 가 true 일 때만 저장된 것이다", () => {
    const review = { ...EMPTY, summary: "요약" };
    expect(readReviewReply(succeeded({ review, saved: false }))).toMatchObject({ kind: "received", saved: false });
    expect(readReviewReply(succeeded({ review }))).toMatchObject({ kind: "received", saved: false });
    expect(readReviewReply(succeeded({ review, saved: "true" }))).toMatchObject({ kind: "received", saved: false });
    expect(readReviewReply(succeeded({ review, saved: true }))).toMatchObject({ kind: "received", saved: true });
  });
});

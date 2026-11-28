import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";
import { GET } from "./route";

/*
 * ⑧ H3 — 문서 원문 중계(`GET /api/doc`, 분할 리더가 부른다)는 옛 판을 열지 않는다: `at` 을 backend 로 옮기지 않는다.
 * 옛 판은 서버가 그리는 옛 판 보기(`/wiki/<글>?at=`)만 연다 — 거기서 `at` 을 검증한다(H1 리뷰: 폴더 · 블롭의 ID 로 숨김 글을 읽는 길).
 */
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

describe("문서 원문 중계 — 옛 판을 열지 않는다", () => {
  it.each([["커밋 40자", "2".repeat(40)], ["폴더의 ID 꼴", "4".repeat(40)], ["짧은 SHA", "abc1234"], ["HEAD~1", "HEAD~1"]])(
    "at=%s 를 붙여도 backend 에는 path 만 간다",
    async (_label, at) => {
      const { calls } = fakeBackend(() => backendResponse(200, { success: true, data: { path: "secret.md", markdown: "지금 판" } }));
      await GET(new NextRequest(`http://front.test/api/doc?path=secret.md&at=${encodeURIComponent(at)}`));
      expect(calls).toHaveLength(1);
      expect([...calls[0].url.searchParams.keys()]).toEqual(["path"]);
      expect(calls[0].url.searchParams.get("path")).toBe("secret.md");
    },
  );
});

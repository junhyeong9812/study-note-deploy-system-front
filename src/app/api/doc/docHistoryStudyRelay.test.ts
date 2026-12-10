import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";
import { GET } from "./route";

/*
 * 변천사(`history/`) 갱신 task 02 — front 1 의 덧붙임(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * 문서 원문 중계(`GET /api/doc` — 분할 창 · B 창이 글 안 링크로 부른다)는 변천사 편의 학습용 글(`history/` 아래의 `1-question.md` · `3-answer.md` ·
 * `4-study.md`, 대소문자 무시)을 backend 에 묻지 않고 없는 글(404 not_found)로 답한다 — backend 의 숨김이 되돌려진 창의 겹.
 * `cs` 의 같은 이름 · 변천사 편의 `post.md` 는 지금처럼 backend 의 답을 그대로 넘긴다.
 */
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const POST = "history/rust/01-소유권";
const relay = (path: string) => GET(new NextRequest(`http://front.test/api/doc?path=${encodeURIComponent(path)}`));
const documentReply = (path: string, docKind: string) =>
  backendResponse(200, { success: true, data: { path, topic: path.split("/")[0], subject: "x", doc_kind: docKind, form: "chapter", markdown: "글의 본문" } });

describe("문서 원문 중계 — 변천사 편의 학습용 글은 없는 글", () => {
  it.each([
    `${POST}/1-question.md`, `${POST}/3-answer.md`, `${POST}/4-study.md`,
    `${POST}/3-ANSWER.md`, `${POST}/1-Question.md`, `./${POST}/4-Study.md`, `/${POST}/3-answer.md`,
  ])("%s → 404 not_found · backend 를 부르지 않는다", async (path) => {
    const { calls } = fakeBackend(() => documentReply(path, "answer"));
    const response = await relay(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: { code: "not_found" } });
    expect(calls).toHaveLength(0);
  });

  it("변천사 편의 post.md 는 지금처럼 backend 의 답을 그대로 넘긴다", async () => {
    const { calls } = fakeBackend(() => documentReply(`${POST}/post.md`, "post"));
    const response = await relay(`${POST}/post.md`);
    expect(response.status).toBe(200);
    expect((await response.json()).data.path).toBe(`${POST}/post.md`);
    expect(calls.map((call) => call.url.searchParams.get("path"))).toEqual([`${POST}/post.md`]);
  });

  it("cs 의 3-answer.md 는 지금 그대로 — backend 를 부르고 그 답을 넘긴다", async () => {
    const { calls } = fakeBackend(() => documentReply("cs/os/process/3-answer.md", "answer"));
    const response = await relay("cs/os/process/3-answer.md");
    expect(response.status).toBe(200);
    expect((await response.json()).data.path).toBe("cs/os/process/3-answer.md");
    expect(calls.map((call) => call.url.searchParams.get("path"))).toEqual(["cs/os/process/3-answer.md"]);
  });
});

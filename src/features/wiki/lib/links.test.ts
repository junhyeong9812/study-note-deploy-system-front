import { describe, expect, it } from "vitest";
import { resolveHref } from "@/features/wiki/lib/links";

describe("resolveHref — 노트 상대 링크 → /wiki 경로", () => {
  it("상대·상위 이동·.md 제거", () => {
    expect(resolveHref("2-summary.md", "cs/lsm-tree")).toBe("/wiki/cs/lsm-tree/2-summary");
    expect(resolveHref("../kafka-why-fast/", "cs/systems/lsm-tree")).toBe("/wiki/cs/systems/kafka-why-fast");
  });
  it("hash·query 보존 — other.md#절 이 .md.md 가 되지 않는다 (리뷰 수정)", () => {
    expect(resolveHref("other.md#section", "cs/x")).toBe("/wiki/cs/x/other#section");
    expect(resolveHref("index.md?tab=1", "cs")).toBe("/wiki/cs/index?tab=1");
  });
  it("외부·앵커 링크는 그대로", () => {
    expect(resolveHref("https://example.com/a.md", "cs")).toBe("https://example.com/a.md");
    expect(resolveHref("#local", "cs")).toBe("#local");
  });
  it("인코딩된 점도 점으로 보고 위로 간다 — 브라우저가 주소를 푸는 것과 같다", () => {
    expect(resolveHref("%2e%2e/thread/2-summary.md", "cs/os/process")).toBe("/wiki/cs/os/thread/2-summary");
    expect(resolveHref(".%2E/%2e/thread", "cs/os/process")).toBe("/wiki/cs/os/thread");
  });
  it("위키의 맨 위보다 위로 가는 주소는 링크가 되지 않는다(빈 글자)", () => {
    expect(resolveHref("../../index.md", "cs/os")).toBe("/wiki/index");
    expect(resolveHref("../../../api/owner", "cs/os")).toBe("");
    expect(resolveHref("%2e%2e/%2e%2e/%2e%2e/api/owner", "cs/os")).toBe("");
    expect(resolveHref("../../../wiki/cs", "cs/os")).toBe("");
  });
  it("기준 폴더에 든 .. 도 같은 규칙으로 푼다", () => {
    expect(resolveHref("2-summary.md", "cs/../db")).toBe("/wiki/db/2-summary");
    expect(resolveHref("owner", "../api")).toBe("");
    expect(resolveHref("owner", "cs/%2e%2e/%2e%2e/api")).toBe("");
  });
  it("그 밖의 인코딩은 그대로 둔다 — 잘못된 인코딩도 던지지 않는다", () => {
    expect(resolveHref("%EA%B8%80.md", "cs")).toBe("/wiki/cs/%EA%B8%80");
    expect(resolveHref("100%.md", "cs")).toBe("/wiki/cs/100%");
  });
});

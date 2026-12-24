import { describe, expect, it } from "vitest";
import { ACCEPTED_RETURN_PATHS, HARMLESS_RETURN_PATHS, REJECTED_RETURN_PATHS, SITE_ORIGIN } from "./returnPath.testing";
import { safeReturnPath } from "./returnPath";

/* 돌아갈 경로(I11) — 바깥으로 나가려는 입력의 표. 라우트를 거친 끝은 `accountRoutesHostile.test.ts` 가 같은 표로 본다 */

describe("돌아갈 경로 — 바깥을 가리키는 꼴은 첫 화면으로", () => {
  it.each(REJECTED_RETURN_PATHS)("첫 화면으로: %s", (_label, candidate) => {
    expect(safeReturnPath(candidate)).toBe("/");
  });

  it.each(ACCEPTED_RETURN_PATHS)("글자 그대로: %s", (_label, candidate) => {
    expect(safeReturnPath(candidate)).toBe(candidate);
  });

  it.each([...REJECTED_RETURN_PATHS, ...ACCEPTED_RETURN_PATHS, ...HARMLESS_RETURN_PATHS])("답은 늘 이 사이트의 주소다: %s", (_label, candidate) => {
    const path = safeReturnPath(candidate);
    expect(path.startsWith("/")).toBe(true);
    expect(new URL(path, SITE_ORIGIN).origin).toBe(SITE_ORIGIN);
  });
});

import { describe, expect, it } from "vitest";
import { safeReturnPath } from "./returnPath";

describe("로그인 뒤 돌아갈 주소 — 이 사이트의 상대 경로만", () => {
  it.each([
    ["첫 화면", "/"],
    ["질의", "/learn?x=1"],
    ["질의 안의 바깥 주소(값일 뿐이다)", "/search?q=https://evil.example"],
    ["인코딩된 한글", "/wiki/cs/%EC%9A%B4%EC%98%81"],
    ["한글 그대로", "/wiki/cs/운영"],
    ["512자", `/${"a".repeat(511)}`],
    ["점 뒤의 빗금 둘(그대로 실으면 이 사이트다)", "/.//evil.example"],
    // 푼 뒤에 다시 풀지 않는다 — 브라우저에게는 이 사이트의 경로다
    ["경로 안의 인코딩된 빗금", "/%2F%2Fevil.example"],
  ])("그대로: %s", (_label, path) => {
    expect(safeReturnPath(path)).toBe(path);
    expect(new URL(path, "https://site.example").origin).toBe("https://site.example");
  });

  it.each([
    ["절대 주소", "https://evil.example"],
    ["프로토콜 없는 주소", "//evil.example"],
    ["빗금 셋", "///evil.example"],
    ["역빗금", "/\\evil.example"],
    ["역빗금 둘", "\\\\evil.example"],
    ["인코딩된 채 온 빗금 둘", "%2F%2Fevil.example"],
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,x"],
    ["빗금 없는 경로", "learn"],
    ["앞의 공백", " /learn"],
    ["탭이 낀 빗금 둘", "/\t/evil.example"],
    ["줄바꿈이 낀 빗금 둘", "/\n/evil.example"],
    ["머리글 나누기", "/learn\r\nSet-Cookie: a=b"],
    ["NUL", "/learn\u0000"],
    ["DEL", "/learn\u007f"],
    ["C1 제어 문자", "/learn\u0085"],
    ["짝이 없는 서로게이트", "/learn\ud800"],
    ["513자", `/${"a".repeat(512)}`],
    ["빈 글", ""],
    ["null", null],
    ["없음", undefined],
    ["글자열이 아님", ["/learn"]],
  ])("첫 화면으로: %s", (_label, candidate) => {
    expect(safeReturnPath(candidate)).toBe("/");
  });
});

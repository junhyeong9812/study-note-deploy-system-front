/** 테스트 전용 — 돌아갈 경로의 표. 함수의 테스트와 라우트를 거친 테스트가 같은 입력을 쓴다.
 * 규칙(설계 I11): `/` 로 시작 · `//` · `/\` 로 시작하지 않음 · 제어 문자 없음 · 512자 이하, 아니면 `/`. */
export const SITE_ORIGIN = "https://site.example";

type PathCase = [label: string, path: string];

/** 규칙에 어긋나 `/` 가 되어야 하는 것 */
export const REJECTED_RETURN_PATHS: PathCase[] = [
  ["빗금 둘", "//evil.example"],
  ["빗금 둘 뒤에 이 사이트의 이름을 사용자로", "//site.example@evil.example/"],
  ["빗금 뒤 역빗금", "/\\evil.example"],
  ["빗금 뒤 역빗금 둘", "/\\\\evil.example"],
  ["역빗금 둘", "\\\\evil.example"],
  ["역빗금 뒤 빗금", "\\/evil.example"],
  ["절대 주소", "https://evil.example/learn"],
  ["빗금 없는 절대 주소", "https:evil.example"],
  ["javascript:", "javascript:alert(document.cookie)"],
  ["대문자가 섞인 javascript:", "JaVaScRiPt:alert(1)"],
  ["data:", "data:text/html,<script>alert(1)</script>"],
  ["앞의 공백 뒤 빗금 둘", " //evil.example"],
  ["앞의 탭", "\t/learn"],
  ["앞의 줄바꿈 뒤 빗금 둘", "\n//evil.example"],
  ["빗금 사이의 탭", "/\t/evil.example"],
  ["빗금 사이의 줄바꿈", "/\n/evil.example"],
  ["빗금 사이의 복귀 문자", "/\r/evil.example"],
  ["빗금 사이의 탭과 역빗금", "/\t\\evil.example"],
  ["빗금 사이의 NUL", "/\u0000/evil.example"],
  ["끝의 줄바꿈", "/learn\n"],
  ["머리글을 하나 더 만드는 줄바꿈", "/learn\r\nLocation: https://evil.example"],
  ["전각 빗금 둘로 시작", "／／evil.example"],
  ["나눗셈 빗금 둘로 시작", "∕∕evil.example"],
  ["짝이 없는 앞 서로게이트", "/learn\ud800"],
  ["짝이 없는 뒤 서로게이트", "/\udc00/evil.example"],
  ["513자", `/${"a".repeat(512)}`],
  ["매우 긴 값", `/${"a".repeat(200_000)}`],
  ["빈 값", ""],
];

/** 규칙에 맞아 글자 그대로 받는 것 — 바깥처럼 보여도 브라우저에게는 이 사이트의 경로다 */
export const ACCEPTED_RETURN_PATHS: PathCase[] = [
  ["첫 화면", "/"],
  ["학습 경로", "/learn"],
  ["한글 경로", "/wiki/한글"],
  ["질의와 해시", "/wiki/cs/os?tab=quiz&x=1#s-a1b2c3d4"],
  ["한글 질의와 해시", "/search?q=운영체제#결과"],
  ["512자", `/${"a".repeat(511)}`],
  ["인코딩된 줄바꿈", "/learn%0aSet-Cookie:%20a=b"],
  ["빗금 사이의 인코딩된 줄바꿈", "/%0a/evil.example"],
  ["인코딩된 빗금 둘", "/%2f%2fevil.example"],
  ["인코딩된 역빗금", "/%5cevil.example"],
  ["골뱅이", "/@evil.example"],
  ["점 뒤의 빗금 둘", "/.//evil.example"],
  ["점 둘 뒤의 빗금 둘", "/..//evil.example"],
  ["빗금 뒤 전각 빗금", "/／evil.example"],
  ["빗금 뒤 나눗셈 빗금", "/∕evil.example"],
];

/** 설계가 받는지 · 어떻게 실을지 말하지 않은 것 — 이 사이트를 벗어나지 않는 것만 본다 */
export const HARMLESS_RETURN_PATHS: PathCase[] = [
  ["경로 안의 역빗금", "/.\\/evil.example"],
  ["끝의 공백", "/learn "],
  ["빗금 사이의 공백", "/ /evil.example"],
  ["줄 가름 문자", "/\u2028/evil.example"],
  ["너비 없는 공백", "/\u200b/evil.example"],
];

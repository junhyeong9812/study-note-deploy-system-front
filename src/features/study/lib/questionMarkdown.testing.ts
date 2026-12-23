/** 테스트 전용 — 마크다운이 든 질문 글과 그것이 그려졌는지 보는 확인. 오늘의 복습(`/review`)과 단계 학습(`/study/<주제>`)이 함께 쓴다.
 *  질문 글의 꼴은 backend 의 `QuizSplitter` 가 주는 것과 같다 — 번호 줄부터 다음 질문 앞까지(코드 울타리 · 작은 물음의 목록이 함께 든다). */
import { expect } from "vitest";

/** 울타리 안의 코드 — 들여쓰기(4칸 · 8칸)와 빈 줄이 있다 */
export const QUESTION_CODE = [
  "public int read() {", "    if (ready) {", "        return 1;", "    }", "", "    return 0;", "}",
].join("\n");

export const CODE_QUESTION = [
  "1. 코드질문표지: 다음 **준비 검사**에서 `ready` 가 거짓이면?", "", "```java", QUESTION_CODE, "```", "",
  "- 작은물음표지가: `return` 은 어디인가?", "- 작은물음표지나: 돌려주는 값은?",
].join("\n");

/** 같은 주제의 정리 글로 가는 상대 링크가 든 질문 */
export const LINK_QUESTION = "1. 링크질문표지: [정리 글](2-summary.md)의 두 모드는?";

/** 날 HTML · javascript: 링크가 든 질문 — 줄 안과 블록 둘 다 */
export const HTML_QUESTION = [
  "1. 날글표지: <img src=\"missing.png\" onerror=\"window.hacked = true\"> 는 무엇을 하는가? [누르기](javascript:window.hacked=true)", "",
  "<script>window.hacked = true</script>", "", "<iframe src=\"https://example.com\"></iframe>",
].join("\n");

/** 코드 블록이 `<pre><code>` 하나로 그려지고 그 안의 줄바꿈 · 들여쓰기가 글 그대로다 */
export function expectCodeBlock(scope: HTMLElement) {
  expect(scope.textContent, "빈 화면에서 거저 통과하지 않게 — 질문이 먼저 있어야 한다").toContain("코드질문표지");
  const blocks = Array.from(scope.querySelectorAll("pre > code"));
  expect(blocks, "질문의 코드 블록이 <pre><code> 로 그려지지 않았다").toHaveLength(1);
  expect(blocks[0].textContent!.replace(/\n$/, "")).toBe(QUESTION_CODE);
  expect(scope.textContent, "울타리 글자가 화면에 남았다").not.toContain("```");
  expect(blocks[0].closest("p"), "<p> 안의 <pre> 는 틀린 HTML 이다 — 서버의 HTML 과 브라우저의 DOM 이 어긋난다").toBeNull();
}

/** 인라인 코드 · 굵은 글씨 · 목록이 요소로 그려진다 */
export function expectInlineAndList(scope: HTMLElement) {
  const textsOf = (selector: string) => Array.from(scope.querySelectorAll(selector)).map((element) => element.textContent);
  expect(textsOf("strong"), "굵은 글씨가 <strong> 으로 그려지지 않았다").toContain("준비 검사");
  expect(textsOf(":not(pre) > code"), "인라인 코드가 <code> 로 그려지지 않았다").toEqual(["ready", "return"]);
  expect(textsOf("ul > li")).toEqual(["작은물음표지가: return 은 어디인가?", "작은물음표지나: 돌려주는 값은?"]);
}

/** 한 줄 질문(읽기 전 질문 · 연결 물음)의 인라인 코드가 그려지고 백틱이 남지 않는다 */
export function expectInlineCode(scope: HTMLElement, code: string) {
  expect(Array.from(scope.querySelectorAll("code")).map((element) => element.textContent), "인라인 코드가 <code> 로 그려지지 않았다").toEqual([code]);
  expect(scope.textContent).not.toContain("`");
}

/** 질문의 상대 링크가 그 주제의 글로 풀리고 새 탭에서 열린다 — 지금 탭에서 열면 쓰던 답이 사라진다 */
export function expectTopicLink(scope: HTMLElement, topic: string) {
  const links = Array.from(scope.querySelectorAll("a")).filter((link) => link.textContent === "정리 글");
  expect(links.map((link) => link.getAttribute("href")), "질문의 링크가 그 주제의 글로 풀리지 않았다").toEqual([`/wiki/${topic}/2-summary`]);
  expect(links.map((link) => [link.getAttribute("target"), link.getAttribute("rel")]), "질문의 링크가 새 탭에서 열리지 않는다")
    .toEqual([["_blank", "noopener noreferrer"]]);
}

/** 질문 글의 날 HTML 이 요소로 그려지지 않고, javascript: 링크는 글자만 남는다 */
export function expectNoRawHtml(scope: HTMLElement) {
  expect(scope.textContent, "빈 화면에서 거저 통과하지 않게 — 질문이 먼저 있어야 한다").toContain("날글표지");
  expect(scope.querySelectorAll("script, img, iframe, [onerror]")).toHaveLength(0);
  expect(scope.textContent, "링크의 글자까지 사라졌다").toContain("누르기");
  expect(Array.from(scope.querySelectorAll("a")).filter((link) => link.textContent === "누르기")).toEqual([]);
}

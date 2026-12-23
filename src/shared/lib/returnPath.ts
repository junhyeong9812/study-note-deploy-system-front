/** 로그인 뒤 돌아갈 주소 — 이 사이트의 상대 경로만 받는다(열린 리다이렉트를 막는다). backend 의 `ReturnPath` 와 같은 규칙 */
const HOME_PATH = "/";
const RETURN_PATH_MAX_CHARS = 512;
/** 제어 문자(브라우저는 주소의 탭 · 줄바꿈을 지우고 읽어 `/<탭>/evil` 이 `//evil` 이 된다) · 짝이 없는 서로게이트(주소로 적을 수 없다) */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Surrogate}]/u;

/** `/` 로 시작하고 `//` · `/\` 로 시작하지 않으며 제어 문자가 없고 512자 이하인 글자열이면 그대로, 아니면 첫 화면 `/`.
 *  쓰는 쪽은 검사한 글자를 그대로 싣는다 · 다시 조립하지 않는다 — `/.//evil.example` 은 그대로면 이 사이트의 경로지만
 *  `new URL(…).pathname` 만 뽑으면 `//evil.example`(다른 사이트)이 된다 */
export function safeReturnPath(candidate: unknown): string {
  const local = typeof candidate === "string" && candidate.length <= RETURN_PATH_MAX_CHARS
    && /^\/(?![/\\])/.test(candidate) && !UNSAFE_CHARACTERS.test(candidate);
  return local ? candidate : HOME_PATH;
}

/** 방문자 주소 머리글 — front 의 스트림 중계(`relayStreamToBackend` — 채팅 `/api/chat` · 채점 의견 `/api/quiz/opinions`)와
 *  GitHub 로그인의 콜백(`/api/account/github/callback` — backend 의 로그인 속도 제한이 이 주소마다 센다)만 backend 에 싣는다.
 *  값은 방문 기록과 같은 규칙으로 뽑은 주소(`visitorAddress`)다 — 브라우저가 보낸 같은 이름의 머리글은 옮기지 않는다.
 *  다른 중계(escalate · history · `relayToBackend`)에는 싣지 않는다. */
export const VISITOR_ADDRESS_HEADER = "X-Visitor-Address";

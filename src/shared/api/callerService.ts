/** 호출자 머리글 — front(서버 쪽)가 우리 서비스(backend · ci-cd 마스터 · alert)를 부를 때 자기 이름을 싣는다(통신 규약 §2.2).
 *  값은 코드의 상수다 — 설정(`SERVER_NAME` 등)이나 들어온 요청의 `X-Caller-Service` 에서 읽지 않는다. 받는 쪽 nginx 가 접속 기록의 부른 쪽으로만 쓴다(인증이 아니다). */
export const CALLER_SERVICE_HEADER = "X-Caller-Service";
export const CALLER_SERVICE = "front";

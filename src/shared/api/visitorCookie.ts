/** 방문자 쿠키(`study_visitor` — backend 가 발급하고 front 는 읽기만)를 서버 컴포넌트에서 읽는 한 곳 — 서버 전용. 클라이언트 컴포넌트에서 가져오지 않는다.
 *  학습 경로의 진행처럼 방문자마다 다른 답을 서버가 그릴 때 backend 호출에 이 쿠키 하나만 싣는다(다른 쿠키는 넘기지 않는다). */
import { cookies } from "next/headers";

const VISITOR_COOKIE_NAME = "study_visitor";
/** backend 가 발급하는 값의 꼴 — cookies() 는 값을 풀어 주므로(`%3B` → `;`) 꼴이 틀린 값은 다른 쿠키를 끼워 넣을 수 있다 */
const VISITOR_COOKIE_VALUE = /^[A-Za-z0-9_-]{1,128}$/;

/** `study_visitor=<값>` — 쿠키가 없거나 값의 꼴이 틀리거나 요청 밖(cookies() 가 던짐)이면 undefined(쿠키 없이 부른다) */
export async function serverVisitorCookie(): Promise<string | undefined> {
  try {
    const visitor = (await cookies()).get(VISITOR_COOKIE_NAME);
    return visitor !== undefined && VISITOR_COOKIE_VALUE.test(visitor.value) ? `${VISITOR_COOKIE_NAME}=${visitor.value}` : undefined;
  } catch {
    return undefined;
  }
}

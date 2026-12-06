/** 스트림 중계 — 채팅(`/api/chat`)과 채점 의견(`/api/quiz/opinions`)이 함께 쓰는 문. backend 의 SSE 를 모으지 않고 오는 대로 흘린다. */
import { copySetCookies } from "@/shared/api/backendRelay";
import { incomingRequestId } from "@/shared/api/requestId";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { VISITOR_ADDRESS_HEADER } from "@/shared/api/visitorAddressHeader";
import { visitorAddress } from "@/features/visit/lib/visitRecordingSettings";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
const STREAM_TIMEOUT_MS = 180_000;

/**
 * 요청을 backend 의 고정 경로 `backendPath` 로 옮기고 응답의 몸을 그대로 흘린다(쿠키 양방향 전달이 핵심: 세션 · 방문자는 backend 가 발급).
 * 형식(SSE·text)은 Accept 로 backend 가 정한다. backend 에 닿지 못하면 fetch 의 거절을 그대로 던진다 — 어떻게 답할지는 부르는 경로가 정한다.
 */
export async function relayStreamToBackend(request: Request, backendPath: string): Promise<Response> {
  // 방문자 주소 — 방문 기록과 같은 규칙으로 뽑은 것만 싣는다(브라우저가 보낸 같은 이름의 머리글은 옮기지 않는다). 로그에 남기지 않는다
  const address = visitorAddress(request.headers.get("x-forwarded-for"));
  const upstream = await fetch(`${BACKEND_URL}${backendPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: request.headers.get("accept") ?? "*/*",
      cookie: request.headers.get("cookie") ?? "",
      "X-Request-Id": incomingRequestId(request.headers),
      [CALLER_SERVICE_HEADER]: CALLER_SERVICE,
      ...(address === null ? {} : { [VISITOR_ADDRESS_HEADER]: address }),
    },
    body: await request.text(),
    // 브라우저가 떠나면 backend 연결도 끊는다 — 대기 자리를 붙잡아 두지 않게
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(STREAM_TIMEOUT_MS)]),
  });
  const headers = new Headers({
    "Content-Type": upstream.headers.get("content-type") ?? "text/plain; charset=utf-8",
    "Cache-Control": "no-store, no-transform",   // no-transform — 중간에서 압축하며 모아두지 않게
    "X-Accel-Buffering": "no",                 // 엣지 nginx가 이벤트를 모아두지 않게
  });
  copySetCookies(upstream.headers, headers);   // 쿠키가 둘이면 둘 — 하나로 합치지 않는다
  return new Response(upstream.body, { status: upstream.status, headers });
}

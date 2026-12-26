import type { NextRequest } from "next/server";
import { copySetCookies } from "@/shared/api/backendRelay";
import { CALLER_SERVICE, CALLER_SERVICE_HEADER } from "@/shared/api/callerService";
import { incomingRequestId } from "@/shared/api/requestId";
import { VISITOR_ADDRESS_HEADER } from "@/shared/api/visitorAddressHeader";
import { log } from "@/shared/lib/logger";
import { safeReturnPath } from "@/shared/lib/returnPath";
import { visitorAddress } from "@/features/visit/lib/visitRecordingSettings";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8090";
/** backend 가 GitHub 을 두 번 부르고 기록을 합치는 동안을 기다린다 — 공통 중계의 10초로는 합친 뒤에 끊겨 쿠키를 받지 못할 수 있다 */
const CALLBACK_TIMEOUT_MS = 30_000;
/** GitHub 이 붙여 보내는 질의 가운데 backend 로 옮기는 것 */
const CALLBACK_PARAMETERS = ["code", "state", "error"];
/** 결과 쪽 주소에 실어도 되는 낱말 — backend 의 `result` 가운데 `ok` 가 아닌 것 */
const RESULT_REASONS = [
  "denied", "state_mismatch", "state_expired", "state_reused", "invalid_request", "code_rejected",
  "github_unavailable", "pending", "closed", "not_allowed", "storage_unavailable", "busy", "login_unavailable",
];

/** 결과에 맞는 이 사이트의 경로 — `ok` 면 돌아갈 경로(여기서 다시 검사한다), 아니면 결과 쪽 */
function landingPath(result: unknown, returnTo: unknown): string {
  // 검사한 글자를 그대로 싣는다 · URL 로 풀어 다시 조립하지 않는다(`/.//evil.example` 의 pathname 은 `//evil.example` 이다).
  // Location 에는 ASCII 만 — 이미 인코딩된 글자(%XX)는 두 번 인코딩하지 않는다
  if (result === "ok") return encodeURI(safeReturnPath(returnTo)).replaceAll("%25", "%");
  const reason = typeof result === "string" && RESULT_REASONS.includes(result) ? result : "unknown";
  return `/account/login-result?reason=${reason}`;
}

/** 303 — 주소창의 `code` · `state` 가 다음 쪽에 리퍼러로 넘어가지 않게 한다 */
function redirectTo(path: string, setCookieSource: Headers = new Headers()): Response {
  const headers = new Headers({ location: path, "cache-control": "private, no-store", "referrer-policy": "no-referrer" });
  copySetCookies(setCookieSource, headers);
  return new Response(null, { status: 303, headers });
}

/** GitHub 에서 돌아오는 곳 — backend 에 마무리를 맡기고 결과에 맞는 쪽으로 보낸다. backend 의 `Set-Cookie`(세션 · 로그인 쿠키의 만료)는 그대로 옮긴다.
 *  답을 읽지 못하면(닿지 못함 · 기한 초과 · 봉투가 아닌 답) 로그인이 끝났는지 알 수 없다 — `backend_unreachable` 로.
 *  `code` · `state` · 쿠키 · 방문자 주소는 로그에 남기지 않는다(예외도 이름만) */
export async function GET(request: NextRequest): Promise<Response> {
  const requestId = incomingRequestId(request.headers);
  const query = new URLSearchParams();
  for (const name of CALLBACK_PARAMETERS) {
    const value = request.nextUrl.searchParams.get(name);
    if (value !== null) query.set(name, value);
  }
  const headers = new Headers({ "X-Request-Id": requestId, [CALLER_SERVICE_HEADER]: CALLER_SERVICE });
  const cookie = request.headers.get("cookie");
  if (cookie !== null) headers.set("cookie", cookie);
  // 방문자 주소 — 채팅 중계와 같은 규칙으로 뽑은 것만(브라우저가 보낸 같은 이름의 머리글은 옮기지 않는다)
  const address = visitorAddress(request.headers.get("x-forwarded-for"));
  if (address !== null) headers.set(VISITOR_ADDRESS_HEADER, address);

  try {
    const upstream = await fetch(`${BACKEND_URL}/api/account/login/callback?${query}`, {
      headers, cache: "no-store", signal: AbortSignal.timeout(CALLBACK_TIMEOUT_MS),
    });
    const envelope = await upstream.json() as { success?: unknown; data?: { result?: unknown; return_to?: unknown } } | null;
    if (upstream.status === 200 && envelope?.success === true) {
      return redirectTo(landingPath(envelope.data?.result, envelope.data?.return_to), upstream.headers);
    }
    await log(requestId, `account login callback unreadable status=${upstream.status}`, "warning");
  } catch (error) {
    await log(requestId, `account login callback unreachable: ${error instanceof Error ? error.name : "unknown"}`, "warning");
  }
  return redirectTo("/account/login-result?reason=backend_unreachable");
}

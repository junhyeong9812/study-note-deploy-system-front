import type { NextRequest } from "next/server";
import { copySetCookies, relayToBackend } from "@/shared/api/backendRelay";

/** 브라우저를 보내는 바깥 주소는 이것 하나 — backend 의 답이 다른 곳을 가리키면 보내지 않는다 */
const GITHUB_AUTHORIZE_PREFIX = "https://github.com/login/oauth/authorize?";

/** 로그인의 시작 — backend 가 준 GitHub 의 주소로 303 · 로그인 쿠키(`Set-Cookie`)를 옮긴다. 돌아갈 경로(`return_to`)는 backend 가 검사해 쿠키에 담는다.
 *  기능이 꺼졌거나 backend 에 닿지 못하거나 주소가 GitHub 의 것이 아니면 결과 쪽으로 */
export async function GET(request: NextRequest): Promise<Response> {
  const started = await relayToBackend(request, "/api/account/login/start");
  const envelope = await started.json().catch(() => null) as { data?: { authorize_url?: unknown } } | null;
  const authorizeUrl = envelope?.data?.authorize_url;
  const headers = new Headers({ "cache-control": "private, no-store" });
  if (started.status !== 200 || typeof authorizeUrl !== "string" || !authorizeUrl.startsWith(GITHUB_AUTHORIZE_PREFIX)) {
    headers.set("location", "/account/login-result?reason=login_unavailable");
    return new Response(null, { status: 303, headers });
  }
  headers.set("location", authorizeUrl);
  copySetCookies(started.headers, headers);
  return new Response(null, { status: 303, headers });
}

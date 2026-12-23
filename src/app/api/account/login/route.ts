import type { NextRequest } from "next/server";
import { copySetCookies, relayToBackend } from "@/shared/api/backendRelay";

/** 브라우저를 보내는 바깥 주소는 이것 하나 — backend 의 답이 다른 곳을 가리키면 보내지 않는다 */
const GITHUB_AUTHORIZE_PREFIX = "https://github.com/login/oauth/authorize?";

/** 결과 쪽으로 — 최상위 이동이라 사람이 보는 화면이다. 날 JSON 대신 고정 문구와 "다시 로그인"을 보인다 */
function toResultPage(reason: string): Response {
  return new Response(null, { status: 303, headers: { location: `/account/login-result?reason=${reason}`, "cache-control": "private, no-store" } });
}

/** 로그인의 시작 — backend 가 준 GitHub 의 주소로 303 · 로그인 쿠키(`Set-Cookie`)를 옮긴다. 돌아갈 경로(`return_to`)는 backend 가 검사해 쿠키에 담는다.
 *  다른 사이트의 쪽이 연 것은 backend 에 보내지 않는다 — 앱을 이미 허락한 사람은 화면 없이 로그인되고, 누르지 않은 기록 합치기(되돌릴 수 없다)가 돈다.
 *  같은 상위 도메인(`same-site`) · 주소창과 북마크(`none`) · 머리글이 없는 옛 브라우저는 받는다. 기능이 꺼졌거나 backend 에 닿지 못하거나 주소가 GitHub 의 것이 아니면 결과 쪽으로 */
export async function GET(request: NextRequest): Promise<Response> {
  if (request.headers.get("sec-fetch-site") === "cross-site") return toResultPage("invalid_request");
  const started = await relayToBackend(request, "/api/account/login/start");
  const envelope = await started.json().catch(() => null) as { data?: { authorize_url?: unknown } } | null;
  const authorizeUrl = envelope?.data?.authorize_url;
  if (started.status !== 200 || typeof authorizeUrl !== "string" || !authorizeUrl.startsWith(GITHUB_AUTHORIZE_PREFIX)) {
    return toResultPage("login_unavailable");
  }
  const headers = new Headers({ location: authorizeUrl, "cache-control": "private, no-store" });
  copySetCookies(started.headers, headers);
  return new Response(null, { status: 303, headers });
}

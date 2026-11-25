import type { NextRequest } from "next/server";
import Redis from "ioredis";
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { newRequestId } from "@/shared/api/backend";
import { log } from "@/shared/lib/logger";
import { createVisitRateLimiter } from "@/features/visit/lib/visitRateLimit";
import { visitScreenOf, type VisitScreen } from "@/features/visit/lib/visitScreen";

/*
 * 방문 한 줄 — 브라우저가 화면을 볼 때 부르는 공개 경로. Redis 스트림(관측 서버가 모은다)에 항목 하나를 넣는다.
 * 어떤 경우든 같은 응답(204 · 빈 본문 · no-store)이고, 기록은 응답을 기다리게 하지 않는다.
 * 주소 원문 · 경로 · User-Agent · 소금 · 쿠키 · Redis 의 오류 글은 로그 · 응답에 싣지 않는다(실패는 종류와 수만).
 */

const VISITS_REDIS_URL = process.env.VISITS_REDIS_URL ?? "";
const VISITS_STREAM = process.env.VISITS_STREAM || "visits";
const STREAM_MAXLEN = 50_000;
const REDIS_TIMEOUT_MS = 500;
const ACCEPTED_MEDIA_TYPES = new Set(["text/plain", "application/json"]);
const BODY_LIMIT_BYTES = 4096;
const BODY_READ_TIMEOUT_MS = 1000;
const PATH_LIMIT = 512;
const REFERRER_HOST_LIMIT = 253;
const ADDRESS_LIMIT = 45;
const FAILURE_LOG_INTERVAL_MS = 60_000;
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RECORDING_OFF_NOTICE = "visit recording off: VISITS_TRUSTED_PROXIES is empty";

/** 주소 글자 — IPv4 · IPv6(존 ID · 대괄호 · 포트 없음) */
function isAddress(text: string): boolean {
  return text.length <= ADDRESS_LIMIT && !text.includes("%") && isIP(text) !== 0;
}

/** 엣지의 주소 — 주소 꼴이 아닌 값(오타)은 버린다. 비면 기록을 끈다(엣지의 주소 하나로 모든 방문자를 세지 않게) */
const TRUSTED_PROXIES = new Set((process.env.VISITS_TRUSTED_PROXIES ?? "").split(",").map((entry) => entry.trim()).filter(isAddress));

const rateLimiter = createVisitRateLimiter({ limit: 30, windowMs: 60_000, maxTracked: 10_000 });
let recordingOffNoticed = false;
let visitsRedis: Redis | null = null;

type VisitDevice = "desktop" | "mobile" | "bot";
type FailureKind = "salt_unavailable" | "stream_write_failed";

interface Visit {
  path: string;
  screen: VisitScreen;
  referrerHost: string | null;
  device: VisitDevice;
  address: string;
}

function quietAccept(): Response {
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

function quietLog(message: string): void {
  log(newRequestId(), message, "warning").catch(() => undefined);
}

function recordingEnabled(): boolean {
  if (!VISITS_REDIS_URL) return false;
  if (TRUSTED_PROXIES.size > 0) return true;
  if (!recordingOffNoticed) {
    recordingOffNoticed = true;
    quietLog(RECORDING_OFF_NOTICE);
  }
  return false;
}

/** `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시를 건너뛴 첫 칸 — 그 칸이 주소 꼴이 아니면 null(그 앞 칸은 방문자가 꾸밀 수 있다) */
function visitorAddress(forwardedFor: string | null): string | null {
  if (forwardedFor === null) return null;
  const hops = forwardedFor.split(",").map((hop) => hop.trim());
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    if (TRUSTED_PROXIES.has(hops[index])) continue;
    return isAddress(hops[index]) ? hops[index] : null;
  }
  return null;
}

const BOT_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|preview|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|undici|libwww|httpclient|scrapy|facebookexternalhit/i;
const MOBILE_AGENT = /mobi|android|iphone|ipad|ipod/i;

/** User-Agent 를 갈래 셋으로 줄인다 — 원문은 어디에도 싣지 않는다 */
function deviceOf(userAgent: string | null): VisitDevice {
  if (!userAgent || !userAgent.startsWith("Mozilla/") || BOT_AGENT.test(userAgent)) return "bot";
  return MOBILE_AGENT.test(userAgent) ? "mobile" : "desktop";
}

/** 풀어 낸 경로에 있으면 버리는 글자 — 제어(Cc) · 서식(Cf) · 짝 잃은 대리(Cs) · 빈칸이 아닌 공백 · 역빗금 · 풀어서 나온 `?` `#` `;` */
const FORBIDDEN_IN_PATH = /[\p{Cc}\p{Cf}\p{Cs}\\?#;]|[^\S ]/u;

/**
 * 싣는 경로 — `?` · `#` · `;` 에서 자르고, 한 번 풀고, 꼴(빗금으로 시작 · 빈 · 점 마디 없음)과 사이트의 화면을 본 뒤,
 * `%` 는 `%25` · 빈칸은 `%20` 으로만 다시 쓴다(관측 서버는 빈칸이 든 경로를 버린다). 다시 쓴 뒤 512자(UTF-16)까지.
 */
function storedPath(received: string): { path: string; screen: VisitScreen } | null {
  const cut = received.search(/[?#;]/);
  let decoded: string;
  try {
    decoded = decodeURIComponent(cut < 0 ? received : received.slice(0, cut));
  } catch {
    return null;
  }
  if (FORBIDDEN_IN_PATH.test(decoded)) return null;
  const segments = decoded.split("/");
  if (segments[0] !== "") return null;
  if (decoded !== "/" && segments.slice(1).some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  const screen = visitScreenOf(decoded);
  if (screen === null) return null;
  const path = decoded.replace(/%/g, "%25").replace(/ /g, "%20");
  return path.length <= PATH_LIMIT ? { path, screen } : null;
}

const HOST_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/** 들어온 곳 — 호스트 이름 꼴(ASCII)일 때만 소문자로. 아니면 그 칸만 뺀다 */
function storedReferrerHost(received: unknown): string | null {
  if (typeof received !== "string" || received.length > REFERRER_HOST_LIMIT || !HOST_NAME.test(received)) return null;
  return received.toLowerCase();
}

/** 본문을 상한까지만, 기한 안에서만 읽는다 — 넘거나 늦으면 거기서 끊고 null */
async function readBodyText(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timed_out">((resolve) => { timer = setTimeout(() => resolve("timed_out"), BODY_READ_TIMEOUT_MS); });
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), timedOut]);
      if (chunk === "timed_out") break;
      if (chunk.done) return Buffer.concat(chunks).toString("utf8");
      receivedBytes += chunk.value.byteLength;
      if (receivedBytes > BODY_LIMIT_BYTES) break;
      chunks.push(chunk.value);
    }
  } catch {
    // 본문을 받다 끊겼다 — 버린다
  } finally {
    clearTimeout(timer);
  }
  reader.cancel().catch(() => undefined);
  return null;
}

function visitFrom(bodyText: string, address: string, userAgent: string | null): Visit | null {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { path: receivedPath, referrer_host: receivedReferrerHost } = body as Record<string, unknown>;
  if (typeof receivedPath !== "string") return null;
  const stored = storedPath(receivedPath);
  if (stored === null) return null;
  return { ...stored, referrerHost: storedReferrerHost(receivedReferrerHost), device: deviceOf(userAgent), address };
}

async function acceptVisit(request: NextRequest): Promise<void> {
  if (!recordingEnabled()) return;
  const mediaType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ACCEPTED_MEDIA_TYPES.has(mediaType)) return;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") return;
  const address = visitorAddress(request.headers.get("x-forwarded-for"));
  if (address === null) return;
  if (Number(request.headers.get("content-length")) > BODY_LIMIT_BYTES || request.body === null) return;
  if (!rateLimiter.allow(address, Date.now())) return;
  const bodyText = await readBodyText(request.body);
  if (bodyText === null) return;
  const visit = visitFrom(bodyText, address, request.headers.get("user-agent"));
  if (visit === null) return;
  void recordVisit(visit, Date.now()).catch(() => undefined);
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    await acceptVisit(request);
  } catch {
    // 방문 기록은 화면을 막지 않는다 — 어떤 경우든 같은 응답
  }
  return quietAccept();
}

// ---- 기록(응답 뒤) — 던지지 않는다 ----

function redisClient(): Redis {
  if (visitsRedis === null) {
    visitsRedis = new Redis(VISITS_REDIS_URL, {
      connectTimeout: REDIS_TIMEOUT_MS, commandTimeout: REDIS_TIMEOUT_MS, maxRetriesPerRequest: 0,
    });
    visitsRedis.on("error", () => undefined);   // 오류 글에는 주소가 실릴 수 있다 — 찍지 않는다(실패는 명령마다 센다)
  }
  return visitsRedis;
}

/** 그날(서울)의 소금 — 없으면 만들어 다음 서울 자정에 만료되게 둔다(`PX` — `PXAT` 은 Redis 6.2 미만에서 오류). 두 자리가 함께 만들어도 먼저 놓인 값 하나로 모인다 */
async function daySalt(client: Redis, nowMs: number): Promise<string | null> {
  const seoulDayStartMs = Math.floor((nowMs + SEOUL_OFFSET_MS) / DAY_MS) * DAY_MS - SEOUL_OFFSET_MS;
  const key = `visits:salt:${new Date(seoulDayStartMs + SEOUL_OFFSET_MS).toISOString().slice(0, 10)}`;
  const candidate = randomBytes(16).toString("hex");
  const created = await client.set(key, candidate, "PX", seoulDayStartMs + DAY_MS - nowMs, "NX");
  if (created === "OK") return candidate;
  const stored = await client.get(key);
  return stored !== null && /^[0-9a-f]{32,}$/.test(stored) ? stored : null;
}

const failures = new Map<FailureKind, { unreported: number; lastLoggedAtMs: number }>();

/** 실패는 종류와 수만 — 종류마다 60초에 한 줄, 줄은 지난 줄 뒤로 센 수를 싣는다 */
function noteFailure(kind: FailureKind): void {
  const nowMs = Date.now();
  const state = failures.get(kind) ?? { unreported: 0, lastLoggedAtMs: Number.NEGATIVE_INFINITY };
  failures.set(kind, state);
  state.unreported += 1;
  if (nowMs - state.lastLoggedAtMs < FAILURE_LOG_INTERVAL_MS) return;
  quietLog(`visit record failed: ${kind} n=${state.unreported}`);
  state.unreported = 0;
  state.lastLoggedAtMs = nowMs;
}

async function recordVisit(visit: Visit, nowMs: number): Promise<void> {
  let client: Redis | null = null;
  let salt: string | null = null;
  try {
    client = redisClient();
    salt = await daySalt(client, nowMs);
  } catch {
    // 클라이언트를 만들지 못했거나 소금 명령이 실패했다 — 아래에서 센다
  }
  if (client === null || salt === null) {
    noteFailure("salt_unavailable");
    return;
  }
  const visitor = createHash("sha256").update(`${salt}|${visit.address}|${visit.device}`, "utf8").digest("hex");
  const referrerFields = visit.referrerHost === null ? [] : ["referrer_host", visit.referrerHost];
  try {
    await client.xadd(
      VISITS_STREAM, "MAXLEN", "~", STREAM_MAXLEN, "*",
      "v", "1", "path", visit.path, "screen", visit.screen, ...referrerFields,
      "device", visit.device, "visitor", visitor, "ip", visit.address,
    );
  } catch {
    noteFailure("stream_write_failed");
  }
}

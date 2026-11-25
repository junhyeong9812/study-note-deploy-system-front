import type { NextRequest } from "next/server";
import Redis from "ioredis";
import { createHash, randomBytes } from "node:crypto";
import { BlockList, isIP } from "node:net";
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
const REDIS_URL_OFF_NOTICE = "visit recording off: VISITS_REDIS_URL is empty";
const TRUSTED_PROXIES_OFF_NOTICE = "visit recording off: VISITS_TRUSTED_PROXIES is empty";

/** 주소 글자 — IPv4 · IPv6(존 ID · 대괄호 · 포트 없음) */
function isAddress(text: string): boolean {
  return text.length <= ADDRESS_LIMIT && !text.includes("%") && isIP(text) !== 0;
}

function addressFamily(address: string): "ipv4" | "ipv6" {
  return isIP(address) === 4 ? "ipv4" : "ipv6";
}

/** 믿는 프록시 항목 하나 — 주소 또는 `주소/자릿수`(1 이상 · 앞에 0 없음 · v4 ≤ 32 · v6 ≤ 128). 꼴이 틀리면 false(`addSubnet` 은 범위 밖에서 던지므로 먼저 거른다) */
function addTrustedEntry(list: BlockList, entry: string): boolean {
  const parts = entry.split("/");
  if (parts.length > 2 || !isAddress(parts[0])) return false;
  const family = addressFamily(parts[0]);
  if (parts.length === 1) {
    list.addAddress(parts[0], family);
    return true;
  }
  if (!/^[1-9][0-9]{0,2}$/.test(parts[1])) return false;   // 0 · 앞에 0 이 붙은 자릿수는 틀린 항목(/0 은 모든 주소를 믿는다)
  const prefix = Number(parts[1]);
  if (prefix > (family === "ipv4" ? 32 : 128)) return false;
  list.addSubnet(parts[0], prefix, family);
  return true;
}

/**
 * 엣지의 주소 · 대역 — 글자가 아니라 주소로 비교한다(IPv6 의 다른 표기 · `::ffff:` 로 싼 IPv4 도 같은 주소).
 * 꼴이 틀린 항목은 버리고 수만 센다(빈 항목은 세지 않는다). 남은 것이 없으면 기록을 끈다(엣지의 주소 하나로 모든 방문자를 세지 않게).
 */
function parseTrustedProxies(raw: string): { list: BlockList; accepted: number; invalid: number } {
  const list = new BlockList();
  let accepted = 0;
  let invalid = 0;
  for (const entry of raw.split(",").map((part) => part.trim())) {
    if (entry === "") continue;
    if (addTrustedEntry(list, entry)) accepted += 1;
    else invalid += 1;
  }
  return { list, accepted, invalid };
}

const TRUSTED_PROXIES = parseTrustedProxies(process.env.VISITS_TRUSTED_PROXIES ?? "");

const rateLimiter = createVisitRateLimiter({ limit: 30, windowMs: 60_000, maxTracked: 10_000 });
let settingNoticesGiven = false;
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

/** 설정의 알림은 모듈을 평가할 때(빌드도 평가한다)가 아니라 뜬 뒤 첫 요청에서 한 번 — 해당하는 것만 이 차례로 */
function recordingEnabled(): boolean {
  if (!settingNoticesGiven) {
    settingNoticesGiven = true;
    if (!VISITS_REDIS_URL) quietLog(REDIS_URL_OFF_NOTICE);
    if (TRUSTED_PROXIES.invalid > 0) quietLog(`visit trusted proxies ignored: ${TRUSTED_PROXIES.invalid} invalid`);
    if (TRUSTED_PROXIES.accepted === 0) quietLog(TRUSTED_PROXIES_OFF_NOTICE);
  }
  return VISITS_REDIS_URL !== "" && TRUSTED_PROXIES.accepted > 0;
}

/** `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시를 건너뛴 첫 칸(받은 글자 그대로) — 그 칸이 주소 꼴이 아니면 null(그 앞 칸은 방문자가 꾸밀 수 있다) */
function visitorAddress(forwardedFor: string | null): string | null {
  if (forwardedFor === null) return null;
  const hops = forwardedFor.split(",").map((hop) => hop.trim());
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const hop = hops[index];
    if (!isAddress(hop)) return null;
    if (!TRUSTED_PROXIES.list.check(hop, addressFamily(hop))) return hop;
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
/** 풀어 낸 뒤에도 인코딩된 채 남은 `?` `#` `;` — 두 번 인코딩한 구분자 뒤의 검색어가 경로로 남지 않게 */
const ENCODED_SEPARATOR = /%(3f|23|3b)/i;

/**
 * 싣는 경로 — `?` · `#` · `;` 에서 자르고, 한 번 풀고(풀어도 `%3F` · `%23` · `%3B` 가 남으면 버린다), 꼴(빗금으로 시작 · 빈 · 점 마디 없음)과 사이트의 화면을 본 뒤,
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
  if (FORBIDDEN_IN_PATH.test(decoded) || ENCODED_SEPARATOR.test(decoded)) return null;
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

const SALT = /^[0-9a-f]{32,}$/;

/**
 * 그날(서울)의 소금 — 먼저 읽고, 없을 때만 만들어 다음 서울 자정에 만료되게 둔 뒤 다시 읽는다(GET → SET NX → GET).
 * 이미 있으면 쓰지 않는다(Redis 메모리가 차 쓰기가 막혀도 그날의 소금은 얻는다). 만료는 `PX` — `PXAT` 은 Redis 6.2 미만에서 오류.
 * 두 자리가 함께 만들어도 먼저 놓인 값 하나로 모인다.
 */
async function daySalt(client: Redis, nowMs: number): Promise<string | null> {
  const seoulDayStartMs = Math.floor((nowMs + SEOUL_OFFSET_MS) / DAY_MS) * DAY_MS - SEOUL_OFFSET_MS;
  const key = `visits:salt:${new Date(seoulDayStartMs + SEOUL_OFFSET_MS).toISOString().slice(0, 10)}`;
  const existing = await client.get(key);
  if (existing !== null && SALT.test(existing)) return existing;
  // 남은 시간은 SET 을 보내는 지금에서 잰다(GET 을 기다린 사이를 빼고)
  const remainingMs = Math.max(1, seoulDayStartMs + DAY_MS - Date.now());
  await client.set(key, randomBytes(16).toString("hex"), "PX", remainingMs, "NX");
  const stored = await client.get(key);
  return stored !== null && SALT.test(stored) ? stored : null;
}

/** 종류마다 열린 실패 창에 모인 수 — 열쇠가 없으면 창이 닫혀 있다 */
const openFailureWindows = new Map<FailureKind, number>();

function openFailureWindow(kind: FailureKind): void {
  openFailureWindows.set(kind, 0);
  setTimeout(() => closeFailureWindow(kind), FAILURE_LOG_INTERVAL_MS).unref?.();   // 프로세스를 붙잡지 않는다
}

function closeFailureWindow(kind: FailureKind): void {
  const collected = openFailureWindows.get(kind) ?? 0;
  openFailureWindows.delete(kind);
  if (collected === 0) return;
  quietLog(`visit record failed: ${kind} n=${collected}`);
  openFailureWindow(kind);
}

/**
 * 실패는 종류와 수만 — 종류마다 따로. 창이 닫혀 있으면 곧바로 `n=1` 을 내고 60초 창을 연다.
 * 창 안의 실패는 모아 두었다가 창이 끝날 때 모인 수를 한 줄로 내고 창을 다시 연다(모인 것이 없으면 닫는다).
 */
function noteFailure(kind: FailureKind): void {
  const collected = openFailureWindows.get(kind);
  if (collected !== undefined) {
    openFailureWindows.set(kind, collected + 1);
    return;
  }
  quietLog(`visit record failed: ${kind} n=1`);
  openFailureWindow(kind);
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

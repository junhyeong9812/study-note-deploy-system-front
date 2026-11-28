/** 테스트 전용 — 관측 서버(observe)의 방문 항목 파서를 글자 그대로 옮긴 것.
 * 정본: observe `src/main/kotlin/xyz/junproject/observe/visit/VisitEntry.kt` 의 `VisitEntryParser.parse`(V2 — 리뷰 루프 2 반영 뒤, d75b528).
 * front 가 스트림에 넣는 항목이 받는 쪽에서 버려지지 않는지(그리고 받는 쪽이 아무것도 잘라 내지 않는지) 대조하는 데만 쓴다.
 * 옮긴 규칙(검사 순서 그대로): 필수 칸 → 버전 → 경로를 `?` `#` `;` 에서 자름 → 경로 밖 칸의 제어 문자(Cc) → 자른 경로의 Cc · Cf →
 * 길이(경로 512 · 화면 32 · 들어온 곳 253 · 주소 45, UTF-16 단위) → 경로(`/` 로 시작 · `//` 아님 · 빈칸 없음) → 화면 → 들어온 곳 → 기기 → 구분값 → 주소. */

export type ObserveDropReason =
  | "missing_field" | "unsupported_version" | "control_character" | "too_long" | "invalid_path"
  | "invalid_screen" | "invalid_referrer" | "invalid_device" | "invalid_visitor" | "invalid_ip";

export type ObserveParse =
  | { kind: "accepted"; path: string; screen: string; referrerHost: string | null; device: string; visitor: string; ip: string; queryStripped: boolean }
  | { kind: "dropped"; reason: ObserveDropReason };

const REQUIRED_FIELDS = ["v", "path", "screen", "device", "visitor", "ip"];
const CHECKED_FIELDS = ["screen", "referrer_host", "device", "visitor", "ip"];
const SCREEN = /^[a-z][a-z0-9_-]{0,31}$/;
const HOST_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
const VISITOR = /^[0-9a-f]{64}$/;
const IPV4 = /^(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])){3}$/;
const IPV6_GROUP = /^[0-9A-Fa-f]{1,4}$/;
/** Java `Character.isISOControl` (UTF-16 한 단위) */
const ISO_CONTROL = /[\u0000-\u001F\u007F-\u009F]/;
/** 코드 포인트 단위의 Cc · Cf */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;
/** Kotlin `Char.isWhitespace` = Java `Character.isWhitespace || Character.isSpaceChar` */
const KOTLIN_WHITESPACE = /[\p{Zs}\p{Zl}\p{Zp}\t\n\u000B\f\r\u001C-\u001F]/u;

function isIpv6(text: string): boolean {
  const lastColon = text.lastIndexOf(":");
  if (lastColon < 0) return false;
  const tail = text.substring(lastColon + 1);
  let groups: string;
  if (tail.includes(".")) {
    if (!IPV4.test(tail)) return false;
    groups = text.substring(0, lastColon + 1) + "0:0";
  } else groups = text;
  const halves = groups.split("::");
  if (halves.length > 2) return false;
  const count = (part: string): number | null => {
    if (part === "") return 0;
    const list = part.split(":");
    return list.every((group) => IPV6_GROUP.test(group)) ? list.length : null;
  };
  if (halves.length === 1) return count(groups) === 8;
  const left = count(halves[0]);
  const right = count(halves[1]);
  if (left === null || right === null) return false;
  return left + right <= 7;
}

export function parseObserveVisit(fields: Record<string, string>): ObserveParse {
  const dropped = (reason: ObserveDropReason): ObserveParse => ({ kind: "dropped", reason });
  if (REQUIRED_FIELDS.some((name) => !fields[name])) return dropped("missing_field");
  if (fields.v !== "1") return dropped("unsupported_version");
  const receivedPath = fields.path;
  const cut = receivedPath.search(/[?#;]/);
  const path = cut < 0 ? receivedPath : receivedPath.substring(0, cut);
  if (CHECKED_FIELDS.some((name) => fields[name] !== undefined && ISO_CONTROL.test(fields[name]))) return dropped("control_character");
  if (CONTROL_OR_FORMAT.test(path)) return dropped("control_character");
  const screen = fields.screen;
  const referrerHost = fields.referrer_host ? fields.referrer_host : null;
  const ip = fields.ip;
  if (path.length > 512 || screen.length > 32 || (referrerHost?.length ?? 0) > 253 || ip.length > 45) return dropped("too_long");
  if (!path.startsWith("/") || path.startsWith("//") || KOTLIN_WHITESPACE.test(path)) return dropped("invalid_path");
  if (!SCREEN.test(screen)) return dropped("invalid_screen");
  if (referrerHost !== null && !HOST_NAME.test(referrerHost)) return dropped("invalid_referrer");
  if (!["desktop", "mobile", "bot"].includes(fields.device)) return dropped("invalid_device");
  if (!VISITOR.test(fields.visitor)) return dropped("invalid_visitor");
  if (!IPV4.test(ip) && !isIpv6(ip)) return dropped("invalid_ip");
  return { kind: "accepted", path, screen, referrerHost, device: fields.device, visitor: fields.visitor, ip, queryStripped: cut >= 0 };
}

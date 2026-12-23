/** 방문 기록의 설정 — 기록을 받는 경로(`/api/visit`)와 푸터의 고지가 같은 판정을 쓴다(기록하지 않으면서 기록한다고 말하지 않게).
 *  믿는 프록시와 방문자 주소 뽑기는 채팅 중계(`/api/chat`)와 GitHub 로그인의 콜백(`/api/account/github/callback`)도 쓴다 —
 *  콜백에서는 backend 의 로그인 속도 제한의 열쇠라, 믿는 프록시가 비면 모든 콜백이 한 통으로 세어진다.
 *  값은 서버가 뜰 때 한 번 읽는다. */
import { BlockList, isIP } from "node:net";

export const VISITS_REDIS_URL = process.env.VISITS_REDIS_URL ?? "";
const ADDRESS_LIMIT = 45;

/** 주소 글자 — IPv4 · IPv6(존 ID · 대괄호 · 포트 없음) */
export function isAddress(text: string): boolean {
  return text.length <= ADDRESS_LIMIT && !text.includes("%") && isIP(text) !== 0;
}

export function addressFamily(address: string): "ipv4" | "ipv6" {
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

export const TRUSTED_PROXIES = parseTrustedProxies(process.env.VISITS_TRUSTED_PROXIES ?? "");

/**
 * 방문자의 주소 — `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시를 건너뛴 첫 칸(받은 글자 그대로).
 * 그 칸이 주소 꼴이 아니면 null(그 앞 칸은 방문자가 꾸밀 수 있다). 믿는 프록시가 하나도 없으면 null(엣지의 주소를 방문자로 세지 않게).
 * 방문 기록(`/api/visit`)과 채팅 중계(`/api/chat`) · 로그인의 콜백이 같이 쓴다 — 방문 기록의 켬/끔과는 무관하다.
 */
export function visitorAddress(forwardedFor: string | null): string | null {
  if (forwardedFor === null || TRUSTED_PROXIES.accepted === 0) return null;
  const hops = forwardedFor.split(",").map((hop) => hop.trim());
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const hop = hops[index];
    if (!isAddress(hop)) return null;
    if (!TRUSTED_PROXIES.list.check(hop, addressFamily(hop))) return hop;
  }
  return null;
}

/** 이 배포가 방문을 기록하는가 — 방문용 Redis 주소가 있고 믿는 프록시가 하나 이상일 때만 */
export function visitRecordingOn(): boolean {
  return VISITS_REDIS_URL !== "" && TRUSTED_PROXIES.accepted > 0;
}

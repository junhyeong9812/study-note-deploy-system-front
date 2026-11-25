/** 주소마다의 속도 제한 — 뼈대(테스트 설계 단계). 계약은 `visitRateLimit.test.ts` */
export interface VisitRateLimiter {
  /** `address` 의 요청 하나를 지금(`nowMs`) 받아도 되는가 — 받으면 센다 */
  allow(address: string, nowMs: number): boolean;
}

export function createVisitRateLimiter(_options: { limit: number; windowMs: number; maxTracked: number }): VisitRateLimiter {
  throw new Error("not implemented");
}

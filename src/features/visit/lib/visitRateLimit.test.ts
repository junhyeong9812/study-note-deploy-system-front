import { describe, expect, it } from "vitest";
import { createVisitRateLimiter } from "./visitRateLimit";

/** 고정 창 — 주소의 첫 요청에서 창이 열리고, 열린 뒤 `windowMs` 가 지나면(같거나 넘으면) 새 창이다 */
describe("방문의 속도 제한 — 주소마다 창 안의 수", () => {
  it("창 안에서 한도까지는 받고 한도 + 1 번째는 받지 않는다", () => {
    const limiter = createVisitRateLimiter({ limit: 3, windowMs: 1000, maxTracked: 10 });
    expect([0, 10, 20].map((now) => limiter.allow("203.0.113.7", now))).toEqual([true, true, true]);
    expect(limiter.allow("203.0.113.7", 30)).toBe(false);
  });

  it("창이 열린 뒤 windowMs 가 지나기 직전까지는 막고, 지나면 다시 받는다", () => {
    const limiter = createVisitRateLimiter({ limit: 1, windowMs: 1000, maxTracked: 10 });
    expect(limiter.allow("203.0.113.7", 5000)).toBe(true);
    expect(limiter.allow("203.0.113.7", 5999)).toBe(false);
    expect(limiter.allow("203.0.113.7", 6000)).toBe(true);
  });

  it("주소마다 따로 센다 — 한 주소가 막혀도 다른 주소는 받는다", () => {
    const limiter = createVisitRateLimiter({ limit: 1, windowMs: 1000, maxTracked: 10 });
    expect(limiter.allow("203.0.113.7", 0)).toBe(true);
    expect(limiter.allow("203.0.113.7", 1)).toBe(false);
    expect(limiter.allow("2001:db8::7", 1)).toBe(true);
  });

  it("거절한 요청도 창을 늘리지 않는다 — 막힌 동안 계속 불러도 창이 지나면 받는다", () => {
    const limiter = createVisitRateLimiter({ limit: 1, windowMs: 1000, maxTracked: 10 });
    expect(limiter.allow("203.0.113.7", 0)).toBe(true);
    for (let now = 100; now < 1000; now += 100) expect(limiter.allow("203.0.113.7", now)).toBe(false);
    expect(limiter.allow("203.0.113.7", 1000)).toBe(true);
  });

  it("세는 주소의 수에 상한이 있다 — 창 안의 주소가 maxTracked 개로 차면 새 주소는 받지 않고, 이미 센 주소는 그대로 센다", () => {
    const limiter = createVisitRateLimiter({ limit: 2, windowMs: 1000, maxTracked: 2 });
    expect(limiter.allow("198.51.100.1", 0)).toBe(true);
    expect(limiter.allow("198.51.100.2", 0)).toBe(true);
    expect(limiter.allow("198.51.100.3", 10)).toBe(false);   // 새 주소 — 자리가 없다
    expect(limiter.allow("198.51.100.1", 10)).toBe(true);    // 이미 센 주소의 두 번째
    expect(limiter.allow("198.51.100.1", 20)).toBe(false);   // 그 주소의 한도
  });

  it("창이 지난 주소는 자리를 비운다 — 상한이 찬 뒤에도 창이 지나면 새 주소를 받는다", () => {
    const limiter = createVisitRateLimiter({ limit: 1, windowMs: 1000, maxTracked: 2 });
    limiter.allow("198.51.100.1", 0);
    limiter.allow("198.51.100.2", 0);
    expect(limiter.allow("198.51.100.3", 999)).toBe(false);
    expect(limiter.allow("198.51.100.3", 1000)).toBe(true);
    expect(limiter.allow("198.51.100.4", 1000)).toBe(true);
    expect(limiter.allow("198.51.100.5", 1000)).toBe(false);  // 3 · 4 로 다시 찼다
  });

  it("상한만큼 많은 주소를 세어도 빠르다(만 개 — 한 번에 1초 안)", () => {
    const limiter = createVisitRateLimiter({ limit: 30, windowMs: 60_000, maxTracked: 10_000 });
    const started = performance.now();
    for (let index = 0; index < 10_000; index += 1) limiter.allow(`10.${index >> 8}.${index & 255}.1`, 0);
    expect(limiter.allow("192.0.2.1", 1)).toBe(false);
    for (let index = 0; index < 10_000; index += 1) limiter.allow(`10.${index >> 8}.${index & 255}.1`, 1);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

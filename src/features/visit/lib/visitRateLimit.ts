/** 주소마다의 속도 제한 — 고정 창. 주소의 첫 요청에서 창이 열리고, 열린 뒤 `windowMs` 가 지나면(같거나 넘으면) 새 창이다 */
export interface VisitRateLimiter {
  /** `address` 의 요청 하나를 지금(`nowMs`) 받아도 되는가 — 받으면 센다 */
  allow(address: string, nowMs: number): boolean;
}

interface AddressWindow { openedAtMs: number; count: number }

/**
 * 세는 주소는 `maxTracked` 개까지. 자리가 찼으면 창이 지난 주소를 비우고, 그래도 없으면 새 주소는 받지 않는다(이미 센 주소는 그대로 센다).
 * 창이 열린 순서대로 Map 에 둔다(새 창을 열 때 지우고 다시 넣는다) — 비울 때 앞에서부터 창이 지나지 않은 첫 주소에서 멈춘다.
 */
export function createVisitRateLimiter(options: { limit: number; windowMs: number; maxTracked: number }): VisitRateLimiter {
  const windows = new Map<string, AddressWindow>();

  function evictExpired(nowMs: number): void {
    for (const [address, addressWindow] of windows) {
      if (nowMs - addressWindow.openedAtMs < options.windowMs) return;
      windows.delete(address);
    }
  }

  return {
    allow(address, nowMs) {
      const current = windows.get(address);
      if (current !== undefined && nowMs - current.openedAtMs < options.windowMs) {
        if (current.count >= options.limit) return false;
        current.count += 1;
        return true;
      }
      if (current !== undefined) windows.delete(address);
      else if (windows.size >= options.maxTracked) {
        evictExpired(nowMs);
        if (windows.size >= options.maxTracked) return false;
      }
      windows.set(address, { openedAtMs: nowMs, count: 1 });
      return true;
    },
  };
}

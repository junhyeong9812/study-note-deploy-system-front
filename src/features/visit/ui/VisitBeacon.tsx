"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { visitScreenOf } from "@/features/visit/lib/visitScreen";

const VISIT_ENDPOINT = "/api/visit";

/** 들어온 곳의 호스트 — http · https 일 때만(앱 · 확장의 주소는 보내지 않는다) */
function referrerHostOf(referrer: string): string | null {
  try {
    const url = new URL(referrer);
    return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : null;
  } catch {
    return null;
  }
}

/** 방문 한 줄을 보낸다 — 실패 · 거절 · 던짐은 화면의 오류가 되지 않는다 */
function sendVisit(path: string, referrerHost: string | null): void {
  const body = JSON.stringify(referrerHost === null ? { path } : { path, referrer_host: referrerHost });
  try {
    if (typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(VISIT_ENDPOINT, body);
      return;
    }
    fetch(VISIT_ENDPOINT, { method: "POST", keepalive: true, credentials: "omit", body }).catch(() => undefined);
  } catch {
    // 보내지 못해도 화면은 그대로
  }
}

/** 화면을 볼 때 방문 한 줄 — 경로(쿼리 없이)가 바뀔 때마다 한 번. 아무것도 그리지 않는다 */
export default function VisitBeacon(): null {
  const pathname = usePathname();
  const lastPathname = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || lastPathname.current === pathname) return;
    const firstScreen = lastPathname.current === null;
    lastPathname.current = pathname;
    if (visitScreenOf(pathname) === null) return;
    // 첫 화면은 이 사이트로 들어온 곳, 클라이언트 이동 뒤에는 이 사이트 자신
    sendVisit(pathname, firstScreen ? referrerHostOf(document.referrer) : window.location.hostname);
  }, [pathname]);

  return null;
}

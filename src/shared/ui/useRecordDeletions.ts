"use client";
import { useEffect, useRef, type RefObject } from "react";
import { QUIZ_RECORDS_DELETED_EVENT } from "./SiteFooter";

/** 이 화면이 선 뒤 푸터에서 기록을 지운 수 — 요청을 보낼 때의 수와 응답이 온 때의 수가 다르면, 그 응답은 이미 지운 기록의 것이다 */
export function useRecordDeletions(): RefObject<number> {
  const deletionsRef = useRef(0);
  useEffect(() => {
    const count = () => { deletionsRef.current += 1; };
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, count);
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, count);
  }, []);
  return deletionsRef;
}

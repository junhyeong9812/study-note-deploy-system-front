"use client";
import { useEffect, useRef, type RefObject } from "react";
import { QUIZ_RECORDS_DELETED_EVENT } from "./SiteFooter";

/** 이 화면이 선 뒤 푸터에서 기록을 지운 수 — 요청을 보낼 때의 수와 응답이 온 때의 수가 다르면, 그 응답은 이미 지운 기록의 것이다.
 *  `onDeleted` 는 지울 때마다 한 번(수를 센 뒤) — 지금 것을 다시 받는 일 */
export function useRecordDeletions(onDeleted: () => void): RefObject<number> {
  const deletionsRef = useRef(0);
  const onDeletedRef = useRef(onDeleted);
  useEffect(() => { onDeletedRef.current = onDeleted; });
  useEffect(() => {
    const count = () => {
      deletionsRef.current += 1;
      onDeletedRef.current();
    };
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, count);
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, count);
  }, []);
  return deletionsRef;
}

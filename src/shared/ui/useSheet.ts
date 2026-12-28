"use client";
import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 화면 아래에서 올라오는 시트 하나의 키보드 · 초점 — 여는 쪽이 `open` 일 때 role="dialog" 를 준다.
 *  열리면 초점을 시트의 첫 자리로(이미 시트 안이면 그대로), Tab 은 안에서 돌고, 뒤의 쪽은 스크롤되지 않는다. Esc 로 닫는다(한글 조합 중은 무시).
 *  닫히면 초점을 연 자리로 돌려준다 — 그 자리가 화면에서 사라졌으면 두지 않는다. */
export function useSheet(sheetRef: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  // 시트를 연 자리 — 시트가 열리는 그리기에서 안쪽 칸이 먼저 초점을 가져갈 수 있어, 닫혀 있는 동안의 마지막 초점을 쥔다
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) return;
    const remember = (event: FocusEvent) => { openerRef.current = event.target as HTMLElement; };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [open]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!open || sheet === null) return;
    const focused = document.activeElement as HTMLElement | null;
    const opener = focused !== null && focused !== document.body && !sheet.contains(focused) ? focused : openerRef.current;
    const focusable = () => Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => element.checkVisibility?.() ?? true);   // 감춘 것은 뺀다(checkVisibility 가 없는 환경(jsdom)에서는 모두)
    if (!sheet.contains(document.activeElement)) focusable()[0]?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const places = focusable();
      const [first, last] = [places[0], places[places.length - 1]];
      const inside = sheet.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (!inside || document.activeElement === last)) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      const last = document.activeElement;
      if (last === null || last === document.body || sheet.contains(last)) opener?.focus({ preventScroll: true });
    };
  }, [open, sheetRef]);
}

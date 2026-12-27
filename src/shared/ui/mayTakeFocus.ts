/** 늦게 온 응답이 초점을 옮겨도 되는가 — 그 사이 시트 · 대화 상자를 열었거나 `workArea` 밖의 입력 칸에 쓰고 있으면 빼앗지 않는다 */
export function mayTakeFocus(workArea: HTMLElement | null): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return false;
  const focused = document.activeElement;
  return focused === null || workArea?.contains(focused) === true || !focused.matches("input, textarea, select, [contenteditable]");
}

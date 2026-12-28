/** 늦게 온 응답이 초점을 옮겨도 되는가 — 그 사이 `workArea` 가 들어 있지 않은 시트 · 대화 상자를 열었거나 `workArea` 밖의 입력 칸에 쓰고 있으면 빼앗지 않는다 */
export function mayTakeFocus(workArea: HTMLElement | null): boolean {
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'));
  if (dialogs.some((dialog) => !dialog.contains(workArea))) return false;
  const focused = document.activeElement;
  return focused === null || workArea?.contains(focused) === true || !focused.matches("input, textarea, select, [contenteditable]");
}

/** 초점이 떨어졌나 — 초점을 가진 것이 사라졌거나 잠겼다 */
export function isFocusLost(): boolean {
  const focused = document.activeElement;
  return focused === null || focused === document.body || (focused as HTMLButtonElement).disabled === true;
}

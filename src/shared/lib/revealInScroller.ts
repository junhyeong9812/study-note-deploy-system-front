/** 스크롤하는 칸 안에서 그 줄이 보이게 — 이미 보이면 그대로, 아니면 칸의 가운데로. 쪽은 스크롤하지 않는다(scrollIntoView 는 쪽까지 옮긴다) */
export function revealInScroller(row: HTMLElement) {
  for (let box = row.parentElement; box !== null && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const [rowRect, boxRect] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom) {
      box.scrollTop += rowRect.top - boxRect.top - (box.clientHeight - rowRect.height) / 2;
    }
    return;
  }
}

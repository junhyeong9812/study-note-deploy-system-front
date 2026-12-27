/** 오른쪽을 가리키는 꺾쇠 — 펼침은 쓰는 쪽의 css 가 아래로 돌린다 */
export default function Chevron({ className }: { className?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
      <path d="m4 1.5 4.5 4.5L4 10.5" />
    </svg>
  );
}

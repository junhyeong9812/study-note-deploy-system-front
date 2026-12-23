/** 주소의 마디 하나를 푼다 — 잘못된 인코딩은 그대로 */
function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** 노트 내 상대 md 링크를 /wiki 경로로 치환 — docPath 기준 상대 해석.
 * hash(#절)·query는 분리해 보존 — "other.md#절" 이 ".md.md" 조회가 되던 결함 수정.
 * 인코딩된 점(%2e%2e)도 브라우저처럼 점으로 본다. 위키의 맨 위보다 위로 가면 빈 글자 — 부르는 쪽은 링크를 만들지 않는다. */
export function resolveHref(href: string | undefined, docDir: string): string {
  if (!href || /^(https?:|mailto:|#)/.test(href)) return href ?? "";
  const hashIndex = href.search(/[#?]/);
  const pathname = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const suffix = hashIndex === -1 ? "" : href.slice(hashIndex);
  const clean = pathname.replace(/\/$/, "").replace(/\.md$/, "");
  const stack: string[] = [];
  for (const segment of [...(docDir === "" ? [] : docDir.split("/")), ...clean.split("/")]) {
    const decoded = decodedSegment(segment);
    if (decoded === "..") {
      if (stack.length === 0) return "";
      stack.pop();
    } else if (decoded !== ".") stack.push(segment);
  }
  return "/wiki/" + stack.join("/") + suffix;
}

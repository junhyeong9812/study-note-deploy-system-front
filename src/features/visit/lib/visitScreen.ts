/** 방문을 세는 사이트의 화면 — 경로(쿼리 · 조각 없이)가 어느 화면인지. 화면 경로가 아니면 null(API · 정적 파일 · 어드민 등) */
export type VisitScreen = "home" | "search" | "tree" | "wiki";

export function visitScreenOf(path: string): VisitScreen | null {
  if (path === "/") return "home";
  if (path === "/search") return "search";
  if (path === "/tree") return "tree";
  if (path.startsWith("/wiki/") && path.length > "/wiki/".length) return "wiki";
  return null;
}

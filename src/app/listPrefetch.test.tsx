// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TreeNode } from "@/shared/api/backend";
import CollapsibleTree from "@/features/wiki/ui/CollapsibleTree";
import DrillSidebar from "@/features/wiki/ui/DrillSidebar";
import SearchResultsView from "@/features/search/ui/SearchResultsView";
import RecentChangesView from "@/features/history/ui/RecentChangesView";

/* 긴 목록의 링크는 미리 받지 않는다 — 화면에 드는 만큼 요청이 한꺼번에 나가 앞단의 요청 제한에 걸린다.
 * 미리 받기는 빌드된 사이트에서만 돌아 시험에서는 요청으로 볼 수 없다 — Link 가 받은 값을 본다. */
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)}>{children}</a>
  ),
}));
vi.mock("@/shared/ui/Header", () => ({ default: () => null }));
afterEach(cleanup);

const DOC_PATH = "cs/os/01-kernel/2-summary.md";
const subject: TreeNode = { name: "01-kernel", path: "cs/os/01-kernel", prev: "cs/os", docs: [{ path: DOC_PATH, doc_kind: "summary", form: "doc" }], children: [], is_subject: true };
const folder: TreeNode = { name: "os", path: "cs/os", prev: "cs", docs: [], children: [subject], is_subject: false };
const bucket: TreeNode = { name: "cs", path: "cs", prev: "", docs: [], children: [folder], is_subject: false };
const tree: TreeNode = { name: "study-note", path: "", prev: null, docs: [], children: [bucket], is_subject: false };

function expectNoPrefetch(names: string[]) {
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(names);
  for (const link of links) expect(link).toHaveAttribute("data-prefetch", "false");
}

describe("긴 목록의 링크는 미리 받지 않는다", () => {
  it("전체 트리 — 처음의 줄과 펼친 줄", async () => {
    render(<CollapsibleTree tree={tree} />);
    const toggle = screen.getByRole("button", { name: "펼치기" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expectNoPrefetch(["cs"]);
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expectNoPrefetch(["cs", "os"]);
  });

  it("옆 칸 — 위의 두 링크 · 아래 폴더와 주제 · 글", () => {
    const folderWithDoc: TreeNode = { ...folder, docs: [{ path: "cs/os/index.md", doc_kind: "post", form: "doc" }] };
    render(<DrillSidebar folder={folderWithDoc} folderPath="cs/os" />);
    expectNoPrefetch(["뒤로", "전체트리", "01-kernel", "index"]);
  });

  it("검색 결과", () => {
    render(<SearchResultsView query="LRU" failed={false} data={{
      rewrite_used: true, dense_used: false, request_id: "request-1",
      results: [{ path: DOC_PATH, chunk_no: 0, heading: "커널 모드", snippet: "두 모드", doc_kind: "summary", score: 1 }],
    }} />);
    expectNoPrefetch(["커널 모드"]);
    expect(screen.getByText("1건 · 질의 확장 사용 · 의미 검색 생략(폴백)")).toBeVisible();
  });

  it("최근 바뀐 글", () => {
    render(<RecentChangesView tree={tree} data={{
      complete: true, history: { shallow: false },
      commits: [{ sha: "a".repeat(40), at: "2026-12-24T18:41:00+09:00", title: "docs(cs): os 고침", docs: [{ path: DOC_PATH, kind: "modified" }], more_docs: 0 }],
    }} />);
    expectNoPrefetch(["cs/os/01-kernel/2-summary"]);
  });
});

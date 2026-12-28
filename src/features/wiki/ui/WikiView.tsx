import Link from "next/link";
import Header from "@/shared/ui/Header";
import Markdown from "@/features/wiki/ui/Markdown";
import LayoutShell from "@/features/layout/ui/LayoutShell";
import DrillSidebar from "@/features/wiki/ui/DrillSidebar";
import Tabs from "@/features/wiki/ui/Tabs";
import type { DocData, TreeData, TreeNode } from "@/shared/api/backend";
import { CHAPTER_KINDS, KIND_LABEL, otherDocs } from "@/features/wiki/lib/tree";

function FolderView({ node }: { node: TreeNode }) {
  return (
    <div>
      <h1 style={{ marginBottom: "1rem" }}>{node.name || "전체"}</h1>
      <ul style={{ listStyle: "none", display: "grid", gap: "0.5rem" }}>
        {node.children.map((child) => (
          <li key={child.path}
              style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-md)" }}>
            <Link href={`/wiki/${child.path}`} style={{ display: "block", padding: "0.7rem 1rem", fontWeight: 600, textDecoration: "none" }}>
              {child.is_subject ? "📄 " : "📁 "}{child.name}
            </Link>
          </li>
        ))}
        {node.docs.map((doc) => (
          <li key={doc.path} style={{ color: "var(--muted)" }}>
            <Link href={`/wiki/${doc.path.replace(/\.md$/, "")}`} style={{ display: "block", padding: "0.3rem 1rem" }}>
              {doc.path.split("/").pop()}{" "}
              <span style={{ fontSize: "0.8rem" }}>({KIND_LABEL[doc.doc_kind] ?? doc.doc_kind})</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 주제(리프) — 챕터면 1/2/3 **3탭 고정**: 없는 문서는 "작성 전" 패널.
 * (2026-08-28 결정: 코테 2-summary는 의도된 부재가 아니라 추후 문제 분석으로 작성 예정) */
export function SubjectView({ node, docsByKind, extras }: {
  node: TreeNode;
  docsByKind: Map<string, DocData | null>;
  extras: { path: string; doc_kind: string }[];
}) {
  const isChapter = node.docs.some((doc) => CHAPTER_KINDS.includes(doc.doc_kind));
  if (!isChapter) {
    // 콘텐츠 문서(README·목차 제외) — 폴더 규약을 안 지킨 다중 post 리프도 붕괴 대신 목록으로 노출
    const contentDocs = node.docs.filter((doc) => doc.doc_kind !== "readme" && doc.doc_kind !== "index");
    if (contentDocs.length > 1) {
      const readme = docsByKind.get("readme");
      return (
        <div>
          <h1 style={{ marginBottom: "1rem" }}>{node.name}</h1>
          {readme?.markdown && <Markdown markdown={readme.markdown} docPath={readme.path} />}
          <ul style={{ listStyle: "none", display: "grid", gap: "0.5rem", marginTop: "1rem" }}>
            {contentDocs.map((doc) => (
              <li key={doc.path}
                  style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-md)" }}>
                <Link href={`/wiki/${doc.path.replace(/\.md$/, "")}`} style={{ display: "block", padding: "0.6rem 1rem", textDecoration: "none" }}>
                  {doc.path.split("/").pop()?.replace(/\.md$/, "")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    const single = [...docsByKind.values()].find((doc) => doc != null);
    return (
      <div>
        <h1 style={{ marginBottom: "1rem" }}>{node.name}</h1>
        <Markdown markdown={single?.markdown || "*아직 작성 전*"} docPath={single?.path ?? node.path} />
      </div>
    );
  }
  return (
    <div>
      <h1 style={{ marginBottom: "1rem" }}>{node.name}</h1>
      <Tabs
        labels={CHAPTER_KINDS.map((kind) => KIND_LABEL[kind])}
        panels={CHAPTER_KINDS.map((kind) => {
          const doc = docsByKind.get(kind);
          return doc
            ? <Markdown key={kind} markdown={doc.markdown || "*아직 작성 전*"} docPath={doc.path} />
            : <p key={kind} style={{ color: "var(--muted)" }}>아직 작성 전 — push하면 이 탭에 나타난다.</p>;
        })}
      />
      {extras.length > 0 && (
        <p style={{ marginTop: "2rem", color: "var(--muted)" }}>
          기타: {extras.map((doc) => (
            <Link key={doc.path} href={`/wiki/${doc.path.replace(/\.md$/, "")}`}
                  style={{ marginRight: "0.75rem" }}>{doc.path.split("/").pop()}</Link>
          ))}
        </p>
      )}
    </div>
  );
}

export default function WikiView({ folder, folderPath, currentPath, body, chatDocPath, wide }: {
  treeData: TreeData;               // 호출부 호환용(레이아웃은 folder만 사용)
  folder: TreeNode; folderPath: string; body: React.ReactNode;
  currentPath?: string;             // 열린 쪽의 경로 — 트리에서 그 줄을 표시한다
  chatDocPath?: string | null;      // 페이지 기본 챗 문서 (이슈 #25) — 렌더·토글은 LayoutShell 소유
  wide?: boolean;                   // 분할 리더 — 본문 폭 캡·패딩 제거(전폭 사용)
}) {
  return (
    <LayoutShell header={<Header />} sidebar={<DrillSidebar folder={folder} folderPath={folderPath} currentPath={currentPath} />}
                 chatDocPath={chatDocPath} wide={wide}>
      {body}
    </LayoutShell>
  );
}
export { FolderView };

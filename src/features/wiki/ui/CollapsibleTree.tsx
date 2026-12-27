"use client";
import Link from "next/link";
import { useState } from "react";
import type { TreeNode } from "@/shared/api/backend";
import Chevron from "@/shared/ui/Chevron";
import pageTitle from "@/shared/ui/pageTitle.module.css";
import styles from "./CollapsibleTree.module.css";

/** 아래가 없는 것이 이보다 많으면 두 열로 */
const ONE_COLUMN_LIMIT = 10;

/** 전체 트리 — 콘텐츠 영역에 렌더, 폴더 구조처럼 접기/펼치기 (이슈 #17).
 *  한 번에 수십 줄이 화면에 들므로 링크를 미리 받지 않는다(요청이 몰려 앞단의 제한에 걸린다) */
function Row({ node }: { node: TreeNode }) {
  const [open, setOpen] = useState(false);              // 처음엔 전부 접힘 (사용자 사양)
  const hasChildren = node.children.length > 0;
  const manyLeaves = node.children.length > ONE_COLUMN_LIMIT && node.children.every((child) => child.children.length === 0);
  return (
    <li>
      <div className={styles.row}>
        {hasChildren ? (
          <button type="button" className={styles.toggle} onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "접기" : "펼치기"}>
            <Chevron />
          </button>
        ) : (
          <span className={styles.space} />
        )}
        <Link href={`/wiki/${node.path}`} prefetch={false} className={node.is_subject ? undefined : styles.folder}>{node.name}</Link>
        {!node.is_subject && <span className={styles.count}>{node.children.length + node.docs.length}</span>}
      </div>
      {hasChildren && open && (
        <ul className={manyLeaves ? styles.leaves : undefined}>
          {node.children.map((child) => <Row key={child.path} node={child} />)}
        </ul>
      )}
    </li>
  );
}

export default function CollapsibleTree({ tree }: { tree: TreeNode }) {
  return (
    <div className={styles.page}>
      <div className={pageTitle.head}><h1 className={pageTitle.title}>전체 트리</h1></div>
      <ul className={styles.tree}>
        {tree.children.map((bucket) => <Row key={bucket.path} node={bucket} />)}
      </ul>
    </div>
  );
}

import Link from "next/link";
import type { TreeNode } from "@/shared/api/backend";
import Chevron from "@/shared/ui/Chevron";
import styles from "./DrillSidebar.module.css";

/** 드릴다운 사이드바 — 현재 폴더의 하위만 나열. 맨 위에 뒤로가기 + 전체 트리 모달. (이슈 #17) */
export default function DrillSidebar({ folder, folderPath }: {
  folder: TreeNode;         // 현재 폴더 노드
  folderPath: string;       // "" = 루트
}) {
  // 뒤로 = 트리 객체의 prev 링크 (경로 문자열 계산 아님 — backend #21)
  const backHref = folder.prev === null && folderPath === ""
    ? null
    : folder.prev === "" || folder.prev === null ? "/" : `/wiki/${folder.prev}`;
  return (
    <nav className={styles.nav}>
      <div className={styles.top}>
        {backHref !== null
          ? <Link href={backHref} prefetch={false}><Chevron className={styles.backward} />뒤로</Link>
          : <span>루트</span>}
        <Link href="/tree" prefetch={false}>전체트리<Chevron /></Link>
      </div>
      {/* 현재 카테고리명 */}
      <div className={styles.name}>{folder.name || "study-note"}</div>
      <ul>
        {folder.children.map((child) => (
          <li key={child.path}>
            <Link href={`/wiki/${child.path}`} prefetch={false}>
              <span>{child.name}</span>
              {!child.is_subject && <span className={styles.count}>{child.children.length + child.docs.length}<Chevron /></span>}
            </Link>
          </li>
        ))}
        {folder.docs.filter((doc) => !doc.path.endsWith("README.md")).map((doc) => (
          <li key={doc.path}>
            <Link href={`/wiki/${doc.path.replace(/\.md$/, "")}`} prefetch={false} className={styles.doc}>
              {doc.path.split("/").pop()?.replace(/\.md$/, "")}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

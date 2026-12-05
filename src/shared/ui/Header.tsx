import Link from "next/link";
import SearchBar from "@/shared/ui/SearchBar";
import ThemeToggle from "@/shared/ui/ThemeToggle";
import { TreeToggle, ChatToggle } from "@/features/layout/ui/LayoutToggles";
import styles from "./Header.module.css";

/** 디자인 레퍼런스 허브 — 이 사이트 밖(GitHub Pages)에 있다 */
export const REFERENCE_HUB_URL = "https://junhyeong9812.github.io/design-reference-hub/";

export default function Header() {
  return (
    <header className={styles.header}>
      <TreeToggle />
      <Link href="/" className={styles.brand}>study-note</Link>
      <SearchBar />
      <Link href="/learn" className={styles.navLink}>학습 경로</Link>
      <Link href="/recent" className={styles.navLink}>최근 바뀐 글</Link>
      {/* 밖의 쪽(GitHub Pages)이라 새 탭으로 연다 */}
      <a href={REFERENCE_HUB_URL} target="_blank" rel="noopener noreferrer" className={`${styles.navLink} ${styles.referenceLink}`}>스터디 레퍼런스</a>
      <ThemeToggle />
      <ChatToggle />
    </header>
  );
}

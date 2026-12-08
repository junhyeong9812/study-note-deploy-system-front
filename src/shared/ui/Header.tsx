import Link from "next/link";
import SearchBar from "@/shared/ui/SearchBar";
import ThemeToggle from "@/shared/ui/ThemeToggle";
import { TreeToggle, ChatToggle } from "@/features/layout/ui/LayoutToggles";
import HeaderLearningProgress from "@/features/learning/ui/HeaderLearningProgress";
import styles from "./Header.module.css";

/** 디자인 레퍼런스 허브 — 이 사이트 밖(GitHub Pages)에 있다 */
export const REFERENCE_HUB_URL = "https://junhyeong9812.github.io/design-reference-hub/";

/** 사이트 머리띠 — `search=false` 면 검색 칸(자동완성이 글의 조각을 보인다)을 두지 않는다(단계 학습 화면 — 닫힌 절의 글이 보이지 않게) */
export default function Header({ search = true }: { search?: boolean } = {}) {
  return (
    <header className={styles.header}>
      <TreeToggle />
      <Link href="/" className={styles.brand}>study-note</Link>
      {search && <SearchBar />}
      {/* 좁은 화면은 보이는 글자만 짧게(CSS — data-short-label) — 접근 이름은 aria-label 의 원래 이름 그대로 */}
      <Link href="/learn" className={`${styles.navLink} ${styles.shortLabel} ${styles.learnLink}`} aria-label="학습 경로" data-short-label="경로">학습 경로</Link>
      {/* 진행 단추 · 사용자 표시 — 브라우저가 기록을 부른 뒤에만 그린다(서버 렌더에는 없다) */}
      <HeaderLearningProgress />
      <Link href="/recent" className={`${styles.navLink} ${styles.shortLabel}`} aria-label="최근 바뀐 글" data-short-label="최근">최근 바뀐 글</Link>
      {/* 밖의 쪽(GitHub Pages)이라 새 탭으로 연다 */}
      <a href={REFERENCE_HUB_URL} target="_blank" rel="noopener noreferrer" className={`${styles.navLink} ${styles.referenceLink}`}>스터디 레퍼런스</a>
      <ThemeToggle />
      <ChatToggle />
    </header>
  );
}

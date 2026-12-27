import Link from "next/link";
import SearchBar from "@/shared/ui/SearchBar";
import ThemeToggle from "@/shared/ui/ThemeToggle";
import { TreeToggle, ChatToggle } from "@/features/layout/ui/LayoutToggles";
import HeaderLearningProgress, { HeaderLearningRecord, HeaderUserButton } from "@/features/learning/ui/HeaderLearningProgress";
import HeaderReviewLink from "@/features/review/ui/HeaderReviewLink";
import styles from "./Header.module.css";

/** 디자인 레퍼런스 허브 — 이 사이트 밖(GitHub Pages)에 있다 */
export const REFERENCE_HUB_URL = "https://junhyeong9812.github.io/design-reference-hub/";

/** 사이트 머리띠 — 두 줄: 사이트의 길(이름 · 검색 · 링크 · 테마 · 챗) / 학습 메뉴(진행 · 복습 · 로드맵 | 사용자 · 로그인).
 *  `search=false` 면 검색 칸(자동완성이 글의 조각을 보인다)을 두지 않는다(단계 학습 화면 — 닫힌 절의 글이 보이지 않게) */
export default function Header({ search = true }: { search?: boolean } = {}) {
  return (
    <header className={styles.header}>
      {/* 공부 기록(진행 단추 · 사용자 표시 · 모달)을 브라우저가 부른 뒤 나눠 쓴다 — DOM 요소를 더하지 않는다 */}
      <HeaderLearningRecord>
        <div className={styles.siteRow}>
          <TreeToggle />
          <Link href="/" className={styles.brand}>study-note</Link>
          {search && <SearchBar />}
          {/* 좁은 화면은 보이는 글자만 짧게(CSS — data-short-label) — 접근 이름은 aria-label 의 원래 이름 그대로 */}
          <Link href="/recent" className={`${styles.navLink} ${styles.shortLabel}`} aria-label="최근 바뀐 글" data-short-label="최근">최근 바뀐 글</Link>
          {/* 밖의 쪽(GitHub Pages)이라 새 탭으로 연다 */}
          <a href={REFERENCE_HUB_URL} target="_blank" rel="noopener noreferrer" className={`${styles.navLink} ${styles.referenceLink}`}>스터디 레퍼런스</a>
          <ThemeToggle />
          <ChatToggle />
        </div>
        <nav className={styles.learningRow} aria-label="학습 메뉴">
          {/* 진행 단추(기록이 없으면 "공부 시작하기") — 브라우저가 기록을 부른 뒤에만 그린다(서버 렌더에는 없다) */}
          <HeaderLearningProgress />
          {/* 오늘 남은 복습의 수 — 브라우저가 부른 뒤에 붙는다(서버 렌더 · 실패는 글자만) */}
          <HeaderReviewLink className={styles.navLink} />
          <Link href="/learn" className={styles.navLink}>로드맵 보기</Link>
          {/* 오른쪽 끝 — 세션이나 GitHub 이름의 표시와 "로그인" 링크(로그인 기능이 켜졌을 때만) */}
          <div className={styles.account}><HeaderUserButton /></div>
        </nav>
      </HeaderLearningRecord>
    </header>
  );
}

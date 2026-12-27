import Link from "next/link";
import { connection } from "next/server";
import Header from "@/shared/ui/Header";
import button from "@/shared/ui/button.module.css";
import styles from "./notFound.module.css";

const TITLE = "찾을 수 없는 페이지 — study-note";
export const metadata = { title: TITLE };

/** 없는 주소와 `notFound()` 의 쪽 — 응답 코드는 Next 가 404 로 낸다 */
export default async function NotFound() {
  // 빌드 때 그려 두지 않는다 — 푸터의 방문 기록 고지는 뜬 서버의 환경 변수로 정한다(`/account/data-notice` 와 같은 까닭)
  await connection();
  return (
    <div>
      {/* `notFound()` 로 온 쪽에는 위의 metadata 가 실리지 않는다 */}
      <title>{TITLE}</title>
      <Header />
      <main className={styles.page}>
        <h1 className={styles.title}>페이지를 찾을 수 없습니다</h1>
        <p>주소가 틀렸거나, 글이 옮겨졌거나 지워졌을 수 있습니다.</p>
        <Link href="/" className={`${button.primary} ${styles.home}`}>홈으로 가기</Link>
      </main>
    </div>
  );
}

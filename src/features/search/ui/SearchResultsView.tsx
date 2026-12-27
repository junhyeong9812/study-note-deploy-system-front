import Link from "next/link";
import Header from "@/shared/ui/Header";
import narrowPage from "@/shared/ui/narrowPage.module.css";
import pageTitle from "@/shared/ui/pageTitle.module.css";
import type { SearchData } from "@/shared/api/backend";
import { KIND_LABEL } from "@/features/wiki/lib/tree";
import PathText from "@/features/wiki/ui/PathText";
import styles from "./SearchResults.module.css";

/** 결과의 수와 이번 검색이 쓴 것 */
function searchNote(data: SearchData): string {
  return [
    `${data.results.length}건`,
    data.rewrite_used ? "질의 확장 사용" : "질의 확장 생략(폴백)",
    data.dense_used ? "의미 검색 사용" : "의미 검색 생략(폴백)",
  ].join(" · ");
}

export default function SearchResultsView({ query, data, failed }: {
  query: string; data: SearchData | null; failed: boolean;
}) {
  return (
    <div>
      <Header />
      <main className={narrowPage.page}>
        <div className={pageTitle.head}>
          <h1 className={pageTitle.title}>{query ? `검색: ${query}` : "검색"}</h1>
          {data && <p className={pageTitle.note}>{searchNote(data)}</p>}
        </div>
        {!query && <p className={styles.quiet}>검색어를 입력하세요.</p>}
        {failed && <p className={styles.quiet}>검색 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.</p>}
        {data && (
          <ol className={styles.results}>
            {data.results.map((result) => (
              <li key={`${result.path}#${result.chunk_no}`} className={styles.result}>
                {/* 결과가 한꺼번에 화면에 든다 — 미리 받으면 요청이 몰려 앞단의 제한에 걸린다 */}
                <Link href={`/wiki/${result.path.split("/").slice(0, -1).join("/")}`} prefetch={false}>{result.heading || result.path}</Link>
                <p className={styles.place}>{KIND_LABEL[result.doc_kind] ?? result.doc_kind} · <PathText path={result.path} /></p>
                <p className={styles.snippet}>{result.snippet}…</p>
              </li>
            ))}
          </ol>
        )}
      </main>
    </div>
  );
}

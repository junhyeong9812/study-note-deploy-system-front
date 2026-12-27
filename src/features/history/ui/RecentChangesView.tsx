import Link from "next/link";
import Header from "@/shared/ui/Header";
import narrowPage from "@/shared/ui/narrowPage.module.css";
import type { TreeNode } from "@/shared/api/backend";
import { openableDoc } from "@/features/wiki/lib/tree";
import { displayCommitTitle, seoulDateTime } from "@/features/history/lib/historyText";

/** backend `GET /api/history/recent` 의 답(보이는 칸만 — 그 밖의 칸은 읽지 않는다) */
export interface RecentChangesData {
  complete: boolean;
  history: { shallow: boolean | null };
  commits: { sha: string; at: string; title: string; docs: { path: string; kind: string }[]; more_docs: number }[];
}

const COMMIT_LIMIT = 30;
const DOCS_PER_COMMIT_LIMIT = 50;
const KIND_LABEL: Record<string, string> = { added: "새 글", modified: "고침", renamed: "옮김", deleted: "지움" };

interface VisibleCommit { sha: string; at: string; time: string; title: string; docs: { path: string; kind: string }[]; moreDocs: number }

/** 보이는 커밋 — 지금 트리에 있고 정답이 아닌 글만 남기고, 남은 글이 없는 커밋은 뺀다.
 *  서울 날짜마다 한 묶음(커밋의 차례와 무관) — 묶음은 새 날짜부터, 묶음 안은 받은 차례 */
function visibleDays(data: RecentChangesData, tree: TreeNode): { date: string; commits: VisibleCommit[] }[] {
  const commitsByDate = new Map<string, VisibleCommit[]>();
  let shown = 0;
  for (const commit of Array.isArray(data.commits) ? data.commits : []) {
    if (shown >= COMMIT_LIMIT) break;
    const docs = (Array.isArray(commit.docs) ? commit.docs : []).filter((doc) => openableDoc(tree, String(doc.path)) !== null);
    const seoul = seoulDateTime(commit.at);
    if (docs.length === 0 || seoul === null) continue;
    shown += 1;
    const visible: VisibleCommit = {
      sha: String(commit.sha), at: String(commit.at), time: seoul.time, title: displayCommitTitle(commit.title),
      docs: docs.slice(0, DOCS_PER_COMMIT_LIMIT),
      moreDocs: Math.max(0, docs.length - DOCS_PER_COMMIT_LIMIT) + (Number(commit.more_docs) || 0),
    };
    const sameDay = commitsByDate.get(seoul.date);
    if (sameDay) sameDay.push(visible);
    else commitsByDate.set(seoul.date, [visible]);
  }
  return [...commitsByDate.entries()]
    .sort(([left], [right]) => (left < right ? 1 : left > right ? -1 : 0))
    .map(([date, commits]) => ({ date, commits }));
}

/** "최근 바뀐 글" — 날짜(서울)마다 커밋의 시각 · 제목 · 바뀐 글의 링크. `data` 가 null 이면 불러오지 못한 것 */
export default function RecentChangesView({ data, tree }: { data: RecentChangesData | null; tree: TreeNode | null }) {
  const days = data && tree ? visibleDays(data, tree) : [];
  return (
    <div>
      <Header />
      <main className={narrowPage.page}>
        <section aria-label="최근 바뀐 글">
          <h1 style={{ marginBottom: "1.5rem", fontSize: "1.3rem" }}>최근 바뀐 글</h1>
          {data === null || tree === null
            ? <p style={{ color: "var(--muted)" }}>지금은 최근 바뀐 글을 불러올 수 없습니다.</p>
            : (
              <>
                {!data.complete && (
                  <p style={{ color: "var(--muted)", marginBottom: "1rem" }}>
                    {data.history?.shallow === true ? "이력을 다 갖고 있지 않습니다." : "이력을 확인하는 중입니다."}
                  </p>
                )}
                {days.length === 0 && <p style={{ color: "var(--muted)" }}>최근 바뀐 글이 없습니다.</p>}
                {days.map((day) => (
                  <div key={day.date} style={{ marginBottom: "1.5rem" }}>
                    <h2 style={{ fontSize: "1rem", marginBottom: "0.5rem" }}>{day.date}</h2>
                    <ul style={{ listStyle: "none", display: "grid", gap: "0.75rem" }}>
                      {day.commits.map((commit) => (
                        <li key={commit.sha} data-commit={commit.sha}
                            style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "0.6rem 1rem" }}>
                          <time dateTime={commit.at} style={{ color: "var(--muted)", marginRight: "0.75rem" }}>{commit.time}</time>
                          <span data-commit-title>{commit.title}</span>
                          <ul style={{ listStyle: "none", marginTop: "0.4rem", display: "grid", gap: "0.2rem" }}>
                            {commit.docs.map((doc, index) => {
                              const pagePath = doc.path.replace(/\.md$/, "");
                              return (
                                <li key={`${doc.path}#${index}`} style={{ fontSize: "0.9rem" }}>
                                  <Link href={`/wiki/${pagePath}`} style={{ padding: "4px 0" }}>{pagePath}</Link>{" "}
                                  <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>({KIND_LABEL[doc.kind] ?? doc.kind})</span>
                                </li>
                              );
                            })}
                          </ul>
                          {commit.moreDocs > 0 && (
                            <p style={{ color: "var(--muted)", fontSize: "0.8rem", marginTop: "0.3rem" }}>외 {commit.moreDocs}개</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}
        </section>
      </main>
    </div>
  );
}

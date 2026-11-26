import Link from "next/link";
import Markdown from "@/features/wiki/ui/Markdown";
import type { DocRevision } from "@/features/history/lib/historyCache";
import { displayCommitTitle, seoulDateTime } from "@/features/history/lib/historyText";

/** 옛 판 보기 — 띠("옛 판을 보고 있습니다" · 그 판의 시각 · 커밋 제목 · "지금 판으로")와 그 판의 글. 퀴즈 · 채팅은 없다.
 *  `markdown` 이 null 이면 열 수 없는 때(이력 · 옛 판을 받지 못함) — 띠 대신 안내만 */
export default function OldRevisionView({ currentHref, revision, markdown }: {
  currentHref: string; revision: DocRevision | null; markdown: string | null;
}) {
  if (revision === null || markdown === null) {
    return (
      <div>
        <p style={{ color: "var(--muted)" }}>지금은 옛 판을 열 수 없습니다.</p>
        <p><Link href={currentHref}>지금 판으로</Link></p>
      </div>
    );
  }
  const seoul = seoulDateTime(revision.at);
  return (
    <div>
      <aside aria-label="옛 판"
             style={{ border: "1px solid var(--accent)", background: "var(--accent-bg)", borderRadius: 8,
                      padding: "0.6rem 1rem", marginBottom: "1.5rem", fontSize: "0.9rem" }}>
        <strong>옛 판을 보고 있습니다</strong>{" "}
        <time dateTime={revision.at}>{seoul ? `${seoul.date} ${seoul.time}` : ""}</time>{" "}
        <span>{displayCommitTitle(revision.title)}</span>{" "}
        <Link href={currentHref}>지금 판으로</Link>
      </aside>
      <Markdown markdown={markdown || "*빈 글*"} docPath={revision.path} />
    </div>
  );
}

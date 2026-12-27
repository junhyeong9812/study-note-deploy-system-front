"use client";
import { useId, useState } from "react";
import { isAnswerDocPath } from "@/features/wiki/lib/tree";
import { displayCommitTitle, seoulDateTime } from "@/features/history/lib/historyText";
import type { DocHistoryData } from "@/features/history/lib/historyCache";

type HistoryLoad =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; data: DocHistoryData };

/** front 의 이력 중계를 부른다 — 봉투가 아니거나 거절이면 실패 */
async function fetchDocHistory(docPath: string): Promise<DocHistoryData | null> {
  try {
    const response = await fetch(`/api/history/doc?path=${encodeURIComponent(docPath)}`);
    const body = await response.json() as { success?: boolean; data?: DocHistoryData };
    return response.ok && body.success === true && Array.isArray(body.data?.revisions) ? body.data! : null;
  } catch {
    return null;
  }
}

/** 글 하나의 변경 이력(여닫이) — 접힌 채로 시작하고 펴기 전에는 부르지 않는다. 정답 글에는 그리지 않는다 */
export default function DocHistory({ docPath }: { docPath: string }) {
  const regionId = useId();
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<HistoryLoad>({ kind: "idle" });

  if (isAnswerDocPath(docPath)) return null;

  const toggle = () => {
    const opening = !open;
    setOpen(opening);
    if (!opening || load.kind === "loading" || load.kind === "loaded") return;
    setLoad({ kind: "loading" });
    void fetchDocHistory(docPath).then((data) => setLoad(data === null ? { kind: "failed" } : { kind: "loaded", data }));
  };

  const pagePath = docPath.replace(/\.md$/, "");
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={regionId} onClick={toggle}
              style={{ border: "1.5px solid var(--edge)", borderRadius: "var(--radius-sm)", background: "var(--bg)",
                       color: "var(--fg)", cursor: "pointer", padding: "var(--space-1) var(--space-3)", fontSize: "var(--text-sm)" }}>
        <span aria-hidden="true">{open ? "▾ " : "▸ "}</span>변경 이력
      </button>
      {open && (
        <section id={regionId} aria-label="변경 이력" style={{ marginTop: "var(--space-3)", fontSize: "var(--text-sm)" }}>
          {load.kind === "loading" && <p style={{ color: "var(--muted)" }}>이력을 불러오는 중…</p>}
          {load.kind === "failed" && <p style={{ color: "var(--muted)" }}>지금은 이력을 불러올 수 없습니다.</p>}
          {load.kind === "loaded" && (
            <>
              {!load.data.complete && (
                <p style={{ color: "var(--muted)" }}>
                  {load.data.history?.shallow === true ? "이력을 다 갖고 있지 않습니다." : "이력을 확인하는 중입니다."}
                </p>
              )}
              {load.data.revisions.length === 0
                ? <p style={{ color: "var(--muted)" }}>이력이 없습니다.</p>
                : (
                  <ul style={{ listStyle: "none", display: "grid", gap: "0.4rem" }}>
                    {load.data.revisions.map((revision) => {
                      const seoul = seoulDateTime(revision.at);
                      return (
                        <li key={revision.sha}>
                          <time dateTime={revision.at} style={{ color: "var(--muted)", marginRight: "0.5rem" }}>
                            {seoul ? `${seoul.date} ${seoul.time}` : ""}
                          </time>
                          <span>{displayCommitTitle(revision.title)}</span>{" "}
                          <a href={`/wiki/${pagePath}?at=${revision.sha}`} rel="nofollow">이 판 보기</a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              {load.data.more_revisions > 0 && <p style={{ color: "var(--muted)" }}>외 {load.data.more_revisions}개</p>}
            </>
          )}
        </section>
      )}
    </div>
  );
}

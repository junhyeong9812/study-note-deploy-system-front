"use client";
import { useEffect, useId, useState, type ReactNode } from "react";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import Markdown from "@/features/wiki/ui/Markdown";
import DocHistory from "@/features/history/ui/DocHistory";
import { readSummaryOpen, saveSummaryOpen } from "@/features/quiz/lib/summaryFold";
import styles from "./CsTopicView.module.css";

/** cs 주제 화면의 props — 정리 문서만 받는다. 질문 · 정답 문서의 본문을 받는 칸은 없다. */
export interface CsTopicViewProps {
  title: string;                                           // 주제 이름(제목)
  summary: { path: string; markdown: string } | null;      // 정리 문서 — 없으면 "아직 작성 전"
  quiz: ReactNode;                                         // 퀴즈의 영역에 그릴 것(04c 의 퀴즈 컴포넌트)
  chatDocPath: string | null;                              // 질문 칸(채팅)의 대상 문서 — 정리 문서
  practice?: ReactNode;                                    // 실습 영역(문제 목록) — 영역은 그리는 쪽이 스스로 만든다(문제가 없으면 아무것도)
}

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** cs 주제 화면 — 정리 글(접을 수 있음) · 퀴즈 · 실습 · 질문 칸 · 정리 글의 변경 이력. DOM 순서 = 글 → 퀴즈 → 실습 → 질문 칸 → 변경 이력
 *  (변경 이력은 끝에 둔다 — 키보드 순서 접기 단추 → 퀴즈 → 질문 칸을 바꾸지 않게. 정답 글의 이력은 열지 않는다).
 *  큰 화면은 정리 글 | 오른쪽 열(위 퀴즈 · 실습 · 아래 질문 칸), 좁은 화면은 세로 한 줄(CsTopicView.module.css). */
export default function CsTopicView({ title, summary, quiz, chatDocPath, practice }: CsTopicViewProps) {
  const summaryId = useId();
  // 서버 HTML · 첫 하이드레이션은 펼침 — 저장된 접힘은 마운트 뒤에 읽는다
  // 단순화: 접어 둔 채 새로 고치면 첫 순간 펼친 글이 보였다가 접힌다(트리 · 채팅의 열림과 같은 한계) — 깜빡임이 거슬리면 쿠키로 서버에 알린다
  const [summaryOpen, setSummaryOpen] = useState(true);
  useEffect(() => { setSummaryOpen(readSummaryOpen(browserStorage())); }, []);

  const toggleSummary = () => {
    const next = !summaryOpen;
    setSummaryOpen(next);
    saveSummaryOpen(browserStorage(), next);
  };

  return (
    <div className={styles.topic} data-summary={summaryOpen ? "open" : "closed"}>
      <div className={styles.head}>
        <h1 className={styles.title}>{title}</h1>
        <button type="button" className={styles.foldButton}
                aria-expanded={summaryOpen} aria-controls={summaryId} onClick={toggleSummary}>
          <span aria-hidden="true">{summaryOpen ? "▾ " : "▸ "}</span>정리 가리고 풀기
        </button>
      </div>
      <section id={summaryId} aria-label="정리" className={styles.summary} hidden={!summaryOpen}>
        {summary
          ? <Markdown markdown={summary.markdown || "*아직 작성 전*"} docPath={summary.path} />
          : <p className={styles.empty}>아직 작성 전 — push하면 이곳에 나타난다.</p>}
      </section>
      <div className={styles.side}>
        <section aria-label="퀴즈" className={styles.quiz}>{quiz}</section>
        {practice}
        <section aria-label="문서에게 질문" className={styles.chat}>
          {chatDocPath
            ? <ChatPanel docPath={chatDocPath} fillContainer />
            : <p className={styles.empty}>정리 문서가 없어 질문할 수 없습니다.</p>}
        </section>
      </div>
      {summary && <div className={styles.history}><DocHistory docPath={summary.path} /></div>}
    </div>
  );
}

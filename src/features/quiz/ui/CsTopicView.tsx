"use client";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import { usePaneDocs, PaneDocHead, PaneDocBody } from "@/features/wiki/ui/PaneDoc";
import QuizChatTabs from "@/features/wiki/ui/QuizChatTabs";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import DocHistory from "@/features/history/ui/DocHistory";
import type { SummarySection } from "@/features/quiz/lib/summarySections";
import SectionedSummary, { type ChatTargetSection } from "@/features/quiz/ui/SectionedSummary";
import { readSummaryOpen, saveSummaryOpen } from "@/features/quiz/lib/summaryFold";
import { QuizRecordContext } from "./QuizRecordContext";
import styles from "./CsTopicView.module.css";

/** cs 주제 화면의 props — 정리 문서만 받는다. 질문 · 정답 문서의 본문을 받는 칸은 없다. */
export interface CsTopicViewProps {
  title: string;                                           // 주제 이름(제목)
  summary: { path: string; markdown: string } | null;      // 정리 문서 — 없으면 "아직 작성 전"
  sections?: SummarySection[] | null;                      // 정리 문서의 절 — 있으면 절마다(목차 · "이 절에 질문"), 없으면 한 덩어리
  quiz: ReactNode;                                         // 퀴즈의 영역에 그릴 것(04c 의 퀴즈 컴포넌트)
  chatDocPath: string | null;                              // 질문 칸(채팅)의 대상 문서 — 정리 문서
  practice?: ReactNode;                                    // 실습 영역(문제 목록) — 영역은 그리는 쪽이 스스로 만든다(문제가 없으면 아무것도)
  pathLine?: ReactNode;                                    // 제목 아래의 학습 경로 줄 — 경로 밖의 주제면 없다
}

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** cs 주제 화면 — 정리 글(접을 수 있음) · 퀴즈 · 실습 · 질문 칸 · 정리 글의 변경 이력. DOM 순서 = 글 → 퀴즈 → 실습 → 질문 칸 → 변경 이력
 *  (변경 이력은 끝에 둔다 — 키보드 순서 접기 단추 → 퀴즈 → 질문 칸을 바꾸지 않게. 정답 글의 이력은 열지 않는다).
 *  큰 화면은 정리 글 | 오른쪽 열(위 퀴즈 · 실습 · 아래 질문 칸), 좁은 화면은 세로 한 줄(CsTopicView.module.css).
 *  정리 글의 내부 링크는 오른쪽 열 자리에 B 창(글 + 질문 · 채팅 탭)으로 연다 — 그동안 원래 칸은 숨겨 살려 두고(쓰던 퀴즈 답이 남는다),
 *  창을 닫으면(✕ · Esc) 돌아온다. 창은 하나 — 창 안의 링크는 그 창의 글을 바꾼다. */
export default function CsTopicView({ title, summary, sections, quiz, chatDocPath, practice, pathLine }: CsTopicViewProps) {
  const summaryId = useId();
  // 서버 HTML · 첫 하이드레이션은 펼침 — 저장된 접힘은 마운트 뒤에 읽는다
  // 단순화: 접어 둔 채 새로 고치면 첫 순간 펼친 글이 보였다가 접힌다(트리 · 채팅의 열림과 같은 한계) — 깜빡임이 거슬리면 쿠키로 서버에 알린다
  const [summaryOpen, setSummaryOpen] = useState(true);
  // 주소의 조각이 있는 절(`#s-<id>`)이면 — 마운트할 때와 조각이 바뀔 때 — 저장된 접힘을 무시하고 펼친 뒤 그 절로 간다(저장된 값은 그대로)
  const [hashSectionId, setHashSectionId] = useState<string | null>(null);
  const sectionsRef = useRef(sections);
  useEffect(() => { sectionsRef.current = sections; });
  useEffect(() => {
    setSummaryOpen(readSummaryOpen(browserStorage()));
    const openHashSection = () => {
      const id = window.location.hash.startsWith("#s-") ? window.location.hash.slice("#s-".length) : "";
      if (id === "" || !sectionsRef.current?.some((section) => section.id === id)) return;
      setSummaryOpen(true);
      setHashSectionId(id);
    };
    openHashSection();
    window.addEventListener("hashchange", openHashSection);
    return () => window.removeEventListener("hashchange", openHashSection);
  }, []);
  useEffect(() => {   // 펼친 뒤에 — 가려 둔 동안은 브라우저가 그 절로 가지 못했다
    if (hashSectionId === null) return;
    document.getElementById(`s-${hashSectionId}`)?.scrollIntoView?.({ block: "start" });   // scrollIntoView 가 없는 환경(jsdom)은 건너뛴다
    setHashSectionId(null);
  }, [hashSectionId]);

  // B 창 — 요청 경로(없으면 닫힘). 글은 요청 경로를 키로 쥐고, 그리는 경로는 실제 글(답의 data.path)
  const [paneRequest, setPaneRequest] = useState<string | null>(null);
  const { docs, fetchDoc, ensureDoc } = usePaneDocs();
  const paneRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // 창을 연 정리 글의 링크 — 닫으면 포커스를 돌려준다. 창 안의 링크로 글을 바꿔도 그대로 쥔다.
  // 요소 대신 정리 글 안의 몇 번째 링크인지를 쥔다 — ClientMarkdown 은 다시 그릴 때마다 링크 요소를 새로 만든다
  const summaryRef = useRef<HTMLElement>(null);
  const clickedSummaryLinkIndexRef = useRef(-1);
  const openerLinkIndexRef = useRef(-1);
  const openPane = useCallback((path: string) => {
    ensureDoc(path);
    setPaneRequest(path);
  }, [ensureDoc]);
  const openPaneFromSummary = useCallback((path: string) => {
    openerLinkIndexRef.current = clickedSummaryLinkIndexRef.current;
    openPane(path);
  }, [openPane]);
  const closePane = useCallback(() => setPaneRequest(null), []);
  const paneOpen = paneRequest !== null;
  const paneDoc = paneRequest === null ? undefined : docs[paneRequest];
  const panePath = paneDoc?.path ?? paneRequest ?? "";

  // 창이 열리거나 글이 바뀌면 — 창의 머리가 화면 안(머리띠 아래 ~ 화면 높이의 60%)이 아니면 창으로 스크롤하고(한 열 · 낮은 화면에서는 화면 밖에 열린다),
  // 포커스를 닫기 단추로 옮긴다(스크롤은 위에서 정했으니 따라가지 않는다).
  // 창이 닫히면 연 링크로 포커스를 돌려준다 — 그린 뒤에(그 사이 링크 요소가 새로 만들어진다) · 링크가 없으면 아무것도 하지 않는다
  useEffect(() => {
    if (paneRequest === null) {
      if (openerLinkIndexRef.current < 0) return;
      summaryRef.current?.querySelectorAll("a")[openerLinkIndexRef.current]?.focus();
      openerLinkIndexRef.current = -1;
      return;
    }
    const pane = paneRef.current;
    if (!pane) return;
    const headerHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 0;
    const top = pane.getBoundingClientRect().top;
    if (top < headerHeight || top > window.innerHeight * 0.6) pane.scrollIntoView?.({ block: "start" });   // scrollIntoView 가 없는 환경(jsdom)은 건너뛴다
    closeButtonRef.current?.focus({ preventScroll: true });
  }, [paneRequest]);

  // 가져온 글이 정리 글 자신이면 창을 닫는다 — 같은 글을 옆에 또 열지 않는다(채팅 칸이 둘이 되지 않게)
  const summaryPath = summary?.path;
  useEffect(() => {
    if (paneDoc?.path !== undefined && paneDoc.path === summaryPath) closePane();
  }, [paneDoc?.path, summaryPath, closePane]);

  // ESC = B 창 닫기 — 좁은 화면 드로어가 열려 있으면 드로어가 우선(LayoutShell이 닫음 · PaneReader 와 같은 규칙) · 한글 조합 중이면 닫지 않는다
  const layout = useLayout();
  const drawerOpenRef = useRef(false);
  useEffect(() => { drawerOpenRef.current = layout?.drawerOpen ?? false; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !drawerOpenRef.current) closePane();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closePane]);

  // 퀴즈가 이 주제의 기록이 있다고 알렸다 — 알린 때의 질문 칸 글을 쥔다(다른 주제로 옮기면 맞지 않아 지금 글자로 돌아간다).
  // 없다고 알리면(기록을 지움 · 주제가 바뀜) 놓는다. 질문 칸은 이것으로 안내 글자만 바꾼다 — 진행을 싣는 것은 backend 다(방문자 쿠키가 있을 때만)
  const [quizRecordDocPath, setQuizRecordDocPath] = useState<string | null>(null);
  const reportQuizRecord = useCallback((hasQuizRecord: boolean) => setQuizRecordDocPath(hasQuizRecord ? chatDocPath : null), [chatDocPath]);

  // 채팅의 대상 절("이 절에 질문") — 질문 칸이 요청에 `section_id` 를 싣는다. 다른 글(주제)로 옮기면 놓는다(그린 동안에 맞춰 — 옛 대상이 한 순간도 남지 않게)
  const [chatTargetSection, setChatTargetSection] = useState<ChatTargetSection | null>(null);
  const [chatTargetDocPath, setChatTargetDocPath] = useState(chatDocPath);
  if (chatTargetDocPath !== chatDocPath) {
    setChatTargetDocPath(chatDocPath);
    setChatTargetSection(null);
  }
  // 질문 칸의 입력 칸에 초점을 달라는 요청(누를 때마다 하나씩 — 같은 절을 다시 눌러도). 화면은 옮기지 않는다(읽던 자리를 잃지 않게)
  const [chatFocusRequest, setChatFocusRequest] = useState(0);
  const chatId = useId();
  const chatRef = useRef<HTMLElement>(null);
  // B 창이 열려 있으면 닫고 원래 질문 칸으로 — 닫을 때 연 링크로 포커스를 돌려주지 않는다(질문 칸의 입력 칸이 받는다)
  const askSection = useCallback((section: ChatTargetSection) => {
    openerLinkIndexRef.current = -1;
    closePane();
    setChatTargetSection(section);
    setChatFocusRequest((count) => count + 1);
  }, [closePane]);
  // "질문 칸으로 가기" — 이때만 질문 칸으로 스크롤한다
  const goToChat = useCallback(() => {
    chatRef.current?.scrollIntoView?.({ block: "nearest" });
    setChatFocusRequest((count) => count + 1);
  }, []);
  const clearChatTarget = useCallback(() => setChatTargetSection(null), []);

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
                aria-expanded={summaryOpen} aria-controls={summaryId} onClick={toggleSummary}
                disabled={paneOpen}>
          <span aria-hidden="true">{summaryOpen ? "▾ " : "▸ "}</span>정리 가리고 풀기
        </button>
      </div>
      {pathLine && <div className={styles.pathLine}>{pathLine}</div>}
      {/* 누른 링크를 먼저 잡아 둔다(capture) — 그 링크가 창을 열면 닫을 때 포커스를 돌려준다 */}
      <section id={summaryId} aria-label="정리" className={styles.summary} hidden={!summaryOpen}
               ref={summaryRef} onClickCapture={(event) => {
                 const link = (event.target as Element).closest("a");
                 clickedSummaryLinkIndexRef.current = link ? Array.from(event.currentTarget.querySelectorAll("a")).indexOf(link) : -1;
               }}>
        {summary && sections
          ? <SectionedSummary sections={sections} docPath={summary.path} onOpenDoc={openPaneFromSummary} onAskSection={askSection}
                              targetSectionId={chatTargetSection?.id ?? null} chatHref={`#${chatId}`} onGoToChat={goToChat} />
          : summary
          ? <ClientMarkdown markdown={summary.markdown || "*아직 작성 전*"} docPath={summary.path} onOpenDoc={openPaneFromSummary} />
          : <p className={styles.empty}>아직 작성 전 — push하면 이곳에 나타난다.</p>}
      </section>
      {/* 창이 열린 동안 원래 칸은 숨길 뿐 — 같은 퀴즈 · 채팅이 살아 있어 닫으면 쓰던 그대로 돌아온다 */}
      <div className={styles.side} hidden={paneOpen}>
        <section aria-label="퀴즈" className={styles.quiz}>
          <QuizRecordContext.Provider value={reportQuizRecord}>{quiz}</QuizRecordContext.Provider>
        </section>
        {practice}
        <section id={chatId} ref={chatRef} aria-label="문서에게 질문" className={styles.chat}>
          {chatDocPath
            ? <ChatPanel docPath={chatDocPath} fillContainer knowsProgress={quizRecordDocPath === chatDocPath}
                         targetSection={chatTargetSection} onClearTargetSection={clearChatTarget} focusRequest={chatFocusRequest} />
            : <p className={styles.empty}>정리 문서가 없어 질문할 수 없습니다.</p>}
        </section>
      </div>
      {summary && paneRequest !== null && (
        <section ref={paneRef} className={styles.pane}>
          <PaneDocHead path={panePath} onClose={closePane} closeButtonRef={closeButtonRef} />
          <div className={styles.paneBody}>
            <PaneDocBody doc={paneDoc} path={panePath} onRetry={() => fetchDoc(paneRequest)} onOpenDoc={openPane} />
          </div>
          {!paneDoc?.loading && !paneDoc?.error && (
            <QuizChatTabs key={panePath} leftDocPath={summary.path} rightDocPath={panePath} className={styles.paneTabs} />
          )}
        </section>
      )}
      {summary && <div className={styles.history}><DocHistory docPath={summary.path} /></div>}
    </div>
  );
}

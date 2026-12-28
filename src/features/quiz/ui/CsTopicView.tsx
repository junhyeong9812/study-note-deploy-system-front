"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import { usePaneDocs, PaneDocHead, PaneDocBody } from "@/features/wiki/ui/PaneDoc";
import QuizChatTabs from "@/features/wiki/ui/QuizChatTabs";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import DocHistory from "@/features/history/ui/DocHistory";
import type { SummarySection } from "@/features/quiz/lib/summarySections";
import SectionedSummary, { type ChatTargetSection } from "@/features/quiz/ui/SectionedSummary";
import { readSummaryOpen, saveSummaryOpen } from "@/features/quiz/lib/summaryFold";
import { PracticeCountContext } from "@/features/practice/ui/PracticeCountContext";
import { useSheet } from "@/shared/ui/useSheet";
import { QuizRecordContext, type QuizAnsweredCount } from "./QuizRecordContext";
import { ContentsSheet, InlineContents, TreeContents } from "./TopicContents";
import TopicDock, { type TopicSheet, type TopicView } from "./TopicDock";
import styles from "./CsTopicView.module.css";

/** cs 주제 화면의 props — 정리 문서만 받는다. 질문 · 정답 문서의 본문을 받는 칸은 없다. */
export interface CsTopicViewProps {
  title: string;                                           // 주제 이름(제목)
  summary: { path: string; markdown: string } | null;      // 정리 문서 — 없으면 "아직 작성 전"
  sections?: SummarySection[] | null;                      // 정리 문서의 절 — 있으면 절마다(목차 · "이 절에 질문"), 없으면 한 덩어리
  quiz: ReactNode;                                         // 퀴즈의 영역에 그릴 것(04c 의 퀴즈 컴포넌트)
  chatDocPath: string | null;                              // 질문 칸(채팅)의 대상 문서 — 정리 문서
  practice?: ReactNode;                                    // 실습 영역(문제 목록) — 영역은 그리는 쪽이 스스로 만든다(문제가 없으면 아무것도)
  pathLine?: ReactNode;                                    // 제목 위의 학습 경로 줄(nav)과 제목 줄 오른쪽의 단계 학습 링크(p) — 경로 밖의 주제면 없다
}

/** 정리 글 안의 링크 — 목차 · 알림의 링크는 세지 않는다(목차는 폭에 따라 자리를 옮긴다) */
const SUMMARY_LINKS = ".markdown a";

/** 읽던 자리 — 화면의 위에 걸린 절과 그 안의 비율. 폭이 바뀌어 글의 길이가 달라져도 같은 데로 돌아간다(같은 폭이면 스크롤 값 그대로) */
interface ReadingPlace { element: Element; ratio: number; scrollTop: number; width: number }

function readingPlaceIn(summary: HTMLElement | null): ReadingPlace | null {
  if (summary === null || summary.getClientRects().length === 0) return null;
  const readingLine = window.innerHeight / 4;
  const element = Array.from(summary.querySelectorAll('section[id^="s-"]')).findLast((section) => section.getBoundingClientRect().top <= readingLine) ?? summary;
  const { top, height } = element.getBoundingClientRect();
  return { element, ratio: height > 0 ? (readingLine - top) / height : 0, scrollTop: window.scrollY, width: window.innerWidth };
}

function scrollTopOf(place: ReadingPlace | null): number {
  if (place === null) return 0;
  if (place.width === window.innerWidth) return place.scrollTop;
  const { top, height } = place.element.getBoundingClientRect();
  return Math.max(0, window.scrollY + top + place.ratio * height - window.innerHeight / 4);
}

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** cs 주제 화면 — 정리 글(접을 수 있음) · 퀴즈 · 실습 · 질문 칸 · 정리 글의 변경 이력. DOM 순서 = 글 → 퀴즈 → 실습 → 질문 칸 → 변경 이력
 *  (변경 이력은 끝에 둔다 — 키보드 순서 접기 단추 → 퀴즈 → 질문 칸을 바꾸지 않게. 정답 글의 이력은 열지 않는다).
 *  큰 화면은 정리 글 | 오른쪽 열(위 퀴즈 · 실습 · 아래 질문 칸 — 질문 칸을 펴면 퀴즈는 칸만 남기고 실습은 감춘다).
 *  좁은 화면(<1200)은 한 번에 하나 — 아래 막대로 글 · 퀴즈 · 실습을 오가고, 목차와 질문 칸은 시트로 연다. 모두 감출 뿐 살려 둔다(CsTopicView.module.css).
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
      setView("article");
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

  // 좁은 화면 — 보는 것과 열린 시트. 큰 화면에서는 쓰지 않는다. 폭은 셸이 알린다(셸이 없으면 막대 없이 세로 한 줄)
  const layout = useLayout();
  const compact = layout?.compact === true;
  const [view, setView] = useState<TopicView>("article");
  const [openedSheet, setSheet] = useState<TopicSheet | null>(null);
  const sheet = compact ? openedSheet : null;
  const closeSheet = useCallback(() => setSheet(null), []);
  const treeDrawerOpen = layout?.drawerOpen ?? false;
  useEffect(() => { setSheet(null); }, [compact, treeDrawerOpen]);   // 폭이 바뀌거나 트리 드로어를 열면 시트는 닫힌다(겹치지 않게)
  // 보는 것을 바꾸면 그 화면의 처음으로, 글로 돌아오면 읽던 자리로
  const readingPlaceRef = useRef<ReadingPlace | null>(null);
  const scrollPendingRef = useRef(false);
  const showView = useCallback((next: TopicView) => {
    readingPlaceRef.current = readingPlaceIn(summaryRef.current) ?? readingPlaceRef.current;   // 글이 가려져 있으면 전의 자리를 그대로 쥔다
    scrollPendingRef.current = true;
    setView(next);
  }, []);
  useLayoutEffect(() => {
    if (!scrollPendingRef.current) return;
    scrollPendingRef.current = false;
    window.scrollTo?.(0, view === "article" ? scrollTopOf(readingPlaceRef.current) : 0);
  }, [view, summaryOpen]);
  // 넓어지면 글이 함께 보인다 — 퀴즈 · 실습을 보던 중이었으면 읽던 자리로. 다시 좁아졌을 때도 넓은 화면에서 읽던 글이 남는다
  useEffect(() => {
    if (compact || view === "article") return;
    scrollPendingRef.current = true;
    setView("article");
  }, [compact, view]);
  useEffect(() => { readingPlaceRef.current = null; }, [chatDocPath]);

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
      summaryRef.current?.querySelectorAll<HTMLElement>(SUMMARY_LINKS)[openerLinkIndexRef.current]?.focus();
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
  const [quizCount, setQuizCount] = useState<QuizAnsweredCount | null>(null);
  const reportQuizRecord = useCallback((hasQuizRecord: boolean, count: QuizAnsweredCount | null) => {
    setQuizRecordDocPath(hasQuizRecord ? chatDocPath : null);
    setQuizCount(count);
  }, [chatDocPath]);
  const [practiceCount, setPracticeCount] = useState(0);

  // 큰 화면의 질문 칸 — 처음은 제목과 입력 줄만. 질문을 보내거나 · 절을 대상으로 정하거나 · 펼치기를 누르면 편다
  const [chatOpen, setChatOpen] = useState(false);
  // 채팅의 대상 절("이 절에 질문") — 질문 칸이 요청에 `section_id` 를 싣는다. 다른 글(주제)로 옮기면 놓는다(그린 동안에 맞춰 — 옛 대상이 한 순간도 남지 않게)
  const [chatTargetSection, setChatTargetSection] = useState<ChatTargetSection | null>(null);
  const [chatTargetDocPath, setChatTargetDocPath] = useState(chatDocPath);
  if (chatTargetDocPath !== chatDocPath) {
    setChatTargetDocPath(chatDocPath);
    setChatTargetSection(null);
    setChatOpen(false);
    setView("article");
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
    setChatOpen(true);
    setSheet("chat");
    setChatFocusRequest((count) => count + 1);
  }, [closePane]);
  // "질문 칸으로 가기" — 이때만 질문 칸으로 스크롤한다
  const goToChat = useCallback(() => {
    openerLinkIndexRef.current = -1;
    closePane();   // 창에 가려 있으면 갈 곳이 없다
    setChatOpen(true);
    setSheet("chat");
    chatRef.current?.scrollIntoView?.({ block: "nearest" });
    setChatFocusRequest((count) => count + 1);
  }, [closePane]);
  useSheet(chatRef, sheet === "chat", closeSheet);
  const clearChatTarget = useCallback(() => setChatTargetSection(null), []);

  const toggleSummary = () => {
    const next = !summaryOpen;
    setSummaryOpen(next);
    if (!next) readingPlaceRef.current = null;   // 다시 펴면 글의 처음부터 — 막대의 "글"로 펴도 제목 옆 단추로 편 것과 같게
    saveSummaryOpen(browserStorage(), next);
  };

  const shownView: TopicView = view === "article" && !summaryOpen ? "quiz" : view;   // 정리를 가리면 글 자리에 퀴즈가 선다
  const pickInDock = (target: TopicView | "chat") => {
    if (target === "chat") { setSheet((opened) => (opened === "chat" ? null : "chat")); return; }
    if (target === "article" && !summaryOpen) toggleSummary();   // 가려 둔 정리를 펴서 보인다
    else if (target === shownView) {
      setSheet(target === "article" && sheet === null && summary && sections ? "contents" : null);
      return;
    }
    setSheet(null);
    showView(target);
  };

  // 목차의 자리 — 트리가 열린 큰 화면은 트리 칸의 아래, 좁은 화면은 시트, 그 밖은 글 머리의 접는 상자(감추는 것은 CSS)
  const showInTreeFoot = layout?.showInTreeFoot;
  const hasSummary = summary !== null;
  useEffect(() => {
    if (!showInTreeFoot || !hasSummary || !sections || !summaryOpen) return;
    showInTreeFoot(<TreeContents sections={sections} />);
    return () => showInTreeFoot(null);
  }, [showInTreeFoot, hasSummary, sections, summaryOpen]);

  // 한 덩어리의 글 — 막대 · 시트가 바뀌어도 다시 그리지 않는다(SectionedSummary 의 memo 와 같은 까닭)
  const wholeSummary = useMemo(
    () => summary && <ClientMarkdown markdown={summary.markdown || "*아직 작성 전*"} docPath={summary.path} onOpenDoc={openPaneFromSummary} />,
    [summary, openPaneFromSummary],
  );

  return (
    <div className={styles.topic} data-summary={summaryOpen ? "open" : "closed"} data-chat={chatOpen ? "open" : "closed"}
         data-docked={layout ? "" : undefined} data-tree={layout?.treeOpen ? "open" : undefined} data-view={paneOpen ? "article" : view} data-pane={paneOpen ? "open" : undefined} data-sheet={sheet ?? undefined}>
      <div className={styles.top}>
        <h1 className={styles.title}>{title}</h1>
        <button type="button" className={styles.foldButton}
                aria-expanded={summaryOpen} aria-controls={summaryId} onClick={toggleSummary}
                disabled={paneOpen}>
          <span aria-hidden="true">{summaryOpen ? "▾ " : "▸ "}</span>정리 가리고 풀기
        </button>
        {pathLine && <div className={styles.pathLine}>{pathLine}</div>}
      </div>
      {/* 누른 링크를 먼저 잡아 둔다(capture) — 그 링크가 창을 열면 닫을 때 포커스를 돌려준다 */}
      <section id={summaryId} aria-label="정리" className={styles.summary} hidden={!summaryOpen}
               ref={summaryRef} onClickCapture={(event) => {
                 const link = (event.target as Element).closest("a");
                 clickedSummaryLinkIndexRef.current = link ? Array.from(event.currentTarget.querySelectorAll(SUMMARY_LINKS)).indexOf(link) : -1;
               }}>
        {summary && sections
          ? <>
              <InlineContents sections={sections} />
              <SectionedSummary sections={sections} docPath={summary.path} onOpenDoc={openPaneFromSummary} onAskSection={askSection}
                                targetSectionId={chatTargetSection?.id ?? null} chatHref={`#${chatId}`} onGoToChat={goToChat} />
            </>
          : wholeSummary ?? <p className={styles.empty}>아직 작성 전 — push하면 이곳에 나타난다.</p>}
      </section>
      {/* 창이 열린 동안 원래 칸은 숨길 뿐 — 같은 퀴즈 · 채팅이 살아 있어 닫으면 쓰던 그대로 돌아온다 */}
      <div className={styles.side} hidden={paneOpen}>
        <section aria-label="퀴즈" className={styles.quiz}>
          <QuizRecordContext.Provider value={reportQuizRecord}>{quiz}</QuizRecordContext.Provider>
        </section>
        <PracticeCountContext.Provider value={setPracticeCount}>{practice}</PracticeCountContext.Provider>
        <section id={chatId} ref={chatRef} aria-label="문서에게 질문" className={styles.chat}
                 role={sheet === "chat" ? "dialog" : undefined} aria-modal={sheet === "chat" ? true : undefined}>
          {chatDocPath
            ? <ChatPanel docPath={chatDocPath} knowsProgress={quizRecordDocPath === chatDocPath}
                         targetSection={chatTargetSection} onClearTargetSection={clearChatTarget} focusRequest={chatFocusRequest}
                         fold={compact ? undefined : { open: chatOpen, onChange: setChatOpen }} onClose={sheet === "chat" ? closeSheet : undefined} />
            : <p className={styles.empty}>정리 문서가 없어 질문할 수 없습니다.</p>}
          {!chatDocPath && sheet === "chat" && <button type="button" className={styles.sheetClose} onClick={closeSheet}>닫기</button>}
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
      {compact && !paneOpen && (
        <TopicDock view={shownView} sheet={sheet} sections={summary && sections ? sections : null} quizCount={quizCount} practiceCount={practiceCount} onPick={pickInDock} />
      )}
      {sheet === "contents" && sections && <ContentsSheet sections={sections} onClose={closeSheet} />}
      {sheet !== null && <div className={styles.backdrop} onClick={closeSheet} aria-hidden="true" />}
    </div>
  );
}

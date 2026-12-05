"use client";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import ClientMarkdown from "@/features/wiki/ui/ClientMarkdown";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import QuizPanel from "@/features/quiz/ui/QuizPanel";
import { quizTopicOfDocPath } from "@/features/quiz/lib/csTopic";
import { useLayout } from "@/features/layout/ui/LayoutContext";
import { openLink, closeTop, visiblePanes } from "@/features/wiki/lib/paneStack";
import styles from "./PaneReader.module.css";

type DocState = { markdown: string; loading: boolean; error?: string; path?: string };   // path = 실제 글(중계가 주제 링크에 대표 글을 답하면 요청과 다르다)

/** 스택 기반 2-pane 리더 — 단일 문서 보기에서 내부 링크를 옆 pane에 연다.
 * 초기 pane(A)는 SSR 콘텐츠 재사용, 이후 pane은 /api/doc 클라 fetch. 스택은 클라 상태(URL 미동기화).
 * 좁은 폭(모바일 <720)에서는 CSS가 왼쪽 pane을 숨겨 top 하나만 표시 — 보이는 pane = 오른쪽이라 링크는 push. */
export default function PaneReader({ initialPath, initialMarkdown }: {
  initialPath: string;
  initialMarkdown: string;
}) {
  const layout = useLayout();
  const [stack, setStack] = useState<string[]>([initialPath]);
  const [docs, setDocs] = useState<Record<string, DocState>>({
    [initialPath]: { markdown: initialMarkdown, loading: false },
  });
  const requested = useRef<Set<string>>(new Set([initialPath]));   // 요청/로드된 path (중복 fetch 차단)

  const fetchDoc = useCallback((path: string) => {
    requested.current.add(path);
    setDocs((prev) => ({ ...prev, [path]: { markdown: "", loading: true } }));
    fetch(`/api/doc?path=${encodeURIComponent(path)}`)
      .then(async (response) => {
        const body = await response.json();
        if (body?.success) return { markdown: body.data.markdown as string, docPath: (body.data.path as string | undefined) ?? path };
        throw new Error(body?.error?.code ?? "load_failed");
      })
      .then(({ markdown, docPath }) => setDocs((current) => ({ ...current, [path]: { markdown, loading: false, path: docPath } })))
      .catch((error) => {
        requested.current.delete(path);   // 에러는 재시도 가능하게 요청기록 해제 (F5)
        setDocs((current) => ({ ...current, [path]: { markdown: "", loading: false, error: String(error.message ?? error) } }));
      });
  }, []);

  const ensureDoc = useCallback((path: string) => {
    if (!requested.current.has(path)) fetchDoc(path);   // 부수효과를 업데이터 밖에서 (F4)
  }, [fetchDoc]);

  const openDoc = useCallback((paneIndex: number, path: string) => {
    ensureDoc(path);
    setStack((current) => openLink(current, paneIndex, path));
  }, [ensureDoc]);

  const close = useCallback(() => setStack((current) => closeTop(current)), []);

  // ESC = 오른쪽(top) pane 닫기 — 좁은 화면 드로어가 열려 있으면 드로어가 우선(LayoutShell이 닫음)
  const drawerOpenRef = useRef(false);
  useEffect(() => { drawerOpenRef.current = layout?.drawerOpen ?? false; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !drawerOpenRef.current) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const panes = visiblePanes(stack);

  // 단일 보기의 챗은 LayoutShell 소유 — 오른쪽(top) pane 문서와 분할 여부만 보고 (design.md §6). 분할 중의 챗은 맨 위 창 안(QuizChatTabs)
  // 스택은 요청 경로를 키로 쥐고, 그리는 · 알리는 경로는 실제 글 — 불러오는 동안은 실제 글을 몰라 직전 글을 그대로 둔다(분할은 바로)
  const actualPath = (path: string) => docs[path]?.path ?? path;
  const topRequest = panes[panes.length - 1] ?? null;
  const topLoading = topRequest !== null && docs[topRequest]?.loading === true;
  const topDoc = topRequest === null ? null : actualPath(topRequest);
  const reportPane = layout?.reportPane;
  const stackSplit = stack.length > 1;   // 분할 = 스택 기준(좁은 화면에서 1개만 보여도 분할)
  const reportedDoc = useRef<string | null>(null);
  useEffect(() => {
    if (!topLoading) reportedDoc.current = topDoc;
    reportPane?.(reportedDoc.current, stackSplit);
  }, [reportPane, topDoc, stackSplit, topLoading]);
  useEffect(() => () => { reportPane?.(null, false); }, [reportPane]);

  return (
    <div className={styles.reader}>
      {panes.map((requestPath, index) => {
        const doc = docs[requestPath];
        const path = actualPath(requestPath);
        const isTop = index === panes.length - 1;
        const wikiHref = "/wiki/" + path.replace(/\.md$/, "");
        const withTabs = isTop && panes.length > 1;   // 분할 중 맨 위(오른쪽) 창 = 글 | 질문 · 채팅의 두 단
        const paneClass = [styles.pane, isTop ? "" : styles.back, withTabs ? styles.split : ""].filter(Boolean).join(" ");
        return (
          <section key={requestPath + index} className={paneClass}>
            <div className={styles.head}>
              <span className={styles.path}>{path.replace(/\.md$/, "")}</span>
              {/* 스택 기준 — 모바일(1개 표시)에서도 이전 문서로 돌아갈 수 있게 */}
              {stackSplit && isTop && (
                <button onClick={close} className={styles.close} aria-label="닫기 (ESC)" title="닫기 (ESC)">
                  ✕
                </button>
              )}
            </div>
            <div className={styles.body}>
              {doc?.loading ? (
                <p className={styles.status}>불러오는 중…</p>
              ) : doc?.error ? (
                <p className={styles.status}>
                  문서를 열 수 없습니다 ({doc.error}).{" "}
                  <a href="#" onClick={(e) => { e.preventDefault(); fetchDoc(requestPath); }}>다시 시도</a>
                  {" · "}
                  <a href={wikiHref}>페이지에서 열기</a>
                </p>
              ) : (
                <ClientMarkdown markdown={doc?.markdown ?? ""} docPath={path}
                                onOpenDoc={(next) => openDoc(index, next)} />
              )}
            </div>
            {withTabs && !doc?.loading && !doc?.error && (
              <QuizChatTabs key={`${actualPath(panes[0])}|${path}`} leftDocPath={actualPath(panes[0])} rightDocPath={path} />
            )}
          </section>
        );
      })}
    </div>
  );
}

type QuizChatTab = "quiz" | "chat";

/** 분할 창 안의 질문 · 채팅 — 왼쪽 글(A) · 오른쪽 글(B)은 실제 글. 창의 짝이 바뀌면(key) 처음 상태로 다시 시작한다.
 *  질문: 퀴즈가 되는 글(A → B)마다 단추, 처음은 B(안 되면 A) · 둘 다 안 되면 탭이 없다. 채팅: 기록은 B 에 붙고 A 를 함께 실어 묻는다. */
function QuizChatTabs({ leftDocPath, rightDocPath }: { leftDocPath: string; rightDocPath: string }) {
  const choices = [leftDocPath, rightDocPath]
    .map((docPath) => quizTopicOfDocPath(docPath))
    .filter((topic, index, all): topic is string => topic !== null && all.indexOf(topic) === index);
  const [quizTopic, setQuizTopic] = useState<string | null>(() => choices.at(-1) ?? null);
  const tabs: QuizChatTab[] = choices.length > 0 ? ["quiz", "chat"] : ["chat"];
  const [active, setActive] = useState<QuizChatTab>(tabs[0]);
  // 채팅은 처음 고를 때 그리고 그 뒤로는 살려 둔다 — 채팅을 쓰지 않으면 기록 · 주인 요청을 내지 않는다
  const [chatOpened, setChatOpened] = useState(false);
  const select = (tab: QuizChatTab) => {
    setActive(tab);
    if (tab === "chat") setChatOpened(true);
  };
  const baseId = useId();
  const tabId = (tab: QuizChatTab) => `${baseId}-${tab}`;
  const panelId = (tab: QuizChatTab) => `${baseId}-${tab}-panel`;

  // 화살표 키로 옆 탭 — 탭 목록의 흔한 조작
  const onTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(active) + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    select(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <div className={styles.tabs}>
      <div role="tablist" aria-label="질문과 채팅" className={styles.tabList}>
        {tabs.map((tab) => (
          <button key={tab} type="button" role="tab" id={tabId(tab)} aria-selected={tab === active} aria-controls={panelId(tab)}
                  tabIndex={tab === active ? 0 : -1} className={styles.tab} onClick={() => select(tab)} onKeyDown={onTabKey}>
            {tab === "quiz" ? "질문" : "채팅"}
          </button>
        ))}
      </div>
      {/* 연 탭은 살려 둔다 — 고르지 않은 쪽은 숨길 뿐(쓰던 퀴즈 답 · 받던 채팅 답이 남는다) */}
      {quizTopic !== null && (
        <div role="tabpanel" id={panelId("quiz")} aria-labelledby={tabId("quiz")} hidden={active !== "quiz"}
             className={styles.quizPanel}>
          <div role="group" aria-label="퀴즈를 풀 글" className={styles.quizChoices}>
            {choices.map((topic) => (
              <button key={topic} type="button" aria-pressed={topic === quizTopic} className={styles.quizChoice}
                      onClick={() => setQuizTopic(topic)}>
                {topic.slice(topic.lastIndexOf("/") + 1)}
              </button>
            ))}
          </div>
          <QuizPanel topic={quizTopic} />
        </div>
      )}
      <div role="tabpanel" id={panelId("chat")} aria-labelledby={tabId("chat")} hidden={active !== "chat"}
           className={styles.chatPanel}>
        {(chatOpened || active === "chat") && (
          <ChatPanel docPath={rightDocPath} companionDocPath={leftDocPath === rightDocPath ? undefined : leftDocPath} fillContainer />
        )}
      </div>
    </div>
  );
}

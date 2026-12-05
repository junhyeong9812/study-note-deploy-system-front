"use client";
import { useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import ChatPanel from "@/features/chat/ui/ChatPanel";
import QuizPanel from "@/features/quiz/ui/QuizPanel";
import { quizTopicOfDocPath } from "@/features/quiz/lib/csTopic";
import styles from "./QuizChatTabs.module.css";

type QuizChatTab = "quiz" | "chat";

/** 창 안의 질문 · 채팅 — 왼쪽 글(A) · 오른쪽 글(B)은 실제 글. 창의 짝이 바뀌면(key) 처음 상태로 다시 시작한다.
 *  질문: 퀴즈가 되는 글(A → B)마다 단추, 처음은 B(안 되면 A) · 둘 다 안 되면 탭이 없다. 채팅: 기록은 B 에 붙고 A 를 함께 실어 묻는다.
 *  분할 리더(A = 왼쪽 창의 글) · cs 주제 페이지의 B 창(A = 정리 글)이 함께 쓴다. 자리의 크기(className)는 그리는 쪽이 정한다. */
export default function QuizChatTabs({ leftDocPath, rightDocPath, className }: {
  leftDocPath: string;
  rightDocPath: string;
  className?: string;
}) {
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
    <div className={[styles.tabs, className].filter(Boolean).join(" ")}>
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

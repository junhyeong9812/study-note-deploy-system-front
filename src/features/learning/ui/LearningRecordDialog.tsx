"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import {
  HISTORY_DAYS, dayLabel, dayRecordText, historyBars, loadBrowserLearningPath, loadBrowserLearningPaths, type LearningHistoryData,
} from "@/features/learning/lib/learningHistory";
import type { LearningPathsData, LearningTopic, LearningTopicState } from "@/features/learning/lib/learningPaths";
import HistoryBarChart from "./HistoryBarChart";
import styles from "./LearningRecord.module.css";

export type LearningRecordTab = "record" | "paths" | "me";

/** 모달 안에서 Tab 으로 닿는 것 — 고르지 않은 탭(tabindex -1)은 빠진다 */
const FOCUSABLE_SELECTOR = 'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

const TABS: { tab: LearningRecordTab; label: string }[] = [
  { tab: "record", label: "기록" }, { tab: "paths", label: "경로" }, { tab: "me", label: "나" },
];

/** 공부 기록의 모달 — 탭 "기록"(최근 12주의 막대 · 날짜별 목록) · "경로"(Part 마다 경로의 진행 — 처음 고를 때 경로 전체를 부른다) · "나".
 *  머리띠 안에 그린다(화면에 고정 — 열린 동안 머리띠가 드로어 위로 올라선다: Header.module.css). 닫기 = 단추 · Esc(window 의 capture 에서 가로챈다 · 한글 조합 중은 무시) · 배경 · Tab 은 안에서 돈다 — 닫힌 뒤의 포커스는 부르는 쪽(onClose)이 돌린다.
 *  열린 동안 뒤의 쪽은 스크롤되지 않는다(body 의 overflow — 닫으면 원래 값). */
export default function LearningRecordDialog({ history, initialTab, onClose }: {
  history: LearningHistoryData;
  initialTab: LearningRecordTab;
  onClose: () => void;
}) {
  const [active, setActive] = useState<LearningRecordTab>(initialTab);
  const [pathsOpened, setPathsOpened] = useState(initialTab === "paths");
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const baseId = useId();
  const tabId = (tab: LearningRecordTab) => `${baseId}-${tab}`;
  const panelId = (tab: LearningRecordTab) => `${baseId}-${tab}-panel`;
  const titleId = `${baseId}-title`;

  useEffect(() => {
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Esc 는 window 의 capture 단계에서 먼저 받아 다른 리스너(뒤의 창 · 드로어의 Esc)에 닿지 않게 한다 — 모달만 닫힌다.
    // 포커스가 모달 밖(body)으로 빠져도 닿는다. 한글 조합 중이면 가로채지 않는다
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopImmediatePropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const select = (tab: LearningRecordTab) => {
    setActive(tab);
    if (tab === "paths") setPathsOpened(true);
  };
  // 화살표 키로 옆 탭 — 탭 목록의 흔한 조작(QuizChatTabs 와 같다)
  const onTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = TABS.findIndex((entry) => entry.tab === active);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].tab;
    select(next);
    document.getElementById(tabId(next))?.focus();
  };

  // 포커스 가두기 — 열린 동안 Tab · Shift+Tab 이 모달 안에서 돈다(포커스할 수 있는 처음 · 끝만 본다)
  const onDialogKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((element) => element.closest("[hidden]") === null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = document.activeElement;
    if (event.shiftKey && (current === first || current === event.currentTarget)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.backdrop} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={styles.dialog} onKeyDown={onDialogKey}>
        <div className={styles.dialogHead}>
          <h2 id={titleId} className={styles.dialogTitle}>공부 기록</h2>
          <button ref={closeButtonRef} type="button" className={styles.closeButton} onClick={onClose}>닫기</button>
        </div>
        <div role="tablist" aria-label="공부 기록의 보기" className={styles.tabList}>
          {TABS.map(({ tab, label }) => (
            <button key={tab} type="button" role="tab" id={tabId(tab)} aria-selected={tab === active}
                    aria-controls={tab === active ? panelId(tab) : undefined}
                    tabIndex={tab === active ? 0 : -1} className={styles.tab} onClick={() => select(tab)} onKeyDown={onTabKey}>
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={panelId(active)} aria-labelledby={tabId(active)} className={styles.panel}>
          {active === "record" && <RecordTab history={history} />}
          {/* 경로 탭은 처음 고를 때 그리고 그 뒤로는 살려 둔다 — 다시 골라도 경로를 다시 부르지 않는다 */}
          {pathsOpened && <div hidden={active !== "paths"}><PathsTab /></div>}
          {active === "me" && <MeTab history={history} />}
        </div>
        <div className={styles.dialogFoot}>
          <Link href="/learn" onClick={onClose}>전체 보기</Link>
        </div>
      </div>
    </div>
  );
}

function RecordTab({ history }: { history: LearningHistoryData }) {
  return (
    <>
      <HistoryBarChart bars={historyBars(history, HISTORY_DAYS)} label="최근 12주의 공부량" maxHeightPixels={48}
                       className={styles.dialogChart} />
      {history.days.length === 0 ? (
        <p className={styles.quiet}>아직 기록이 없습니다.</p>
      ) : (
        <ol className={styles.days}>
          {history.days.map((day) => (
            <li key={day.date} className={styles.day}>
              <div className={styles.dayHead}>
                <span className={styles.dayDate}>{dayLabel(day.date)}</span>
                <span>{dayRecordText(day.answered, day.read ?? 0, day.correct)}</span>
              </div>
              <ul className={styles.dayTopics}>
                {day.topics.map((topic) => (
                  <li key={topic.topic}>
                    <Link href={`/wiki/${topic.topic}`}>{topic.name}</Link>
                    {` ${topic.answered} 가운데 ${topic.correct} 맞음`}
                  </li>
                ))}
              </ul>
              {day.completed.length > 0 && (
                <p className={styles.dayCompleted}>{`끝냄: ${day.completed.map((topic) => topic.name).join(", ")}`}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

type Loading<T> = { kind: "loading" } | { kind: "failed" } | { kind: "loaded"; data: T };

function PathsTab() {
  const [paths, setPaths] = useState<Loading<LearningPathsData>>({ kind: "loading" });
  useEffect(() => {
    let active = true;
    void loadBrowserLearningPaths().then((data) => {
      if (active) setPaths(data === null ? { kind: "failed" } : { kind: "loaded", data });
    });
    return () => { active = false; };
  }, []);

  if (paths.kind === "loading") return <p className={styles.quiet}>불러오는 중…</p>;
  if (paths.kind === "failed") return <p className={styles.quiet}>불러오지 못했습니다.</p>;
  return (
    <>
      {paths.data.groups.map((group) => (
        <section key={group.id} className={styles.group}>
          <h3 className={styles.groupTitle}>{group.title}</h3>
          <ul className={styles.paths}>
            {group.paths.map((path) => (
              <PathRow key={path.id} id={path.id} name={path.name} total={path.topics_total} completed={path.topics_completed} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const STATE_MARKS: Record<LearningTopicState, { mark: string; label: string }> = {
  completed: { mark: "●", label: "끝냄" },
  in_progress: { mark: "◐", label: "진행 중" },
  not_started: { mark: "○", label: "시작 전" },
  no_quiz: { mark: "–", label: "퀴즈 없음" },
};

/** 읽을 글(kind reading)의 단계 — 점은 같고 글자만 "읽음" · "읽기 전" */
function stepMark(topic: LearningTopic): { mark: string; label: string } {
  const state = STATE_MARKS[topic.state] ?? STATE_MARKS.not_started;
  if (topic.kind !== "reading") return state;
  return { mark: state.mark, label: topic.state === "completed" ? "읽음" : "읽기 전" };
}

/** 경로 한 줄 — 이름 · "N 가운데 M" · 진행 막대 · "단계 보기"(처음 펼칠 때 그 경로의 주제를 부른다) */
function PathRow({ id, name, total, completed }: { id: string; name: string; total: number; completed: number }) {
  const [expanded, setExpanded] = useState(false);
  const [topics, setTopics] = useState<Loading<LearningTopic[]> | null>(null);
  const stepsId = useId();

  const toggle = () => {
    const opening = !expanded;
    setExpanded(opening);
    // 처음 펼칠 때 · 앞서 실패했을 때만 부른다
    if (!opening || (topics !== null && topics.kind !== "failed")) return;
    setTopics({ kind: "loading" });
    void loadBrowserLearningPath(id).then((data) => setTopics(data === null ? { kind: "failed" } : { kind: "loaded", data: data.topics }));
  };

  return (
    <li className={styles.pathRow}>
      <div className={styles.pathHead}>
        <span className={styles.pathRowName}>{name}</span>
        <span className={styles.quiet}>{`${total} 가운데 ${completed}`}</span>
        <button type="button" className={styles.stepsButton} aria-expanded={expanded} aria-controls={stepsId} onClick={toggle}>
          단계 보기
        </button>
      </div>
      <div role="progressbar" aria-label={`${name}의 진행`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}
           className={styles.pathBar}>
        <div className={styles.pathBarFill} style={{ width: `${total > 0 ? (completed / total) * 100 : 0}%` }} />
      </div>
      {expanded && (
        <div id={stepsId}>
          {topics === null || topics.kind === "loading" ? (
            <p className={styles.quiet}>불러오는 중…</p>
          ) : topics.kind === "failed" ? (
            <p className={styles.quiet}>불러오지 못했습니다.</p>
          ) : (
            <ol className={styles.steps}>
              {topics.data.map((topic) => {
                const state = stepMark(topic);
                return (
                  <li key={topic.topic} aria-label={`${topic.name}: ${state.label}`} title={topic.name}
                      data-state={topic.state} className={styles.step}>
                    {state.mark}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}

function MeTab({ history }: { history: LearningHistoryData }) {
  return (
    <>
      <p className={styles.meLabel}>{`세션 ${history.visitor_label ?? "없음"}`}</p>
      <p className={styles.quiet}>이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다.</p>
    </>
  );
}

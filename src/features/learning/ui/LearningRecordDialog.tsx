"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import GitRecordEntry from "@/features/git-record/ui/GitRecordEntry";
import { withdrawAccount, type Account, type WithdrawalResult } from "@/shared/lib/account";
import {
  HISTORY_DAYS, dayLabel, dayRecordText, forgetLearningHistory, historyBars, loadBrowserLearningPath, loadBrowserLearningPaths, type LearningHistoryData,
} from "@/features/learning/lib/learningHistory";
import type { LearningPathsData, LearningTopic, LearningTopicState } from "@/features/learning/lib/learningPaths";
import NumberCell, { type NumberCellState } from "@/shared/ui/NumberCell";
import button from "@/shared/ui/button.module.css";
import HistoryBarChart from "./HistoryBarChart";
import styles from "./LearningRecord.module.css";

export type LearningRecordTab = "record" | "paths" | "me";

/** 모달 안에서 Tab 으로 닿는 것 — 고르지 않은 탭(tabindex -1)은 빠진다 */
const FOCUSABLE_SELECTOR = 'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

const TABS: { tab: LearningRecordTab; label: string }[] = [
  { tab: "record", label: "기록" }, { tab: "paths", label: "경로" }, { tab: "me", label: "나" },
];

/** 공부 기록의 모달 — 탭 "기록"(최근 12주의 막대 · 날짜별 목록) · "경로"(Part 마다 경로의 진행 — 처음 고를 때 경로 전체를 부른다) · "나".
 *  `history` 가 null(로그인했는데 기록이 없거나 받지 못함)이면 보일 것이 없는 "기록" 탭을 두지 않는다.
 *  머리띠 안에 그린다(화면에 고정 — 열린 동안 머리띠가 드로어 위로 올라선다: Header.module.css). 닫기 = 단추 · Esc(window 의 capture 에서 가로챈다 · 한글 조합 중은 무시) · 배경 · Tab 은 안에서 돈다 — 닫힌 뒤의 포커스는 부르는 쪽(onClose)이 돌린다.
 *  탈퇴를 보내는 동안은 닫기 · 다른 탭 · 안의 링크를 막는다 — 떠나면 진행과 실패의 글이 사라지고 탈퇴를 다시 누를 수 있다.
 *  열린 동안 뒤의 쪽은 스크롤되지 않는다(body 의 overflow — 닫으면 원래 값). */
export default function LearningRecordDialog({ history, account, initialTab, onClose, onWithdrawalStart }: {
  history: LearningHistoryData | null;
  account: Account | null | undefined;
  initialTab: LearningRecordTab;
  onClose: () => void;
  /** 탈퇴를 보내기 시작함 — 부르는 쪽이 닫을 때까지 지금의 `account` 를 계속 준다 */
  onWithdrawalStart: () => void;
}) {
  const tabs = history === null ? TABS.filter(({ tab }) => tab !== "record") : TABS;
  const [active, setActive] = useState<LearningRecordTab>(initialTab);
  const [pathsOpened, setPathsOpened] = useState(initialTab === "paths");
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [withdrawing, setWithdrawing] = useState(false);
  const close = () => { if (!withdrawing) onClose(); };
  onCloseRef.current = close;
  /** 안의 링크 — 쪽을 옮기며 모달을 닫는다 */
  const followLink = (event: ReactMouseEvent) => {
    if (withdrawing) event.preventDefault();
    else onClose();
  };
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
    const index = tabs.findIndex((entry) => entry.tab === active);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length].tab;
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
    <div className={styles.backdrop} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={styles.dialog} onKeyDown={onDialogKey}>
        <div className={styles.dialogHead}>
          <h2 id={titleId} className={styles.dialogTitle}>공부 기록</h2>
          <button ref={closeButtonRef} type="button" className={styles.closeButton} disabled={withdrawing} onClick={close}>닫기</button>
        </div>
        <div role="tablist" aria-label="공부 기록의 보기" className={styles.tabList}>
          {tabs.map(({ tab, label }) => (
            <button key={tab} type="button" role="tab" id={tabId(tab)} aria-selected={tab === active}
                    aria-controls={tab === active ? panelId(tab) : undefined}
                    tabIndex={tab === active ? 0 : -1} disabled={withdrawing} className={styles.tab} onClick={() => select(tab)} onKeyDown={onTabKey}>
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={panelId(active)} aria-labelledby={tabId(active)} className={styles.panel}>
          {active === "record" && history !== null && <RecordTab history={history} />}
          {/* 경로 탭은 처음 고를 때 그리고 그 뒤로는 살려 둔다 — 다시 골라도 경로를 다시 부르지 않는다 */}
          {pathsOpened && <div hidden={active !== "paths"}><PathsTab /></div>}
          {active === "me" && <MeTab history={history} account={account} onFollowLink={followLink} onWithdrawingChange={(sending) => {
            if (sending) onWithdrawalStart();
            setWithdrawing(sending);
          }} />}
        </div>
        <div className={styles.dialogFoot}>
          <Link href="/learn" onClick={followLink}>전체 보기</Link>
        </div>
      </div>
    </div>
  );
}

function RecordTab({ history }: { history: LearningHistoryData }) {
  const bars = historyBars(history, HISTORY_DAYS);
  const [, firstMonth, firstDay] = bars[0].date.split("-").map(Number);
  const today = bars[bars.length - 1];
  return (
    <>
      <h3 className={styles.panelTitle}>최근 12주의 공부량</h3>
      <HistoryBarChart bars={bars} label="최근 12주의 공부량" maxHeightPixels={48} className={styles.dialogChart} />
      <p className={styles.chartEnds}><span>{`${firstMonth}월 ${firstDay}일`}</span><span>{`오늘 ${today.answered + today.read}개`}</span></p>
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
                <p className={styles.dayCompleted}><NumberCell state="done" />{`끝냄: ${day.completed.map((topic) => topic.name).join(", ")}`}</p>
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

const TOPIC_CELLS: Record<LearningTopicState, { state: NumberCellState; word: string }> = {
  completed: { state: "done", word: "끝냄" },
  in_progress: { state: "part", word: "진행 중" },
  not_started: { state: "left", word: "시작 전" },
  no_quiz: { state: "noQuiz", word: "퀴즈 없음" },
};

/** 주제의 칸 — 읽을 글(kind reading)은 모양은 같고 낱말만 "읽음" · "읽기 전" */
function topicCell(topic: LearningTopic): { state: NumberCellState; word: string } {
  const cell = TOPIC_CELLS[topic.state] ?? TOPIC_CELLS.not_started;
  if (topic.kind !== "reading") return cell;
  return { state: cell.state, word: topic.state === "completed" ? "읽음" : "읽기 전" };
}

/** 경로 하나의 주제마다 칸 하나 — 아래의 범례는 이 경로에 있는 상태만 */
function TopicCells({ topics }: { topics: LearningTopic[] }) {
  const cells = topics.map((topic) => ({ topic, ...topicCell(topic) }));
  const legend = new Map(cells.map(({ state, word }) => [word, state]));
  return (
    <>
      <ol className={styles.steps}>
        {cells.map(({ topic, state, word }, index) => (
          <li key={topic.topic} aria-label={`${topic.name}: ${word}`} title={topic.name}>
            <NumberCell state={state} number={index + 1} word={word} />
          </li>
        ))}
      </ol>
      <p className={styles.legend}>
        {[...legend].map(([word, state]) => <span key={word}><NumberCell state={state} />{word}</span>)}
      </p>
    </>
  );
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
            <TopicCells topics={topics.data} />
          )}
        </div>
      )}
    </li>
  );
}

/** 로그인의 시작 — 끝나면 지금 보던 곳으로 돌아온다 */
const loginAddress = () => `/api/account/login?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`;

/** "로그인" 링크 — 브라우저에서 로그인 상태를 받은 뒤에만 그린다(서버 렌더에는 없다). 라우트로 가는 링크라 `Link` 를 쓰지 않는다(미리 불러오면 로그인이 시작된다).
 *  신청을 받는 중(`applicationsOpen`)이면 누르는 것이 가입 신청이 될 수 있음을 설명에 적는다. 누르면 쥔 공부 기록을 버린다 — 돌아온 뒤 로그인 앞의 기록을 보이지 않게 */
export function LoginLink({ className, applicationsOpen = false, children }: { className?: string; applicationsOpen?: boolean; children: string }) {
  return (
    <a href={loginAddress()} className={className}
       title={applicationsOpen
         ? "처음이면 가입을 신청하게 됩니다. 승인된 뒤 로그인하면 이 브라우저의 기록이 계정으로 합쳐집니다"
         : "GitHub 로 로그인하면 이 브라우저의 기록이 계정으로 합쳐집니다"}
       onClick={(event) => {
         event.currentTarget.href = loginAddress();   // 그린 뒤 주소의 질의가 바뀌었을 수 있다
         forgetLearningHistory();
       }}>
      {children}
    </a>
  );
}

/** 로그인도 로그인 전도 아닌 때의 글 — 꺼짐이면 로그인이 없던 때의 글자 그대로, 모르면 로그인했는지를 단정하지 않는다 */
function accountStateText(account: Account | null | undefined): string {
  if (account === undefined) return "로그인 상태를 확인하는 중…";
  if (account === null) return "로그인 상태를 확인하지 못했습니다. 잠시 뒤 쪽을 새로 열어 주세요.";
  return "이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다.";
}

/** 저장하는 정보의 안내 쪽으로 — 옮기면서 모달을 닫는다 */
function DataNoticeLink({ onFollowLink }: { onFollowLink: (event: ReactMouseEvent) => void }) {
  return <Link href="/account/data-notice" onClick={onFollowLink}>저장하는 정보와 지우는 법</Link>;
}

interface MeTabActions {
  onFollowLink: (event: ReactMouseEvent) => void;
  /** 탈퇴를 보내기 시작함 · 끝남 — 모달이 그동안 닫히지 않게 */
  onWithdrawingChange: (withdrawing: boolean) => void;
}

function MeTab({ history, account, ...actions }: { history: LearningHistoryData | null; account: Account | null | undefined } & MeTabActions) {
  // 계정이 바뀌면 새로 그린다 — 앞 계정에게 물은 탈퇴의 확인이 남지 않게
  if (account?.kind === "member") return <MemberTab key={account.login} login={account.login} {...actions} />;
  const applicationsOpen = account?.kind === "anonymous" && account.applicationsOpen === true;
  return (
    <>
      <p className={styles.meLabel}>{`세션 ${history?.visitor_label ?? "없음"}`}</p>
      {account?.kind === "anonymous" ? (
        <>
          <p className={styles.quiet}>
            GitHub 로 로그인하면 이 브라우저의 퀴즈 · 학습 기록이 계정으로 합쳐집니다. 두 기기에서 같은 단계를 공부했다면 더 최근 것이 남습니다.
          </p>
          <p className={styles.quiet}>
            {"로그인하면 GitHub 계정의 번호와 이름, 처음과 마지막 로그인 시각을 저장합니다. 이것들은 '내 기록 지우기'로 지워지지 않습니다."}
          </p>
          {applicationsOpen && (
            <p className={styles.quiet}>
              처음이면 가입을 신청하게 됩니다. 승인된 뒤에 쓸 수 있고, 대기가 다 찼으면 신청을 받지 못할 수 있습니다. 신청만 해도 GitHub 계정의 번호와 이름이 저장됩니다.
            </p>
          )}
          <p className={styles.login}><LoginLink className={button.primary} applicationsOpen={applicationsOpen}>{applicationsOpen ? "GitHub 로 로그인 · 가입 신청" : "GitHub 로 로그인"}</LoginLink></p>
          {applicationsOpen && <p className={styles.quiet}><DataNoticeLink onFollowLink={actions.onFollowLink} /></p>}
        </>
      ) : (
        <p className={styles.quiet}>{accountStateText(account)}</p>
      )}
    </>
  );
}

/** 탈퇴하지 못한 까닭마다의 글 — 지워졌는지 모르는 것을 지우지 못했다고 말하지 않는다 */
const WITHDRAWAL_FAILURE_TEXTS: Record<Exclude<WithdrawalResult, "withdrawn">, string> = {
  login_required: "로그인되어 있지 않습니다. 이미 탈퇴했거나 로그아웃된 상태일 수 있습니다. 쪽을 새로 열어 확인해 주세요.",
  account_changed: "로그인한 계정이 바뀌어 탈퇴하지 않았습니다. 쪽을 새로 열어 확인해 주세요.",
  account_unknown: "로그인 상태를 확인하지 못해 탈퇴하지 않았습니다. 잠시 뒤 다시 시도해 주세요.",
  refused: "탈퇴하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  unconfirmed: "탈퇴가 끝났는지 확인하지 못했습니다. 쪽을 새로 열어 로그인 상태를 확인해 주세요.",
};

/** 로그인한 사람의 "나" 탭 — 로그아웃하거나 탈퇴하면 쥔 공부 기록을 버리고 쪽을 새로 읽는다(서버가 그린 계정의 진행도 남지 않게).
 *  탈퇴는 "내 기록 지우기"처럼 두 걸음이다: 누르면 지워질 것을 보이고, 확인에서 한 번 더 눌러야 보낸다 */
function MemberTab({ login, onFollowLink, onWithdrawingChange }: { login: string | null } & MeTabActions) {
  const [step, setStep] = useState<"idle" | "loggingOut" | "confirming" | "withdrawing">("idle");
  const [failure, setFailure] = useState<string | null>(null);
  const withdrawButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  /** 확인이 닫히면 초점을 "탈퇴" 단추로 — 초점이 있던 단추가 사라진다 */
  const focusButtonWhenIdle = useRef(false);
  const confirmationTextId = useId();

  useEffect(() => {
    // 보내는 동안은 단추가 모두 막힌다 — 초점이 모달 밖으로 빠지지 않게 확인에 둔다
    if (step === "confirming" || step === "withdrawing") confirmationRef.current?.focus();
    if (step === "idle" && focusButtonWhenIdle.current) {
      focusButtonWhenIdle.current = false;
      withdrawButtonRef.current?.focus();
    }
  }, [step]);

  const reloadWithoutRecords = () => {
    forgetLearningHistory();
    window.location.reload();
  };

  const logout = async () => {
    setFailure(null);
    setStep("loggingOut");
    const succeeded = await callQuizRoute("/api/account/logout", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    }).then(({ status }) => status === 200, () => false);
    if (!succeeded) {
      setStep("idle");
      setFailure("로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      return;
    }
    reloadWithoutRecords();
  };

  const closeConfirmation = (nextFailure: string | null) => {
    focusButtonWhenIdle.current = true;
    setStep("idle");
    setFailure(nextFailure);
  };

  const withdraw = async () => {
    setStep("withdrawing");
    onWithdrawingChange(true);
    let result: WithdrawalResult = "unconfirmed";
    let reloading = false;
    try {
      result = await withdrawAccount(login);
      if (result === "withdrawn") {
        reloadWithoutRecords();
        reloading = true;
      }
    } catch { /* 아래에서 글로 알린다 */ } finally {
      // 새로 읽는 중이 아니면 어떤 예외에도 막음을 풀고 글을 보인다
      if (!reloading) {
        const failed = result === "withdrawn" ? "unconfirmed" : result;
        // 이미 지워졌을 수 있다 — 새로 연 쪽이 쥔 옛 기록을 보이지 않게
        if (failed === "unconfirmed" || failed === "login_required") forgetLearningHistory();
        onWithdrawingChange(false);
        closeConfirmation(WITHDRAWAL_FAILURE_TEXTS[failed]);
      }
    }
  };

  return (
    <>
      <p className={styles.meLabel}>{`${login === null ? "GitHub 계정" : `GitHub ${login} `}으로 로그인함`}</p>
      <p className={styles.quiet}>
        퀴즈 · 학습 기록은 계정에 남습니다(다른 기기에서도). 대화 이력은 이 브라우저에만 7일 남습니다.
      </p>
      <GitRecordEntry className={styles.quiet} onFollowLink={onFollowLink} />
      <p className={styles.quiet}><DataNoticeLink onFollowLink={onFollowLink} /></p>
      <div className={styles.accountActions}>
        <button type="button" className={styles.closeButton} disabled={step !== "idle"} onClick={logout}>로그아웃</button>
        <button type="button" ref={withdrawButtonRef} className={styles.closeButton} disabled={step !== "idle"}
                onClick={() => { setFailure(null); setStep("confirming"); }}>
          탈퇴
        </button>
      </div>
      {(step === "confirming" || step === "withdrawing") && (
        <div role="group" aria-label="탈퇴 확인" aria-describedby={confirmationTextId} ref={confirmationRef} tabIndex={-1} className={styles.confirmation}>
          <p id={confirmationTextId}>
            {`${login === null ? "이 GitHub 계정" : `GitHub ${login} 계정`}과 모든 기기의 학습 기록(퀴즈 · 쓴 답 · 채점 · 읽음 표시)을 지우고 모든 기기에서 로그아웃합니다. `}
            <strong>되돌릴 수 없습니다.</strong>
            {" 다시 쓰려면 새로 가입을 신청해야 할 수 있고, 가입 신청을 받지 않는 때에는 다시 쓸 수 없습니다. 대화 이력은 탈퇴로 지워지지 않고 마지막 대화부터 7일 뒤에 지워집니다. 바로 지우려면 탈퇴한 뒤 화면 아래의 '내 기록 지우기'를 누르세요."}
            {" GitHub 저장소에 저장한 적이 있으면 연결만 지워지고, 올라간 파일은 그 저장소에 그대로 남습니다. GitHub 에 설치한 이 사이트의 App 은 "}
            <a href="https://github.com/settings/installations" target="_blank" rel="noopener noreferrer"
               onClick={(event) => { if (step === "withdrawing") event.preventDefault(); }}>GitHub 설정 (새 탭)</a>
            에서 지울 수 있습니다.
          </p>
          <div className={styles.accountActions}>
            {/* 보내는 동안 막는다 — 두 번 눌러도 탈퇴는 한 번 */}
            <button type="button" className={styles.closeButton} disabled={step === "withdrawing"} onClick={withdraw}>탈퇴하고 모두 지우기</button>
            <button type="button" className={styles.closeButton} disabled={step === "withdrawing"} onClick={() => closeConfirmation(null)}>그만두기</button>
          </div>
          {step === "withdrawing" && <p role="status">탈퇴하는 중…</p>}
        </div>
      )}
      {failure !== null && <p role="alert" className={styles.failure}>{failure}</p>}
    </>
  );
}

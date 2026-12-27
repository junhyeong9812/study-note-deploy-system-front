"use client";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { refreshAccount, useLatestAccount, type Account } from "@/shared/lib/account";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import {
  HEADER_BAR_DAYS, LEARNING_HISTORY_CHANGED_EVENT, cachedLearningHistory, forgetLearningHistory, historyBars, keepLearningHistory, loadLearningHistory,
  shareLearningHistory,
  type HistoryLoad,
} from "@/features/learning/lib/learningHistory";
import HistoryBarChart from "./HistoryBarChart";
import LearningRecordDialog, { LoginLink, type LearningRecordTab } from "./LearningRecordDialog";
import styles from "./LearningRecord.module.css";

/** 머리띠가 받은 공부 기록 — 응답 전은 null · 기록 있음(`loaded`) · 기록 없음 · 실패. 로그인 상태(`account`)는 응답 전이면 undefined · 확인하지 못했으면 null */
interface HeaderLearningRecordValue {
  load: HistoryLoad | null;
  account: Account | null | undefined;
  open: (tab: LearningRecordTab, opener: HTMLButtonElement) => void;
}
const HeaderLearningRecordContext = createContext<HeaderLearningRecordValue>({ load: null, account: undefined, open: () => {} });

/** 머리띠의 공부 기록 — 진행 단추(`HeaderLearningProgress`)와 사용자 표시(`HeaderUserButton`)가 머리띠의 다른 자리에서 같은 기록을 쓴다.
 *  서버 렌더에는 없다: 마운트 뒤 브라우저가 front 의 `/api/learning/history` 를 한 번 부르고(60초 안에 쥔 답이 있으면 그것을 쓴다),
 *  푸터에서 퀴즈 기록을 지우거나 글을 "다 읽음"으로 표시하면 쥔 것을 버리고 다시 부른다.
 *  공부 기록의 모달도 여기서 그린다(머리띠 안 — 감싼 것 뒤). DOM 요소를 더하지 않는다(머리띠의 두 줄은 그대로). */
export function HeaderLearningRecord({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<HistoryLoad | null>(null);
  const account = useLatestAccount();
  const [openTab, setOpenTab] = useState<LearningRecordTab | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  /** 탈퇴를 보내기 시작한 때의 계정 — 모달을 닫을 때까지 쥔다. 그 사이 상태나 기록이 바뀌어도 결과의 글이 설 자리가 남게 */
  const withdrawingAccountRef = useRef<Account | null>(null);

  useEffect(() => {
    // 지우기 · 읽음 표시의 사건으로 다시 부르면 늦게 온 앞의 답이 뒤의 답을 덮지 않게 — 마지막 조회의 답만 쓰고 쥔다
    let latestLoad = 0;
    const loadHistory = () => {
      const thisLoad = ++latestLoad;
      shareLearningHistory(null);   // 앞 화면이나 지우기 전의 답을 나눠 쓰지 않게
      void loadLearningHistory().then((loaded) => {
        if (thisLoad !== latestLoad) return;
        keepLearningHistory(loaded);
        setLoad(loaded);
        shareLearningHistory(loaded);
        // 모달이 열린 채 기록이 없어지거나 실패로 바뀌면 닫힌 것으로 — 뒤에 성공해도 저절로 다시 열리지 않는다
        if (loaded.kind !== "loaded" && withdrawingAccountRef.current === null) setOpenTab(null);
      });
    };
    const reloadAfterChange = () => {
      forgetLearningHistory();
      loadHistory();
    };
    const clearAfterDeletion = () => {
      setLoad(null);   // 지운 기록을 새 답이 올 때까지 남겨 두지 않는다
      reloadAfterChange();
    };
    const cached = cachedLearningHistory();
    if (cached === null) loadHistory();
    else {
      setLoad(cached);
      shareLearningHistory(cached);
    }
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, clearAfterDeletion);
    window.addEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    return () => {
      latestLoad = -1;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, clearAfterDeletion);
      window.removeEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    };
  }, []);

  useEffect(() => {
    const askAccount = () => { void refreshAccount(); };
    askAccount();
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, askAccount);   // 로그인한 채 기록을 지우면 로그아웃된다
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, askAccount);
  }, []);

  const open = (tab: LearningRecordTab, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setOpenTab(tab);
  };
  const close = () => {
    withdrawingAccountRef.current = null;
    setOpenTab(null);
    openerRef.current?.focus();
  };

  const dialogAccount = withdrawingAccountRef.current ?? account;
  return (
    <HeaderLearningRecordContext.Provider value={{ load, account, open }}>
      {children}
      {/* 로그인했으면 공부 기록이 없거나 받지 못했어도 연다 — 로그아웃할 길이 있어야 한다 */}
      {openTab !== null && (load?.kind === "loaded" || dialogAccount?.kind === "member") && (
        <LearningRecordDialog history={load?.kind === "loaded" ? load.history : null} account={dialogAccount} initialTab={openTab} onClose={close}
                              onWithdrawalStart={() => { withdrawingAccountRef.current = dialogAccount ?? null; }} />
      )}
    </HeaderLearningRecordContext.Provider>
  );
}

/** 칸을 하나씩 그리는 경로의 주제 수 — 더 많으면 줄이 넘쳐 채운 비율의 막대 하나로 */
const MAX_METER_CELLS = 60;

/** 지금 경로의 칸 막대 — 주제마다 작은 칸 하나, 끝낸 수만큼 왼쪽부터 채운다. 수의 막대다: 건너뛰어 끝낸 주제가 있을 수 있어 "지금"의 자리는 이 답으로 알 수 없다(그리지 않는다).
 *  곁의 "9/38"과 같은 말이라 읽지 않는다(넓은 화면에서만 — css) */
function PathMeter({ completed, total }: { completed: number; total: number }) {
  if (total > MAX_METER_CELLS) {
    return (
      <span className={styles.meterBar} aria-hidden="true">
        <span style={{ width: `${Math.min(100, (completed / total) * 100)}%` }} />
      </span>
    );
  }
  return (
    <span className={styles.meter} aria-hidden="true">
      {Array.from({ length: total }, (_unused, index) => (
        <span key={index} data-state={index < completed ? "done" : "left"} />
      ))}
    </span>
  );
}

/** 머리띠의 진행 단추(최근 30일의 막대 · 지금 경로의 "os 9/38" · 지금 경로가 없으면 "기록") — 누르면 공부 기록의 모달.
 *  기록이 없음(`none`)이 확인되면 막대 · 진행 수 대신 "공부 시작하기"(→ /learn). 응답 전 · 실패 · 꼴이 틀린 답은 아무것도 그리지 않는다. */
export default function HeaderLearningProgress() {
  const { load, open } = useContext(HeaderLearningRecordContext);
  const progressTextId = useId();

  if (load === null || load.kind === "failed") return null;
  if (load.kind === "absent") {
    return <Link href="/learn" className={styles.startLink}>공부 시작하기</Link>;
  }

  const history = load.history;
  const currentPath = history.current_path;
  return (
    <button type="button" className={styles.progressButton} aria-label="공부 기록 열기" aria-haspopup="dialog"
            aria-describedby={currentPath ? progressTextId : undefined}
            onClick={(event) => open("record", event.currentTarget)}>
      <HistoryBarChart bars={historyBars(history, HEADER_BAR_DAYS)} label="최근 30일의 공부량"
                       maxHeightPixels={20} className={styles.headerChart} />
      {currentPath ? (
        <span id={progressTextId}>
          <span className={styles.pathName}>{currentPath.name} </span>
          {`${currentPath.topics_completed}/${currentPath.topics_total}`}
          <PathMeter completed={currentPath.topics_completed} total={currentPath.topics_total} />
        </span>
      ) : <span>기록</span>}
    </button>
  );
}

/** 머리띠 둘째 줄 오른쪽 끝의 사용자 표시("세션 a1b2c3" · 로그인했으면 GitHub 의 이름) — 누르면 공부 기록의 모달("나" 탭). 세션의 표시는 기록이 있을 때만(좁은 화면에서는 감춘다 — 진행 단추로 같은 모달을 연다),
 *  GitHub 의 이름은 기록 조회가 끝나면 그 성패와 무관하게 그린다 — 기록이 없으면 진행 단추도 없어 모달을 여는 길이 이것뿐이므로 어느 폭에서도 남긴다.
 *  로그인 기능이 켜졌고 로그인 전이면 그 옆에 "로그인" 링크(기록이 없어도). 꺼졌거나 상태를 받지 못했으면 링크가 없다 */
export function HeaderUserButton() {
  const { load, account, open } = useContext(HeaderLearningRecordContext);
  const visitorLabel = load?.kind === "loaded" && load.history.visitor_label !== null ? `세션 ${load.history.visitor_label}` : null;
  // GitHub 의 이름은 39자까지 — 같은 줄의 링크를 밀어내지 않게 넘치는 글자를 줄인다
  const memberShown = account?.kind === "member" && load !== null;
  const label = memberShown
    ? <span style={{ maxWidth: "9rem", overflow: "hidden", textOverflow: "ellipsis" }}>{account.login ?? "GitHub 계정"}</span>
    : visitorLabel;
  return (
    <>
      {label !== null && (
        <button type="button" className={memberShown ? styles.userButton : `${styles.userButton} ${styles.sessionButton}`}
                aria-label="사용자 정보 열기" aria-haspopup="dialog"
                onClick={(event) => open("me", event.currentTarget)}>
          {label}
        </button>
      )}
      {account?.kind === "anonymous" && <LoginLink className={styles.loginLink} applicationsOpen={account.applicationsOpen}>로그인</LoginLink>}
    </>
  );
}

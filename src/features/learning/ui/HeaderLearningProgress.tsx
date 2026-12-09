"use client";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import {
  HEADER_BAR_DAYS, LEARNING_HISTORY_CHANGED_EVENT, cachedLearningHistory, forgetLearningHistory, historyBars, keepLearningHistory, loadLearningHistory,
  type HistoryLoad,
} from "@/features/learning/lib/learningHistory";
import HistoryBarChart from "./HistoryBarChart";
import LearningRecordDialog, { type LearningRecordTab } from "./LearningRecordDialog";
import styles from "./LearningRecord.module.css";

/** 머리띠가 받은 공부 기록 — 응답 전은 null · 기록 있음(`loaded`) · 기록 없음 · 실패 */
interface HeaderLearningRecordValue {
  load: HistoryLoad | null;
  open: (tab: LearningRecordTab, opener: HTMLButtonElement) => void;
}
const HeaderLearningRecordContext = createContext<HeaderLearningRecordValue>({ load: null, open: () => {} });

/** 머리띠의 공부 기록 — 진행 단추(`HeaderLearningProgress`)와 사용자 표시(`HeaderUserButton`)가 머리띠의 다른 자리에서 같은 기록을 쓴다.
 *  서버 렌더에는 없다: 마운트 뒤 브라우저가 front 의 `/api/learning/history` 를 한 번 부르고(60초 안에 쥔 답이 있으면 그것을 쓴다),
 *  푸터에서 퀴즈 기록을 지우거나 글을 "다 읽음"으로 표시하면 쥔 것을 버리고 다시 부른다.
 *  공부 기록의 모달도 여기서 그린다(머리띠 안 — 감싼 것 뒤). DOM 요소를 더하지 않는다(머리띠의 줄은 그대로). */
export function HeaderLearningRecord({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<HistoryLoad | null>(null);
  const [openTab, setOpenTab] = useState<LearningRecordTab | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    // 지우기 · 읽음 표시의 사건으로 다시 부르면 늦게 온 앞의 답이 뒤의 답을 덮지 않게 — 마지막 조회의 답만 쓰고 쥔다
    let latestLoad = 0;
    const loadHistory = () => {
      const thisLoad = ++latestLoad;
      void loadLearningHistory().then((loaded) => {
        if (thisLoad !== latestLoad) return;
        keepLearningHistory(loaded);
        setLoad(loaded);
        // 모달이 열린 채 기록이 없어지거나 실패로 바뀌면 닫힌 것으로 — 뒤에 성공해도 저절로 다시 열리지 않는다
        if (loaded.kind !== "loaded") setOpenTab(null);
      });
    };
    const reloadAfterChange = () => {
      forgetLearningHistory();
      loadHistory();
    };
    const cached = cachedLearningHistory();
    if (cached === null) loadHistory();
    else setLoad(cached);
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, reloadAfterChange);
    window.addEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    return () => {
      latestLoad = -1;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, reloadAfterChange);
      window.removeEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    };
  }, []);

  const open = (tab: LearningRecordTab, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setOpenTab(tab);
  };
  const close = () => {
    setOpenTab(null);
    openerRef.current?.focus();
  };

  return (
    <HeaderLearningRecordContext.Provider value={{ load, open }}>
      {children}
      {openTab !== null && load?.kind === "loaded" && <LearningRecordDialog history={load.history} initialTab={openTab} onClose={close} />}
    </HeaderLearningRecordContext.Provider>
  );
}

/** 머리띠의 진행 단추(최근 30일의 막대 · 지금 경로의 "os 9/38") — 누르면 공부 기록의 모달.
 *  기록이 없음(`none`)이 확인되면 막대 · 진행 수 대신 "공부 시작하기"(→ /learn). 응답 전 · 실패 · 꼴이 틀린 답은 아무것도 그리지 않는다.
 *  그린 것에는 `data-header-learning` — 머리띠(CSS)가 좁은 화면의 "로드맵" 글자 링크를 그때만 감춘다. */
export default function HeaderLearningProgress() {
  const { load, open } = useContext(HeaderLearningRecordContext);
  const progressTextId = useId();

  if (load === null || load.kind === "failed") return null;
  if (load.kind === "absent") {
    return <Link href="/learn" className={styles.startLink} aria-label="공부 시작하기" data-short-label="시작" data-header-learning="">공부 시작하기</Link>;
  }

  const history = load.history;
  const currentPath = history.current_path;
  return (
    <button type="button" className={styles.progressButton} aria-label="공부 기록 열기" aria-haspopup="dialog" data-header-learning=""
            aria-describedby={currentPath ? progressTextId : undefined}
            onClick={(event) => open("record", event.currentTarget)}>
      <HistoryBarChart bars={historyBars(history, HEADER_BAR_DAYS)} label="최근 30일의 공부량"
                       maxHeightPixels={16} className={styles.headerChart} />
      {currentPath ? (
        <span id={progressTextId} className={styles.progressText}>
          <span className={styles.pathName}>{currentPath.name} </span>
          {`${currentPath.topics_completed}/${currentPath.topics_total}`}
        </span>
      ) : (
        // 지금 경로가 없으면 좁은 화면(막대를 감춘 때)에만 보이는 글자
        <span className={`${styles.progressText} ${styles.narrowOnly}`}>기록</span>
      )}
    </button>
  );
}

/** 머리띠 오른쪽 끝(테마 단추 앞)의 사용자 표시("세션 a1b2c3") — 누르면 공부 기록의 모달("나" 탭). 기록이 있을 때만 그린다 */
export function HeaderUserButton() {
  const { load, open } = useContext(HeaderLearningRecordContext);
  if (load?.kind !== "loaded" || load.history.visitor_label === null) return null;
  return (
    <button type="button" className={styles.userButton} aria-label="사용자 정보 열기" aria-haspopup="dialog"
            onClick={(event) => open("me", event.currentTarget)}>
      {`세션 ${load.history.visitor_label}`}
    </button>
  );
}

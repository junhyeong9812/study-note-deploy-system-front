"use client";
import { useEffect, useId, useRef, useState } from "react";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import {
  HEADER_BAR_DAYS, LEARNING_HISTORY_CHANGED_EVENT, cachedLearningHistory, forgetLearningHistory, historyBars, keepLearningHistory, loadLearningHistory,
  type HistoryLoad, type LearningHistoryData,
} from "@/features/learning/lib/learningHistory";
import HistoryBarChart from "./HistoryBarChart";
import LearningRecordDialog, { type LearningRecordTab } from "./LearningRecordDialog";
import styles from "./LearningRecord.module.css";

/** 머리띠의 진행 단추(최근 30일의 막대 · 지금 경로의 "os 9/38") · 사용자 표시("세션 a1b2c3") — 누르면 공부 기록의 모달.
 *  서버 렌더에는 없다: 마운트 뒤 브라우저가 front 의 `/api/learning/history` 를 한 번 부르고(60초 안에 쥔 답이 있으면 그것을 쓴다),
 *  기록이 있을 때(`loaded`)만 그린다(기록 없음 · 읽지 못함 · 실패는 조용히 그리지 않는다). 푸터에서 퀴즈 기록을 지우거나
 *  글을 "다 읽음"으로 표시하면 쥔 것을 버리고 다시 부른다.
 *  그리는 동안 감싼 요소의 `data-learning-progress` 로 머리띠(CSS)가 좁은 화면의 "경로" 글자 링크를 감춘다. */
export default function HeaderLearningProgress() {
  const [history, setHistory] = useState<LearningHistoryData | null>(null);
  const [openTab, setOpenTab] = useState<LearningRecordTab | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  const progressTextId = useId();

  useEffect(() => {
    const show = (load: HistoryLoad) => setHistory(load.kind === "loaded" ? load.history : null);
    // 지우기 · 읽음 표시의 사건으로 다시 부르면 늦게 온 앞의 답이 뒤의 답을 덮지 않게 — 마지막 조회의 답만 쓰고 쥔다
    let latestLoad = 0;
    const load = () => {
      const thisLoad = ++latestLoad;
      void loadLearningHistory().then((loaded) => {
        if (thisLoad !== latestLoad) return;
        keepLearningHistory(loaded);
        show(loaded);
      });
    };
    const reloadAfterChange = () => {
      forgetLearningHistory();
      load();
    };
    const cached = cachedLearningHistory();
    if (cached === null) load();
    else show(cached);
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, reloadAfterChange);
    window.addEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    return () => {
      latestLoad = -1;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, reloadAfterChange);
      window.removeEventListener(LEARNING_HISTORY_CHANGED_EVENT, reloadAfterChange);
    };
  }, []);

  if (history === null) return null;

  const open = (tab: LearningRecordTab, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setOpenTab(tab);
  };
  const close = () => {
    setOpenTab(null);
    openerRef.current?.focus();
  };
  const currentPath = history.current_path;

  return (
    <div className={styles.headerProgress} data-learning-progress="">
      <button type="button" className={styles.progressButton} aria-label="공부 기록 열기" aria-haspopup="dialog"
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
      {history.visitor_label !== null && (
        <button type="button" className={styles.userButton} aria-label="사용자 정보 열기" aria-haspopup="dialog"
                onClick={(event) => open("me", event.currentTarget)}>
          {`세션 ${history.visitor_label}`}
        </button>
      )}
      {openTab !== null && <LearningRecordDialog history={history} initialTab={openTab} onClose={close} />}
    </div>
  );
}

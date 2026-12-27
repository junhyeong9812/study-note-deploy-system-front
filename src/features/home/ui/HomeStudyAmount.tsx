"use client";
import { HEADER_BAR_DAYS, historyBars, useSharedLearningHistory } from "@/features/learning/lib/learningHistory";
import HistoryBarChart, { amountOf } from "@/features/learning/ui/HistoryBarChart";
import styles from "./HomeToday.module.css";

const PLOT_HEIGHT = 100;

/** 눈금의 간격 — 1 · 2 · 5 의 배수 가운데 두 칸으로 가장 많은 날이 드는 가장 작은 것 */
export function gridStep(mostAmount: number): number {
  for (let scale = 1; ; scale *= 10) {
    const step = [1, 2, 5].map((unit) => unit * scale).find((candidate) => candidate * 2 >= mostAmount);
    if (step !== undefined) return step;
  }
}

const monthAndDay = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** 최근 30일의 공부량 — 머리띠가 받은 기록을 나눠 쓴다(다시 부르지 않는다). 받기 전에는 자리만 두고, 기록이 없거나 받지 못했으면 그리지 않는다 */
export default function HomeStudyAmount() {
  const load = useSharedLearningHistory();
  if (load !== null && load.kind !== "loaded") return null;

  const bars = load === null ? [] : historyBars(load.history, HEADER_BAR_DAYS);
  const amounts = bars.map(amountOf);
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  const step = gridStep(Math.max(1, ...amounts));
  return (
    <div className={styles.side}>
      <h2 className={styles.sideTitle}>최근 30일의 공부량</h2>
      <div className={styles.amount}>
        {load !== null && total === 0 && <p className={styles.quiet}>최근 30일에는 공부한 기록이 없습니다.</p>}
        {total > 0 && (
          <>
            <p className={styles.quiet}>{`${HEADER_BAR_DAYS}일 가운데 ${amounts.filter((amount) => amount > 0).length}일 공부 · 답한 질문과 읽은 글 ${total}개`}</p>
            <div className={styles.plot}>
              {[step * 2, step].map((amount) => (
                <span key={amount} aria-hidden="true" className={styles.gridLine} style={{ bottom: `${(amount / (step * 2)) * PLOT_HEIGHT}px` }}><span>{amount}</span></span>
              ))}
              <HistoryBarChart bars={bars} label={`날짜별 공부량 막대. 가장 많은 날 ${Math.max(...amounts)}개, 오늘 ${amounts[amounts.length - 1]}개`}
                               maxHeightPixels={PLOT_HEIGHT} topAmount={step * 2} className={styles.bars} />
            </div>
            <p className={styles.axis} aria-hidden="true"><span>{monthAndDay(bars[0].date)}</span><span>{`오늘 ${amounts[amounts.length - 1]}개`}</span></p>
          </>
        )}
      </div>
    </div>
  );
}

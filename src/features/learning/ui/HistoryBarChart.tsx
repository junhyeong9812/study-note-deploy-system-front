import { dayRecordText, type HistoryBar } from "@/features/learning/lib/learningHistory";
import styles from "./LearningRecord.module.css";

/** 날마다 막대 하나 — 높이는 그날 낸 시도의 수와 읽음으로 표시한 글의 수의 합(가장 많은 날이 `maxHeightPixels`) · 기록이 없는 날은 높이 0(바닥의 옅은 선만).
 *  그림 하나(role=img)로 읽힌다 — 막대마다의 수는 모달의 날짜별 목록이 글로 보인다. */
export default function HistoryBarChart({ bars, label, maxHeightPixels, className }: {
  bars: HistoryBar[];
  label: string;
  maxHeightPixels: number;
  className?: string;
}) {
  const amountOf = (bar: HistoryBar) => bar.answered + bar.read;
  const mostAmount = Math.max(1, ...bars.map(amountOf));
  return (
    <span role="img" aria-label={label} className={[styles.chart, className].filter(Boolean).join(" ")}
          style={{ height: `${maxHeightPixels}px` }}>
      {bars.map((bar) => (
        <span key={bar.date} data-date={bar.date} title={`${bar.date} · ${dayRecordText(bar.answered, bar.read)}`}
              className={amountOf(bar) > 0 ? styles.chartBar : `${styles.chartBar} ${styles.chartBarEmpty}`}
              // 적게 한 날도 보이게 1px 은 남긴다
              style={{ height: amountOf(bar) > 0 ? `${Math.max(1, (amountOf(bar) / mostAmount) * maxHeightPixels)}px` : "0px" }} />
      ))}
    </span>
  );
}

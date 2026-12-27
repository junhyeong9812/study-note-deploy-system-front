"use client";
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { HomeLearning, HomeStart } from "@/features/home/lib/homeLearning";
import { nameWithoutNumber } from "@/features/learning/lib/topicCell";
import TodayReview, { type ReviewView } from "@/features/quiz/ui/TodayReview";
import { useSharedReviewTodayCount } from "@/features/review/lib/reviewTodayCount";
import { STAGE_WORDS } from "@/features/review/lib/reviewToday";
import button from "@/shared/ui/button.module.css";
import NumberCell from "@/shared/ui/NumberCell";
import row from "@/shared/ui/taskRow.module.css";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import HomeStudyAmount from "./HomeStudyAmount";
import styles from "./HomeToday.module.css";

/** 지도의 주제 목록은 빼고 받는다 — 브라우저로 두 번 보내지 않는다 */
export type HomeTodayLearning = Omit<HomeLearning, "topics">;

/** 맨 위의 한 문장 — 오늘의 차례. 뒷부분은 줄이 바뀔 때 통째로 내려간다. `reviewCount` 는 오늘 몫(0 이면 복습을 말하지 않는다) */
function headline(learning: HomeTodayLearning | null, reviewCount: number): [string, string?] {
  if (learning === null || learning.start === null) {
    if (reviewCount > 0) return [`복습 ${reviewCount}개를 풀 차례입니다`];
    if (learning === null) return ["오늘 할 일"];
    return learning.unfinishedPaths.length > 0 ? ["차례대로 가는 경로를 끝냈습니다"] : ["학습 경로를 모두 끝냈습니다"];
  }
  const { start, firstVisit } = learning;
  const position = start.position === null ? "다음" : `${start.position}번째`;
  if (reviewCount > 0) return [`복습 ${reviewCount}개를 먼저 풀고,`, `${start.pathName} ${position} 주제로`];
  return firstVisit ? [start.pathName, start.position === null ? "첫 주제부터" : `${position} 주제부터`] : [`${start.pathName} ${position} 주제로`];
}

/** 이름을 몇까지 적나 — 나머지는 수로 */
const SHOWN_PATH_NAMES = 4;

/** 학습 경로 줄의 설명 — 이어서 공부할 주제는 없지만 골라 읽는 경로가 남았으면 그 이름, 아니면 갈래의 이름 */
function pathsDetail({ unfinishedPaths, sectionTitles }: HomeTodayLearning): string {
  if (unfinishedPaths.length === 0) return sectionTitles.join(" · ");
  const more = unfinishedPaths.length - SHOWN_PATH_NAMES;
  return `남은 경로: ${unfinishedPaths.slice(0, SHOWN_PATH_NAMES).join(" · ")}${more > 0 ? ` 그 밖에 ${more}개` : ""}`;
}

/** 홈의 맨 위 — 왼쪽에 오늘 할 일(복습 → 이어서 공부), 오른쪽에 최근 30일의 공부량. 기록이 없는 방문자에게는 첫 주제와 공부가 쌓이는 차례.
 *  학습 경로를 받지 못했으면(`learning` null) 복습만, 복습도 보일 것이 없으면 감춘다 */
export default function HomeToday({ learning }: { learning: HomeTodayLearning | null }) {
  const [review, setReview] = useState<ReviewView>({ kind: "loading" });
  const todayCount = useSharedReviewTodayCount();
  const router = useRouter();
  const headingId = useId();

  useEffect(() => {
    // 푸터에서 기록을 지우면 서버가 그린 진행도 옛것이다 — 다시 받는다
    const refresh = () => router.refresh();
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, refresh);
    return () => window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, refresh);
  }, [router]);

  const firstVisit = learning?.firstVisit ?? false;
  // 복습의 줄이 서 있을 때만 — 문장이 말하는 복습은 바로 아래에 단추가 있다
  const reviewShown = review.kind === "loaded" || review.kind === "failed";
  const reviewCount = reviewShown ? todayCount ?? 0 : 0;
  const [lead, rest] = headline(learning, reviewCount);
  return (
    <section aria-labelledby={headingId} className={styles.today} hidden={learning === null && (review.kind === "loading" || review.kind === "hidden")}>
      <div className={styles.tasks}>
        <h1 id={headingId} className={styles.headline}>{lead}{rest && <>{" "}<span className={styles.clause}>{rest}</span></>}</h1>
        <TodayReview onView={setReview} reserveSpace={learning !== null && !firstVisit} onlyWithItems={firstVisit} />
        {learning?.start && <StartTask start={learning.start} firstVisit={firstVisit} primary={reviewCount === 0 && (firstVisit || (review.kind !== "loading" && todayCount !== undefined))} />}
        {learning && (firstVisit || learning.start === null) && (
          <div className={row.row}>
            <h2 className={row.label}>다른 곳에서</h2>
            <div className={row.content}>
              <p className={row.title}>학습 경로</p>
              <p className={row.detail}>{pathsDetail(learning)}</p>
            </div>
            <Link href="/learn" className={`${learning.unfinishedPaths.length > 0 && learning.start === null && reviewCount === 0 ? button.primary : button.secondary} ${row.action}`}>학습 경로 전체 보기</Link>
          </div>
        )}
      </div>
      {learning && (firstVisit ? <HowProgressGrows /> : <HomeStudyAmount />)}
    </section>
  );
}

/** 이어서(처음이면 처음부터) 공부할 주제 한 줄. 복습이 있으면 복습이 주된 단추다 */
function StartTask({ start, firstVisit, primary }: { start: HomeStart; firstVisit: boolean; primary: boolean }) {
  const action = firstVisit ? "공부 시작하기" : "이어서 공부";
  return (
    <div className={row.row}>
      <h2 className={row.label}>{firstVisit ? "처음부터 시작" : "이어서 공부"}</h2>
      <div className={row.content}>
        <p className={row.title}>{nameWithoutNumber(start.topic.name)}</p>
        <p className={row.detail}>
          <span>{start.topic.topic}</span>{" "}
          <span>{`${start.pathName} 경로의 ${start.position === null ? "다음 주제" : `${start.position}번째`} (전체 ${start.total})`}</span>
        </p>
      </div>
      <Link href={`/wiki/${start.topic.topic}`} aria-label={`${action}: ${start.topic.name}`}
            className={`${primary ? button.primary : button.secondary} ${row.action}`}>{action}</Link>
    </div>
  );
}

/** 둘째 복습부터의 날 수 — "3 · 7 · 21 · 60 · 180" */
const LATER_STAGE_DAYS = Object.values(STAGE_WORDS).slice(1).map((word) => parseInt(word, 10)).join(" · ");

/** 진행이 쌓이는 차례 — 칸의 모양이 곧 지도의 범례다. 복습의 날 수는 backend `ReviewSchedule` 의 단계(맞히면 다음 간격 · 틀리면 처음부터) */
function HowProgressGrows() {
  const steps = [
    { state: "left", title: "글을 읽는다", detail: "주제마다 정리 글이 하나 있습니다" },
    { state: "part", title: "기억으로 답을 쓴다", detail: "정답과 견주어 스스로 채점합니다" },
    { state: "done", title: "며칠 뒤 다시 푼다", detail: `다음 날 나오고, 맞힐 때마다 ${LATER_STAGE_DAYS}일 뒤로 늘어납니다` },
  ] as const;
  return (
    <div className={styles.side}>
      <h2 className={styles.sideTitle}>퀴즈에 답하면 여기에 진행이 쌓입니다</h2>
      <ol className={styles.steps}>
        {steps.map(({ state, title, detail }, index) => (
          <li key={state}>
            <span aria-hidden="true"><NumberCell state={state} number={index + 1} /></span>
            <p><strong>{title}</strong><span className={styles.quiet}>{detail}</span></p>
          </li>
        ))}
      </ol>
    </div>
  );
}

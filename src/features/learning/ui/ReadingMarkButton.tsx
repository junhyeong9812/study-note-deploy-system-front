"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { announceLearningHistoryChanged, loadBrowserLearningPath } from "@/features/learning/lib/learningHistory";
import type { LearningTopicRef, TopicPlace } from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

const FAILED_TEXT = "기록하지 못했습니다. 다시 눌러 주세요.";
const RATE_LIMITED_TEXT = "잠시 뒤 다시 눌러 주세요.";
const NEW_VISITOR_LIMITED_TEXT = "지금 처음 오는 사람이 몰려 기록하지 못했습니다. 잠시 뒤 다시 눌러 주세요.";

/** 저장의 답 — 200 · 성공 봉투여도 backend 가 저장하지 않았을 수 있다(새 방문자의 분당 제한: `not_saved_reason` · `marked_at` null).
 *  "읽음"을 보냈는데 `marked_at` 이 없으면 저장되지 않은 것이다(취소 — `read: false` — 의 null 은 표시가 없던 것이라 성공) */
function savedOutcome(status: number, body: unknown, wanted: boolean): { saved: boolean; notice: string } {
  const envelope = body as { success?: unknown; data?: { marked_at?: unknown; not_saved_reason?: unknown } } | null;
  if (status === 429) return { saved: false, notice: RATE_LIMITED_TEXT };
  if (status !== 200 || envelope?.success !== true) return { saved: false, notice: FAILED_TEXT };
  const reason = envelope.data?.not_saved_reason;
  if (reason === "new_visitor_rate_limited") return { saved: false, notice: NEW_VISITOR_LIMITED_TEXT };
  if ((reason !== undefined && reason !== null) || (wanted && (envelope.data?.marked_at ?? null) === null)) {
    return { saved: false, notice: FAILED_TEXT };
  }
  return { saved: true, notice: "" };
}

/** 경로 차례의 다음 편 — 그 편의 읽는 화면으로 */
function NextPostLink({ nextTopic }: { nextTopic: LearningTopicRef }) {
  return <Link href={`/wiki/${nextTopic.topic}`}>{`다음 편: ${nextTopic.name} →`}</Link>;
}

/** 퀴즈로 끝내는 변천사 편(경로의 quiz 주제)의 끝 — "다 읽음" 대신 "단계로 공부하기"(`/study/<주제>`)와 "다음 편"(마지막 편이면 없음).
 *  끝냄은 단계 학습의 질문을 모두 맞히는 것이라 여기서 보내는 것은 없다 */
export function StudyTopicEnd({ place }: { place: TopicPlace }) {
  return (
    <div className={styles.readingMark}>
      <Link href={`/study/${place.topic}`} className={styles.readingButton}>단계로 공부하기</Link>
      {place.nextTopic && <NextPostLink nextTopic={place.nextTopic} />}
    </div>
  );
}

/** 읽을 글(경로의 reading 주제)의 끝 — "다 읽음" 단추(누름 = 읽음 · 다시 누름 = 취소)와 읽은 뒤의 "다음 편" 링크.
 *  서버 렌더는 눌리지 않은 모습이다(서버의 경로 조회에는 방문자의 상태가 없다) — 마운트 뒤 브라우저가 front 의
 *  `/api/learning/path?id=` 를 불러 이 글의 상태로 맞추고, 그때까지는 막아 둔다(이미 읽은 글에 "읽음"을 다시 보내지 않게).
 *  조회가 실패하면 눌리지 않은 모습으로 풀린다(눌러서 저장할 수는 있다).
 *  누르면 바로 바뀐 모습으로 두고 `POST /api/learning/reading` 을 보낸다 — 실패하면 되돌리고 안내한다. 저장하면 머리띠의 기록을 다시 부르게 한다. */
export default function ReadingMarkButton({ place }: { place: TopicPlace }) {
  const [read, setRead] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [stateLoaded, setStateLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void loadBrowserLearningPath(place.pathId).then((path) => {
      if (!active) return;
      const topic = path?.topics.find((candidate) => candidate.topic === place.topic);
      if (topic) setRead(topic.state === "completed");
      setStateLoaded(true);
    });
    return () => { active = false; };
  }, [place.pathId, place.topic]);

  async function toggle() {
    const wanted = !read;
    setRead(wanted);
    setSaving(true);
    setNotice(null);
    let outcome = { saved: false, notice: FAILED_TEXT };   // 닿지 못함 — 저장하지 못한 것으로
    try {
      const response = await callQuizRoute("/api/learning/reading", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: place.topic, read: wanted }),
      });
      outcome = savedOutcome(response.status, response.body, wanted);
    } catch { /* 위의 실패 그대로 */ }
    if (outcome.saved) {
      announceLearningHistoryChanged();
    } else {
      setRead(!wanted);
      setNotice(outcome.notice);
    }
    setSaving(false);
  }

  return (
    <div className={styles.readingMark}>
      <button type="button" className={styles.readingButton} aria-pressed={read} disabled={saving || !stateLoaded} onClick={toggle}>
        {read && <span aria-hidden="true">✓ </span>}다 읽음
      </button>
      {read && !saving && (place.nextTopic ? (
        <NextPostLink nextTopic={place.nextTopic} />
      ) : (
        <span className={styles.readingDone}>
          경로를 다 읽었습니다 <Link href={`/learn/${place.pathId}`}>경로 보기</Link>
        </span>
      ))}
      <p role="status" className={styles.readingNotice}>{notice}</p>
    </div>
  );
}

"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { announceLearningHistoryChanged, loadBrowserLearningPath } from "@/features/learning/lib/learningHistory";
import type { TopicPlace } from "@/features/learning/lib/learningPaths";
import styles from "./LearningPath.module.css";

const FAILED_TEXT = "기록하지 못했습니다. 다시 눌러 주세요.";
const RATE_LIMITED_TEXT = "잠시 뒤 다시 눌러 주세요.";

/** 읽을 글(경로의 reading 주제)의 끝 — "다 읽음" 단추(누름 = 읽음 · 다시 누름 = 취소)와 읽은 뒤의 "다음 편" 링크.
 *  서버 렌더는 눌리지 않은 모습이다(서버의 경로 조회에는 방문자의 상태가 없다) — 마운트 뒤 브라우저가 front 의
 *  `/api/learning/path?id=` 를 불러 이 글의 상태로 맞춘다(실패하면 눌리지 않은 모습 그대로 · 눌러서 저장할 수는 있다).
 *  누르면 바로 바뀐 모습으로 두고 `POST /api/learning/reading` 을 보낸다 — 실패하면 되돌리고 안내한다. 저장하면 머리띠의 기록을 다시 부르게 한다. */
export default function ReadingMarkButton({ place }: { place: TopicPlace }) {
  const [read, setRead] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // 브라우저의 조회가 늦게 와도 그 사이에 누른 것을 덮지 않는다
  const touched = useRef(false);

  useEffect(() => {
    let active = true;
    void loadBrowserLearningPath(place.pathId).then((path) => {
      const topic = path?.topics.find((candidate) => candidate.topic === place.topic);
      if (active && !touched.current && topic) setRead(topic.state === "completed");
    });
    return () => { active = false; };
  }, [place.pathId, place.topic]);

  async function toggle() {
    touched.current = true;
    const wanted = !read;
    setRead(wanted);
    setSaving(true);
    setNotice(null);
    let status = 0;
    let saved = false;
    try {
      const response = await callQuizRoute("/api/learning/reading", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: place.topic, read: wanted }),
      });
      status = response.status;
      saved = status === 200 && (response.body as { success?: unknown } | null)?.success === true;
    } catch { /* 닿지 못함 — 저장하지 못한 것으로 */ }
    if (saved) {
      announceLearningHistoryChanged();
    } else {
      setRead(!wanted);
      setNotice(status === 429 ? RATE_LIMITED_TEXT : FAILED_TEXT);
    }
    setSaving(false);
  }

  return (
    <div className={styles.readingMark}>
      <button type="button" className={styles.readingButton} aria-pressed={read} disabled={saving} onClick={toggle}>
        {read && <span aria-hidden="true">✓ </span>}다 읽음
      </button>
      {read && !saving && (place.nextTopic ? (
        <Link href={`/wiki/${place.nextTopic.topic}`}>{`다음 편: ${place.nextTopic.name} →`}</Link>
      ) : (
        <span className={styles.readingDone}>
          경로를 다 읽었습니다 <Link href={`/learn/${place.pathId}`}>경로 보기</Link>
        </span>
      ))}
      <p role="status" className={styles.readingNotice}>{notice}</p>
    </div>
  );
}

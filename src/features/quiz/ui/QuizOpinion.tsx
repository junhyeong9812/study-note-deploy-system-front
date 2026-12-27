"use client";
import { useEffect, useRef, useState } from "react";
import { requestOpinion, withoutPendingGradeLine, withoutSuggestedGradeLine, type OpinionOutcome } from "@/features/quiz/lib/quizOpinion";
import button from "@/shared/ui/button.module.css";
import styles from "./QuizPanel.module.css";

/** 같은 시도의 의견을 만드는 중(409 in_progress)이면 이만큼 기다려 스스로 다시 청한다 — 이 수만큼 */
const IN_PROGRESS_RETRY_DELAY_MS = 3_000;
const IN_PROGRESS_RETRY_LIMIT = 5;

/** 의견 칸의 상태 — 쓰는 중(받은 글) · 만드는 중이라 기다림(스스로 다시 청함) · 끝 · 자리가 참 · 다시 청해도 만드는 중 · 받지 못함 */
type OpinionView = { phase: "writing" | "waiting" | OpinionOutcome; text: string };

/** 정답 아래의 "모델의 의견" — 저장된 시도 하나의 의견을 스스로 한 번 청하고 오는 대로 그린다(채점은 고르지 않는다).
 *  질문마다 `key` 로 새로 그린다 — 사라지면(다음 질문 · 화면을 떠남) 요청과 기다림을 끊고, 늦게 온 글은 버린다.
 *  글은 글자로만 그린다(채팅의 답과 같다 — HTML 로 읽지 않는다). 실패는 칸 안의 조용한 한 줄이고 퀴즈의 흐름은 그대로다. */
export default function QuizOpinion({ attemptId }: { attemptId: string }) {
  const [view, setView] = useState<OpinionView>({ phase: "writing", text: "" });
  /** "의견 다시 청하기"를 누른 수 — 바뀌면 같은 시도 번호로 다시 청한다 */
  const [round, setRound] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  /** 다시 청하기 단추에 초점이 있다 — 의견을 받아 단추가 사라지면 초점을 칸으로 옮긴다(<body> 로 떨어지지 않게) */
  const retryButtonFocused = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setView({ phase: "writing", text: "" });
    const appendToken = (token: string) => {
      if (!abort.signal.aborted) setView((previous) => ({ phase: "writing", text: previous.text + token }));
    };
    void (async () => {
      for (let retries = 0; ; retries += 1) {
        const outcome = await requestOpinion(attemptId, abort.signal, appendToken);
        if (abort.signal.aborted) return;
        if (outcome === "in_progress" && retries < IN_PROGRESS_RETRY_LIMIT) {
          setView({ phase: "waiting", text: "" });
          await new Promise((resolve) => { retryTimer = setTimeout(resolve, IN_PROGRESS_RETRY_DELAY_MS); });
          if (abort.signal.aborted) return;
          continue;
        }
        setView((previous) => ({ phase: outcome, text: outcome === "done" ? previous.text : "" }));
        return;
      }
    })();
    return () => {
      abort.abort();
      clearTimeout(retryTimer);
    };
  }, [attemptId, round]);

  useEffect(() => {
    if (view.phase === "done" && retryButtonFocused.current) {
      retryButtonFocused.current = false;
      sectionRef.current?.focus();
    }
  }, [view.phase]);

  // 권하는 채점의 줄은 그리지 않는다(측정 12-07 — 로컬 모델의 권하는 채점이 정확하지 않았다) — 글에서 떼기만 한다
  const text = view.phase === "done" ? withoutSuggestedGradeLine(view.text) : withoutPendingGradeLine(view.text);
  const showsOpinion = view.phase === "writing" || view.phase === "done";
  // 다시 청한 뒤 쓰는 동안에도 단추를 남겨 둔다(누를 수 없게) — 초점이 <body> 로 떨어지지 않고, 다시 실패해도 그 단추에 있다
  const retryWriting = view.phase === "writing" && round > 0;
  const showsRetry = view.phase === "busy" || view.phase === "in_progress" || view.phase === "waiting" || retryWriting;

  return (
    <section ref={sectionRef} tabIndex={-1} aria-label="모델의 의견" className={styles.opinion}>
      <p className={styles.label}>모델의 의견</p>
      {view.phase === "writing" && text === "" && <p className={styles.quiet}>의견을 쓰는 중…</p>}
      {showsOpinion && text !== "" && <p className={styles.opinionText}>{text}</p>}
      {view.phase === "done" && text === "" && <p role="status" className={styles.quiet}>의견이 비어 있습니다.</p>}
      {showsOpinion && (text !== "" || view.phase === "done") && (
        <p className={styles.opinionDisclaimer}>모델의 의견은 틀릴 수 있습니다 — 채점은 직접 매깁니다.</p>
      )}
      {view.phase === "failed" && <p role="status" className={styles.quiet}>의견을 받지 못했습니다.</p>}
      {view.phase === "waiting" && <p role="status" className={styles.quiet}>의견을 쓰는 중입니다…</p>}
      {view.phase === "in_progress" && <p role="status" className={styles.quiet}>의견을 아직 쓰는 중입니다 — 잠시 뒤 다시 청해 주세요.</p>}
      {view.phase === "busy" && <p role="status" className={styles.quiet}>지금은 의견을 쓸 자리가 없습니다.</p>}
      {showsRetry && (
        <button type="button" className={`${button.secondary} ${styles.alone}`} aria-disabled={retryWriting}
                onFocus={() => { retryButtonFocused.current = true; }} onBlur={() => { retryButtonFocused.current = false; }}
                onClick={() => { if (!retryWriting) setRound((count) => count + 1); }}>
          의견 다시 청하기
        </button>
      )}
    </section>
  );
}

"use client";
import { useEffect, useState } from "react";
import { requestOpinion, splitSuggestedGrade, type OpinionOutcome } from "@/features/quiz/lib/quizOpinion";
import styles from "./QuizPanel.module.css";

/** 의견 칸의 상태 — 쓰는 중(받은 글) · 끝 · 다시 청할 수 있음 · 받지 못함 */
type OpinionView = { phase: "writing" | OpinionOutcome; text: string };

/** 정답 아래 "모델의 의견" — 저장된 시도 하나의 의견을 스스로 한 번 청하고 오는 대로 그린다(채점은 고르지 않는다).
 *  질문마다 `key` 로 새로 그린다 — 사라지면(다음 질문 · 화면을 떠남) 요청을 끊고, 늦게 온 글은 버린다.
 *  글은 글자로만 그린다(채팅의 답과 같다 — HTML 로 읽지 않는다). 실패는 칸 안의 조용한 한 줄이고 퀴즈의 흐름은 그대로다. */
export default function QuizOpinion({ attemptId }: { attemptId: string }) {
  const [view, setView] = useState<OpinionView>({ phase: "writing", text: "" });
  /** "의견 다시 청하기"를 누른 수 — 바뀌면 같은 시도 번호로 다시 청한다 */
  const [round, setRound] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setView({ phase: "writing", text: "" });
    void requestOpinion(attemptId, abort.signal, (token) => {
      if (!abort.signal.aborted) setView((previous) => ({ ...previous, text: previous.text + token }));
    }).then((outcome) => {
      if (!abort.signal.aborted) setView((previous) => ({ phase: outcome, text: outcome === "done" ? previous.text : "" }));
    });
    return () => abort.abort();
  }, [attemptId, round]);

  const { text, suggested } = view.phase === "done" ? splitSuggestedGrade(view.text) : { text: view.text, suggested: null };

  return (
    <section aria-label="모델의 의견" className={styles.opinion}>
      <p className={styles.opinionHead}>모델의 의견</p>
      {view.phase === "writing" && text === "" && <p className={styles.quiet}>의견을 쓰는 중…</p>}
      {text !== "" && <p className={styles.opinionText}>{text}</p>}
      {suggested !== null && <p className={styles.suggestedGrade}>{`권하는 채점: ${suggested}`}</p>}
      {(view.phase === "writing" || view.phase === "done") && text !== "" && (
        <p className={styles.opinionDisclaimer}>모델의 의견은 틀릴 수 있습니다 — 채점은 직접 매깁니다.</p>
      )}
      {view.phase === "failed" && <p role="status" className={styles.quiet}>의견을 받지 못했습니다.</p>}
      {view.phase === "retryable" && (
        <>
          <p role="status" className={styles.quiet}>지금은 의견을 쓸 자리가 없습니다.</p>
          <button type="button" className={styles.button} onClick={() => setRound((count) => count + 1)}>의견 다시 청하기</button>
        </>
      )}
    </section>
  );
}

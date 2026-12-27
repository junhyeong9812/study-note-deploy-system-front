"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRoadmapState } from "@/features/learning/lib/roadmapConversation";
import { callQuizRoute } from "@/features/quiz/lib/browserQuizApi";
import { refreshAccount, useLatestAccount, type Account } from "@/shared/lib/account";
import styles from "./SiteFooter.module.css";

/** 퀴즈 기록을 지웠을 때 window 에 내는 사건 — 같은 화면의 오늘 복습할 것이 듣고 사라진다 */
export const QUIZ_RECORDS_DELETED_EVENT = "quiz-records-deleted";

const CHAT_NAME = "문서 질문 대화";
const ROADMAP_CHAT_NAME = "문서 질문 · 로드맵 대화";
const STORED_CONTENT_NOTICE =
  `이 브라우저의 퀴즈 기록(쓴 답 · 채점 · 모델의 의견), 읽음 표시와 ${CHAT_NAME}를 서버에 저장합니다. ` +
  "쓴 답과 질문은 답을 만드는 모델에 보내며, 로컬 모델이 꺼져 있을 때는 Claude 에 보낼 수 있습니다. 이 브라우저를 구분하는 값은 쿠키에 둡니다. ";
const STORAGE_NOTICE = STORED_CONTENT_NOTICE +
  "퀴즈 기록과 읽음 표시는 마지막 방문부터 1년, 대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 직접 지울 수 있습니다.";

/** 로그인한 상태의 고지 — 계정의 기록은 1년 정리에서 빠진다(대화는 계정이 아니라 이 브라우저의 것이라 7일 그대로) */
const ACCOUNT_STORAGE_NOTICE = STORED_CONTENT_NOTICE +
  "로그인한 계정의 퀴즈 기록과 읽음 표시는 직접 지우기 전까지 남습니다. " +
  "대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 직접 지울 수 있습니다. " +
  "로그인하면 GitHub 계정의 번호와 이름, 처음과 마지막 로그인 시각도 저장합니다. '내 기록 지우기'는 학습 기록을 지우고, 이것들은 남습니다.";
/** 로그인 상태를 확인하지 못했을 때의 고지 — 로그인했든 아니든 맞는 말만 */
const UNKNOWN_ACCOUNT_STORAGE_NOTICE = STORED_CONTENT_NOTICE +
  "퀴즈 기록과 읽음 표시는 마지막 방문부터 1년(로그인한 계정의 것은 직접 지우기 전까지), " +
  "대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 직접 지울 수 있습니다.";

/** 로드맵에게 묻기의 고지 — 그 칸이 선 화면(`/learn` · 기능이 켜짐)에서만 보인다. 자세한 것은 칸의 "Claude 에 보내는 것" */
const ROADMAP_NOTICE = "로드맵에게 묻는 질문은 최근 대화, 학습 진행의 요약과 함께 Claude 에 보냅니다.";

/** 상태마다의 고지 — 받기 전(서버 렌더 포함) · 로그인 전 · 기능이 꺼짐은 같은 글이다 */
function storageNotice(account: Account | null | undefined): string {
  if (account === null) return UNKNOWN_ACCOUNT_STORAGE_NOTICE;
  return account?.kind === "member" ? ACCOUNT_STORAGE_NOTICE : STORAGE_NOTICE;
}

/** 방문 기록의 고지 — `/api/visit` 이 보내는 칸과 관측 서버의 보관(90일 뒤 줄째 삭제)에 맞춘 문장. 기록이 꺼진 배포에서는 보이지 않는다 */
export const VISIT_NOTICE =
  "이 사이트는 방문 통계를 위해 본 화면의 경로(검색어 제외), 방문 시각, 들어온 사이트의 이름, 기기 갈래(데스크톱 · 모바일 · 봇), " +
  "접속 주소(IP)와 그날만 쓰는 방문자 구분값을 기록합니다. 방문 기록에는 쿠키를 쓰지 않습니다. " +
  "방문 기록은 90일이 지나면 지웁니다. " +
  "퀴즈의 '내 기록 지우기'로는 방문 기록이 지워지지 않습니다.";

/** 지워질 것 — backend 의 `GET /api/quiz/my-records`(readingMarks = 지금 "읽음"인 글의 수 — 옛 backend 의 답에는 없어 0) */
interface RecordCounts { quizAttempts: number; readingMarks: number; chatHistory: boolean }
/** 확인에 보일 것 — `account` 는 물을 때의 로그인 상태다. 로그인했으면 계정의 기록 전부(모든 기기)가 지워진다 */
interface Deletion extends RecordCounts { account: Account }

/** 두 상태에서 지워지는 것이 같은가 — 로그인하지 않았으면(꺼짐 포함) 이 브라우저의 기록, 로그인했으면 그 계정의 기록 */
function sameDeletionTarget(asked: Account, now: Account): boolean {
  if (asked.kind === "member" && now.kind === "member") return asked.login === now.login;
  return asked.kind !== "member" && now.kind !== "member";
}

/** 쉼 · 지워질 수를 묻는 중 · 확인을 보이는 중 · 지우는 중 */
type DeletionStep =
  | { kind: "idle" } | { kind: "checking" }
  | { kind: "confirming"; deletion: Deletion } | { kind: "deleting"; deletion: Deletion };

/** 알림 — status(된 일 · 진행)와 alert(실패)를 가른다. 실패의 화면에는 된 일의 글을 남기지 않는다 */
type FooterMessage = { role: "status" | "alert"; text: string } | null;

const UNCONFIRMED_MESSAGE: FooterMessage = { role: "alert", text: "지워질 기록을 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." };

type PartDeletion = "none" | "deleted" | "failed";
interface DeletionData { quiz_records?: PartDeletion; chat_history?: PartDeletion }

/** 지워질 수를 봉투에서 꺼낸다 — 어느 하나라도 확인하지 못했으면(null · 실패 봉투) null */
function recordCounts(status: number, body: unknown): RecordCounts | null {
  const envelope = body as { success?: boolean; data?: { quiz_attempts?: unknown; reading_marks?: unknown; chat_history?: unknown } } | null;
  const quizAttempts = envelope?.data?.quiz_attempts;
  const readingMarks = envelope?.data?.reading_marks === undefined ? 0 : envelope.data.reading_marks;   // 칸이 없으면(옛 backend) 0 · null 은 꼴이 틀린 답
  const chatHistory = envelope?.data?.chat_history;
  if (status !== 200 || envelope?.success !== true) return null;
  if (typeof quizAttempts !== "number" || typeof readingMarks !== "number" || typeof chatHistory !== "boolean") return null;
  return { quizAttempts, readingMarks, chatHistory };
}

/** 지울 것이 있는가 — 셋 가운데 하나라도 */
const hasRecords = ({ quizAttempts, readingMarks, chatHistory }: RecordCounts) => quizAttempts > 0 || readingMarks > 0 || chatHistory;

/** 확인에 보일 글 — 지워질 것만 말한다(예 "퀴즈 기록 3개, 읽음 기록 2개와 문서 질문 대화 이력을 지웁니다.").
 *  로그인한 상태면 계정의 기록 전부가 지워지고 모든 기기에서 로그아웃됨을 먼저 말하고 수를 잇는다 */
function confirmationText({ quizAttempts, readingMarks, chatHistory, account }: Deletion, chatName: string): string {
  const parts = [
    quizAttempts > 0 ? `퀴즈 기록 ${quizAttempts}개` : null,
    readingMarks > 0 ? `읽음 기록 ${readingMarks}개` : null,
    chatHistory ? `${chatName} 이력` : null,
  ].filter((part) => part !== null);
  if (account.kind === "member") {
    return "이 계정의 퀴즈 · 학습 기록(모든 기기)과 이 브라우저의 대화 이력을 지웁니다. 지우면 모든 기기에서 로그아웃됩니다. " +
      `지워질 것: ${parts.join(", ")}.`;
  }
  const last = parts[parts.length - 1];
  // 앞의 것은 모두 "…개"로 끝나 "와" · 마지막이 대화 이력이면 "을", 기록의 수면 "를"
  const listed = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}와 ${last}` : last;
  return `${listed}${chatHistory ? "을" : "를"} 지웁니다.`;
}

/** 지우기의 응답 → 알림. 퀴즈 기록이 지워졌는지도 함께 돌려준다(반만 지워졌어도 지워진 쪽은 지워졌다).
 *  읽음 표시는 퀴즈 기록과 함께 지워진다(방문자 줄의 삭제) — 퀴즈 기록이 남았으면 읽음 기록(있었다면)도 남은 것이다 */
function deletionOutcome(status: number, body: unknown, readingMarks: number): { message: FooterMessage; quizDeleted: boolean } {
  const envelope = body as { success?: boolean; error?: { code?: string }; data?: DeletionData } | null;
  const data = envelope?.data;
  if (status === 200 && envelope?.success === true) {
    return { message: { role: "status", text: "내 기록을 지웠습니다." }, quizDeleted: data?.quiz_records === "deleted" };
  }
  if (status === 503 && envelope?.error?.code === "not_fully_deleted" && data) {
    const remaining = [
      data.quiz_records === "failed" ? "퀴즈 기록" : null,
      data.quiz_records === "failed" && readingMarks > 0 ? "읽음 기록" : null,
      data.chat_history === "failed" ? "대화 이력" : null,
    ].filter((part) => part !== null);
    if (remaining.length > 0) {
      // 모두 받침으로 끝나 "과" · "이" — "퀴즈 기록, 읽음 기록과 대화 이력이"
      const listed = remaining.length > 1 ? `${remaining.slice(0, -1).join(", ")}과 ${remaining[remaining.length - 1]}` : remaining[0];
      return {
        message: { role: "alert", text: `모두 지우지 못했습니다 — ${listed}이 남아 있습니다. 잠시 뒤 다시 지워 주세요.` },
        quizDeleted: data.quiz_records === "deleted",
      };
    }
  }
  return { message: { role: "alert", text: "지우지 못했습니다. 잠시 뒤 다시 시도해 주세요." }, quizDeleted: false };
}

/** 모든 화면의 푸터 — 공부 기록 저장의 고지와 내 기록 지우기, 방문 기록이 켜진 배포에서는 방문 기록의 고지(`visitNotice` — 뿌리 레이아웃이 서버에서 정한다).
 *  그리기만으로는 아무 경로도 부르지 않는다: 단추를 누르면 지워질 수를 묻고, 확인에서 '모두 지우기'를 누르면 로그인 상태를 다시 본 뒤 한 번 지운다. */
export default function SiteFooter({ visitNotice = false }: { visitNotice?: boolean }) {
  const [step, setStep] = useState<DeletionStep>({ kind: "idle" });
  const [message, setMessage] = useState<FooterMessage>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  /** 쉼으로 돌아가면 초점을 '내 기록 지우기' 단추로 — 묻거나 지우는 동안 단추가 막혀 초점을 잃었다 */
  const focusButtonWhenIdle = useRef(false);
  const confirmationTextId = useId();
  const latestAccount = useLatestAccount();
  const roadmapOffered = useRoadmapState().conversation !== null;
  // 로드맵의 대화도 함께 저장되고 지워진다 — 그 칸이 선 화면에서만 이름을 더한다
  const chatName = roadmapOffered ? ROADMAP_CHAT_NAME : CHAT_NAME;

  const confirmationOpen = step.kind === "confirming" || step.kind === "deleting";
  useEffect(() => {
    if (step.kind === "confirming") confirmationRef.current?.focus();
    if (step.kind === "idle" && focusButtonWhenIdle.current) {
      focusButtonWhenIdle.current = false;
      deleteButtonRef.current?.focus();
    }
  }, [step.kind]);

  function backToIdle(next: FooterMessage) {
    focusButtonWhenIdle.current = true;
    setStep({ kind: "idle" });
    setMessage(next);
  }

  /** 지워질 것을 묻고 확인을 연다 — `notice` 는 묻는 동안과 확인 옆에 보일 알림 */
  async function checkRecords(notice: FooterMessage = null) {
    setMessage(notice);
    setStep({ kind: "checking" });
    let counts: RecordCounts | null = null;
    // 누를 때 묻는다 — 쪽을 연 뒤 다른 탭에서 로그인했을 수 있다
    const accountLoad = refreshAccount();
    try {
      const { status, body } = await callQuizRoute("/api/quiz/my-records");
      counts = recordCounts(status, body);
    } catch { /* 닿지 못함 — 확인하지 못한 것으로 */ }
    const account = await accountLoad;
    // 로그인 상태를 모르면 묻지 않는다 — 계정 전부가 지워지는 일을 이 브라우저의 것이라고 말할 수 있다
    if (counts === null || account === null) {
      backToIdle(UNCONFIRMED_MESSAGE);
    } else if (!hasRecords(counts)) {
      backToIdle({ role: "status", text: "지울 기록이 없습니다." });
    } else {
      setStep({ kind: "confirming", deletion: { ...counts, account } });
    }
  }

  async function deleteRecords(deletion: Deletion) {
    setStep({ kind: "deleting", deletion });
    setMessage({ role: "status", text: "지우는 중…" });
    // 확인을 연 뒤 다른 탭에서 로그인 · 로그아웃했을 수 있다 — 물은 것과 다른 것을 지우지 않는다
    const account = await refreshAccount();
    if (account === null) {
      backToIdle(UNCONFIRMED_MESSAGE);
      return;
    }
    if (!sameDeletionTarget(deletion.account, account)) {
      await checkRecords({ role: "status", text: "로그인 상태가 바뀌어 지우지 않았습니다. 지워질 것을 다시 확인해 주세요." });
      return;
    }
    let outcome: ReturnType<typeof deletionOutcome>;
    try {
      const { status, body } = await callQuizRoute("/api/quiz/my-records", { method: "DELETE" });
      outcome = deletionOutcome(status, body, deletion.readingMarks);
    } catch {
      outcome = deletionOutcome(0, null, deletion.readingMarks);
    }
    if (outcome.quizDeleted) window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT));
    backToIdle(outcome.message);
  }

  return (
    <footer className={styles.footer}>
      <p className={styles.notice}>{storageNotice(latestAccount).replace(CHAT_NAME, chatName)}</p>
      {roadmapOffered && <p className={styles.notice}>{ROADMAP_NOTICE}</p>}
      {visitNotice && <p className={styles.notice}>{VISIT_NOTICE}</p>}
      {/* 늘 둔다 — 공부 기록이 없는 방문자는 "나" 탭을 열 수 없어, 가입을 신청하기 전에 읽을 길이 여기뿐이다 */}
      <Link href="/account/data-notice">저장하는 정보와 지우는 법</Link>
      <button type="button" ref={deleteButtonRef} className={styles.button}
              disabled={step.kind === "checking" || step.kind === "deleting"} onClick={() => checkRecords()}>
        내 기록 지우기
      </button>
      {confirmationOpen && (
        <div role="group" aria-label="내 기록 지우기 확인" aria-describedby={confirmationTextId}
             ref={confirmationRef} tabIndex={-1} className={styles.confirmation}>
          <p id={confirmationTextId}>
            {confirmationText(step.deletion, chatName)} <strong>되돌릴 수 없습니다.</strong>
            {step.deletion.account.kind === "member" && (
              <>
                {" GitHub 저장소에 저장하고 있으면 그 연결은 남고, 이미 올라간 파일도 지워지지 않습니다. GitHub 에 설치한 이 사이트의 App 은 "}
                <a href="https://github.com/settings/installations" target="_blank" rel="noopener noreferrer">GitHub 설정 (새 탭)</a>
                에서 지울 수 있습니다.
              </>
            )}
          </p>
          <div className={styles.actions}>
            {/* 지우는 동안 막는다 — 두 번 눌러도 지우는 요청은 하나 */}
            <button type="button" className={styles.button} disabled={step.kind === "deleting"}
                    onClick={() => deleteRecords(step.deletion)}>모두 지우기</button>
            <button type="button" className={styles.button} disabled={step.kind === "deleting"}
                    onClick={() => backToIdle(null)}>그만두기</button>
          </div>
        </div>
      )}
      <p role="status" className={styles.message}>{message?.role === "status" ? message.text : ""}</p>
      {message?.role === "alert" && <p role="alert" className={styles.alert}>{message.text}</p>}
    </footer>
  );
}

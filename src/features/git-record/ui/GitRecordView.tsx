"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { LoginLink } from "@/features/learning/ui/LearningRecordDialog";
import {
  checkRepository, linkRepository, loadGitRecord, saveNow, unlinkRepository,
  type CheckedRepository, type GitRecordLink, type GitRecordReply, type GitRecordStatus,
} from "@/features/git-record/lib/gitRecord";
import { OTHER_SAVE_FINISHED_TEXT, RELINK_REASONS, STALE_SCREEN_REFUSALS, koreanTime, refusalText, saveAlertText, saveRefusalText } from "@/features/git-record/lib/gitRecordTexts";
import { useLatestAccount } from "@/shared/lib/account";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import button from "@/shared/ui/button.module.css";
import narrowPage from "@/shared/ui/narrowPage.module.css";
import pageTitle from "@/shared/ui/pageTitle.module.css";
import styles from "./GitRecordView.module.css";

/** 저장 중일 때 상태를 다시 묻는 사이 */
const POLL_INTERVAL_MS = 3_000;
/** 연달아 이만큼 답을 받지 못하면 저절로 묻기를 멈춘다 */
const POLL_FAILURE_LIMIT = 3;
/** "지금 저장"의 간격(backend 가 정한다) — 브라우저의 시계가 틀려도 이보다 오래 막지 않는다 */
const SAVE_INTERVAL_MS = 5 * 60_000;
const MINUTE_MS = 60_000;

const NEW_REPOSITORY_URL = "https://github.com/new";
/** 내 계정에 설치한 App 의 목록 */
const INSTALLATIONS_URL = "https://github.com/settings/installations";

/** `recheck` — 되었는지 모르는 때라 "다시 확인" 단추를 함께 보인다 */
type Message = { role: "status" | "alert"; text: string; recheck?: boolean } | null;

function GitHubLink({ href, className, children }: { href: string; className?: string; children: string }) {
  return <a href={href} className={className} target="_blank" rel="noopener noreferrer">{children}<span className={styles.newTab}> (새 탭)</span></a>;
}

/** 저장이 끝난 것을 알리는 글 — 실패의 까닭은 화면이 따로 보인다. 성공 시각이 그대로면 저장했다고 말하지 않고, 다른 연결이 되었으면 견줄 수 없어 아무 말도 하지 않는다 */
function finishedMessage(before: GitRecordLink, after: GitRecordLink): Message {
  if (after.reason !== null || after.linkId !== before.linkId) return null;
  if (after.lastSuccessAt !== null && after.lastSuccessAt !== before.lastSuccessAt) return { role: "status", text: "저장했습니다." };
  return { role: "alert", text: "저장하지 않고 끝났습니다. 저장하는 동안 기록을 지웠거나 연결이 바뀌었을 수 있습니다." };
}

/** 화면의 종류와 연결 — 이것이 바뀌면 앞선 일의 글 · 확인해 둔 저장소 · 칸 안의 초점은 지금 화면의 것이 아니다 */
function screenOf(status: GitRecordStatus | null | undefined): string {
  if (status === undefined || status === null) return "unknown";
  return status.kind === "on" && status.link !== null ? `linked ${status.link.linkId}` : status.kind;
}

/** 깃 저장의 쪽 — 상태를 묻고, 저장소를 확인해 연결하고, 지금 저장하고, 연결을 끊는다.
 *  누른 일의 답을 받지 못하면 되었는지 말하지 않고 상태를 다시 읽는다. 일을 시작하면 단추가 막히므로 초점을 칸(`panelRef`)에 두어 잃지 않게 한다 */
export default function GitRecordView() {
  /** undefined 는 묻기 전 · null 은 확인하지 못함 */
  const [status, setStatus] = useState<GitRecordStatus | null | undefined>(undefined);
  /** 하고 있는 일의 글 — 있는 동안 단추를 막는다 */
  const [busyText, setBusyText] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [repository, setRepository] = useState<CheckedRepository | null>(null);
  const [pollingStopped, setPollingStopped] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const headingId = useId();
  /** 마지막 물음 · 일의 차례 — 늦게 온 앞의 답이 뒤의 것을 덮지 않게. 쪽을 떠나면 모든 답을 버린다 */
  const latestTurn = useRef(0);
  const statusRef = useRef<GitRecordStatus | null | undefined>(undefined);
  const working = useRef(false);
  /** 일하는 동안 기록이 지워졌음(로그아웃된다) — 일의 답을 그린 뒤 상태를 한 번 더 읽는다 */
  const recordsDeletedWhileWorking = useRef(false);

  const applyStatus = useCallback((next: GitRecordStatus | null) => {
    const previous = statusRef.current;
    statusRef.current = next;
    setStatus(next);
    if (next !== null) setPollingStopped(false);
    if (screenOf(previous) !== screenOf(next)) {
      setMessage(null);
      setRepository(null);
      if (panelRef.current?.contains(document.activeElement)) panelRef.current.focus();   // 초점이 있던 것이 사라진다
    }
    if (previous?.kind === "on" && previous.link?.saving && next?.kind === "on" && next.link !== null && !next.link.saving) {
      setMessage(finishedMessage(previous.link, next.link));
    }
  }, []);

  /** 상태를 다시 읽어 그린다 — 그 사이 다른 물음이나 일이 시작됐으면 버리고 undefined */
  const readStatus = useCallback(async () => {
    const thisTurn = ++latestTurn.current;
    const next = await loadGitRecord();
    if (thisTurn !== latestTurn.current) return undefined;
    applyStatus(next);
    return next;
  }, [applyStatus]);

  useEffect(() => {
    // GitHub 이 붙여 보낸 질의(설치 번호 등)는 쓰지 않는다 — 남겨 두면 로그인 링크가 돌아올 경로에 싣는다
    if (window.location.search !== "") window.history.replaceState(window.history.state, "", window.location.pathname);
    const readAfterDeletion = () => {   // 로그인한 채 기록을 지우면 로그아웃된다
      if (working.current) recordsDeletedWhileWorking.current = true;
      else void readStatus();
    };
    void readStatus();
    window.addEventListener(QUIZ_RECORDS_DELETED_EVENT, readAfterDeletion);
    return () => {
      latestTurn.current += 1;
      window.removeEventListener(QUIZ_RECORDS_DELETED_EVENT, readAfterDeletion);
    };
  }, [readStatus]);

  const link = status?.kind === "on" ? status.link : null;
  const polling = link?.saving === true && busyText === null && !pollingStopped;
  useEffect(() => {
    if (!polling) return;
    let active = true;
    let asking = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (active && !asking && document.visibilityState !== "hidden") timer = setTimeout(ask, POLL_INTERVAL_MS);
    };
    const ask = async () => {
      asking = true;
      const thisTurn = ++latestTurn.current;
      const next = await loadGitRecord();
      asking = false;
      if (!active) return;
      if (thisTurn === latestTurn.current) {
        failures = next === null ? failures + 1 : 0;
        if (next !== null) {
          applyStatus(next);
          if (next.kind !== "on" || next.link?.saving !== true) return;
        }
        if (failures >= POLL_FAILURE_LIMIT) {
          setPollingStopped(true);
          return;
        }
      }
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [polling, applyStatus]);

  const startWork = (text: string) => {
    working.current = true;
    panelRef.current?.focus();
    setBusyText(text);
    setMessage(null);
  };
  const finishWork = async () => {
    while (recordsDeletedWhileWorking.current) {
      recordsDeletedWhileWorking.current = false;
      await readStatus();
    }
    working.current = false;
    setBusyText(null);
  };

  /** 일 하나를 보낸다. 끝났으면 `onDone`, 꺼짐 · 로그아웃이면 그 화면으로, 거절이나 모름이면 `onFailed` */
  const perform = async <T,>(text: string, send: () => Promise<GitRecordReply<T>>, onDone: (value: T) => void, onFailed: (refusedCode: string | null) => Promise<void> | void) => {
    latestTurn.current += 1;   // 앞서 나간 물음의 답은 옛것이다 — 일하는 동안에는 새 물음이 나가지 않는다
    startWork(text);
    const reply = await send();
    if (panelRef.current === null) return;   // 쪽을 떠났다
    if (reply.kind === "done") onDone(reply.value);
    else if (reply.kind === "refused") await onFailed(reply.code);
    else if (reply.kind === "unconfirmed") await onFailed(null);
    else applyStatus(reply);
    await finishWork();
  };

  /** 연결 · 저장 · 끊기를 거절당했거나 되었는지 모를 때 — 모르거나 화면이 옛것이면 상태를 다시 읽고 알린다 */
  const reportFailure = (action: string, textOf = refusalText) => async (refusedCode: string | null) => {
    const refusal: Message = refusedCode === null ? null : { role: "alert", text: textOf(refusedCode) };
    if (refusedCode !== null && !STALE_SCREEN_REFUSALS.includes(refusedCode)) {
      setMessage(refusal);
      return;
    }
    setBusyText("상태를 다시 읽는 중입니다…");
    const next = await readStatus();
    if (next?.kind === "off" || next?.kind === "login_required") return;
    if (refusedCode === "saving" && next && next.link?.saving !== true) {
      setMessage({ role: "alert", text: OTHER_SAVE_FINISHED_TEXT });
      return;
    }
    // 상태를 읽지 못했음은 화면이 이 글에 이어 말한다
    const reread = next === null ? "" : " 상태를 다시 읽었습니다. 요청이 늦게 처리될 수 있으니 잠시 뒤 '다시 확인'을 눌러 주세요.";
    setMessage(refusal ?? { role: "alert", text: `${action}에 대한 답을 받지 못했습니다.${reread}`, recheck: true });
  };

  const setLink = (next: GitRecordLink | null) =>
    applyStatus({ kind: "on", installUrl: status?.kind === "on" ? status.installUrl : null, link: next });

  const check = () => perform("GitHub 에서 저장소를 확인하는 중입니다…", checkRepository, setRepository, (refusedCode) => {
    setRepository(null);
    setMessage({ role: "alert", text: refusedCode !== null ? refusalText(refusedCode) : "저장소를 확인하지 못했습니다. 연결은 바뀌지 않았습니다. 잠시 뒤 다시 시도해 주세요." });
  });
  const connect = (publicConfirmed: boolean) => {
    if (repository === null) return;
    const { id } = repository;
    void perform("저장소를 연결하는 중입니다…", () => linkRepository(id, publicConfirmed), (next) => {
      setRepository(null);
      setLink(next);
      // 저장 중이 아니면 시작하지 못했는지 이미 끝났는지 모른다
      setMessage({ role: "status", text: next.saving ? "연결했습니다. 첫 저장을 시작했습니다." : "연결했습니다." });
    }, async (refusedCode) => {
      setRepository(null);
      await reportFailure("연결")(refusedCode);
    });
  };
  const save = (shown: GitRecordLink) => {
    setRepository(null);
    void perform("저장을 시작하는 중입니다…", () => saveNow(shown.linkId), (next) => {
      setLink(next);
      if (!next.saving) setMessage(finishedMessage(shown, next));
    }, reportFailure("저장", saveRefusalText));
  };
  const unlink = (shown: GitRecordLink) => {
    setRepository(null);
    void perform("연결을 끊는 중입니다…", () => unlinkRepository(shown.linkId), (existed) => {
      setLink(null);
      setMessage({ role: "status", text: existed ? "연결을 끊었습니다. 저장소에 올라간 파일은 그대로 남아 있습니다." : "이미 끊겨 있었습니다." });
    }, reportFailure("연결 끊기"));
  };
  const recheck = async () => {
    startWork("상태를 확인하는 중입니다…");
    await readStatus();
    await finishWork();
  };

  const busy = busyText !== null;
  const savingUnknown = pollingStopped && link?.saving === true;
  const statusText = busyText ?? (status === undefined ? "상태를 확인하는 중입니다…" : null)
    ?? (message?.role === "status" ? message.text : null) ?? (link?.saving && !savingUnknown ? "저장하는 중입니다. 끝나면 여기에 알립니다." : "");
  const alertText = [
    message?.role === "alert" ? message.text : null,
    status === null ? "지금의 상태를 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요." : null,
    savingUnknown ? "저장이 끝났는지 확인하지 못했습니다. '다시 확인'을 눌러 주세요." : null,
  ].filter((text) => text !== null).join(" ");
  const steps = status?.kind === "on" && (
    <ConnectSteps key={repository?.id} installUrl={status.installUrl} repository={repository} relinking={status.link !== null} busy={busy}
                  onCheck={check} onConnect={connect} onCancel={() => { setRepository(null); panelRef.current?.focus(); }} />
  );

  return (
    <main className={narrowPage.page}>
      <div className={pageTitle.head}><h1 className={pageTitle.title}>GitHub 저장소에 기록 저장</h1></div>
      <section ref={panelRef} tabIndex={-1} aria-labelledby={headingId} className={styles.panel}>
        <h2 id={headingId}>{panelHeading(status)}</h2>
        <p role="status" className={styles.status}>{statusText}</p>
        {alertText !== "" && !busy && <p role="alert" className={styles.alert}>{alertText}</p>}
        {!busy && (status === null || savingUnknown || message?.recheck === true) && (
          <p><button type="button" className={button.secondary} onClick={recheck}>다시 확인</button></p>
        )}
        {status?.kind === "off" && <p>GitHub 저장소에 저장하는 기능은 아직 준비 중입니다.</p>}
        {status?.kind === "login_required" && <LoginPanel />}
        {status?.kind === "on" && status.link !== null && (
          <LinkedPanel key={status.link.linkId} link={status.link} savingUnknown={savingUnknown} busy={busy} onSave={save} onUnlink={unlink} />
        )}
        {status?.kind === "on" && status.link === null && (
          <>
            <p>
              쓴 답과 채점, 예측과 대조의 설명, 연결해 쓴 글, 읽음 표시를 내 GitHub 저장소의 <code>study-record</code> 폴더에 파일로 저장합니다.
              연결하면 한 번 저장하고, 그 뒤에는 하루에 한 번(새벽 5시 무렵) 자동으로 저장합니다. &apos;지금 저장&apos;으로 바로 저장할 수도 있습니다. 커밋은 내 GitHub 계정의 이름으로 남습니다.
            </p>
            {steps}
          </>
        )}
        {link !== null && link.reason !== null && !link.saving && RELINK_REASONS.includes(link.reason) && (
          <>
            <h3>다시 연결하기</h3>
            {steps}
          </>
        )}
      </section>
      <p className={styles.notice}><Link href="/account/data-notice">저장하는 정보와 지우는 법</Link></p>
    </main>
  );
}

function panelHeading(status: GitRecordStatus | null | undefined): string {
  if (status === undefined || status === null) return "저장 상태";
  if (status.kind === "off") return "아직 준비 중입니다";
  if (status.kind === "login_required") return "로그인이 필요합니다";
  if (status.link === null) return "저장소 연결하기";
  if (status.link.saving) return "저장하는 중";
  return status.link.state === "stopped" ? "저장이 멈췄습니다" : "연결된 저장소";
}

function LoginPanel() {
  const account = useLatestAccount();
  const applicationsOpen = account?.kind === "anonymous" && account.applicationsOpen === true;
  return (
    <>
      <p>로그인한 뒤에 저장소를 연결할 수 있습니다.</p>
      <p><LoginLink className={button.primary} applicationsOpen={applicationsOpen}>{applicationsOpen ? "GitHub 로 로그인 · 가입 신청" : "GitHub 로 로그인"}</LoginLink></p>
    </>
  );
}

/** 저장소를 고르고 확인해 연결하는 걸음 — 확인한 저장소가 있으면 그것을 보이고 연결을 묻는다 */
function ConnectSteps({ installUrl, repository, relinking, busy, onCheck, onConnect, onCancel }: {
  installUrl: string | null; repository: CheckedRepository | null; relinking: boolean; busy: boolean;
  onCheck: () => void; onConnect: (publicConfirmed: boolean) => void; onCancel: () => void;
}) {
  const [publicConfirmed, setPublicConfirmed] = useState(false);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const warningId = useId();
  useEffect(() => { if (repository !== null) confirmationRef.current?.focus(); }, [repository]);

  if (repository !== null) {
    return (
      <div role="group" aria-label="연결할 저장소 확인" aria-describedby={repository.private ? nameId : `${nameId} ${warningId}`} ref={confirmationRef} tabIndex={-1} className={styles.confirmation}>
        <p>이 저장소를 연결할까요?</p>
        <p id={nameId} className={styles.candidate}><strong className={styles.repositoryName}>{repository.name}</strong> ({repository.private ? "비공개" : "공개"})</p>
        {!repository.private && (
          <>
            <p id={warningId} className={styles.publicWarning}>
              <strong>공개 저장소입니다. 쓴 답이 누구에게나 보입니다.</strong> 연결해 두면 새로 쓴 답도 하루에 한 번 자동으로 올라갑니다. 연결을 끊으면 멈춥니다.
              비공개로 저장하려면 GitHub 에서 저장소를 비공개로 바꾼 뒤 다시 확인해 주세요.
            </p>
            <label className={styles.publicConfirmation}>
              <input type="checkbox" aria-describedby={warningId} checked={publicConfirmed} disabled={busy} onChange={(event) => setPublicConfirmed(event.target.checked)} />
              공개 저장소에 올라가는 것을 알고 있습니다
            </label>
          </>
        )}
        {repository.fork && <p>포크한 저장소라 저장한 커밋이 GitHub 의 기여 그래프에 나타나지 않습니다.</p>}
        <p className={styles.actions}>
          <button type="button" className={button.primary} disabled={busy || (!repository.private && !publicConfirmed)}
                  aria-describedby={repository.private ? undefined : warningId}
                  onClick={() => onConnect(!repository.private && publicConfirmed)}>연결</button>
          <button type="button" className={button.secondary} disabled={busy} onClick={onCancel}>그만두기</button>
        </p>
      </div>
    );
  }
  return (
    <ol className={styles.steps}>
      {!relinking && (
        <li><div>
          <strong>비공개 저장소를 하나 만듭니다.</strong> 공개 저장소에 저장하면 쓴 답을 누구나 볼 수 있습니다. 이미 있는 저장소를 써도 됩니다.
          <br /><GitHubLink href={NEW_REPOSITORY_URL} className={button.secondary}>GitHub 에서 새 저장소 만들기</GitHubLink>
        </div></li>
      )}
      <li><div>
        <strong>{relinking ? "GitHub 에서 저장소가 하나만 골라져 있는지 봅니다." : "GitHub 에서 그 저장소 하나만 고릅니다."}</strong> &quot;Only select repositories&quot;를 고르고 저장소를 하나만 넣어 주세요.
        <br />
        {installUrl !== null ? <GitHubLink href={installUrl} className={button.secondary}>GitHub 에서 저장소 고르기</GitHubLink> : "저장소를 고르는 주소를 받지 못했습니다. 잠시 뒤 쪽을 새로 열어 주세요."}
      </div></li>
      <li><div>
        <strong>돌아와서 연결을 확인합니다.</strong> 고른 저장소를 보여 드리고, 연결할지 한 번 더 묻습니다.
        <br /><button type="button" className={button.primary} disabled={busy} onClick={onCheck}>연결 확인</button>
      </div></li>
    </ol>
  );
}

/** 다음에 저장할 수 있는 때까지 기다리는 중인가 — 때가 되면 저절로 풀린다 */
function useWaiting(until: string | null): boolean {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const remaining = until === null ? 0 : Math.min(Date.parse(until) - Date.now(), SAVE_INTERVAL_MS);
    setWaiting(remaining > 0);
    if (remaining <= 0) return;
    const timer = setTimeout(() => setWaiting(false), remaining);
    return () => clearTimeout(timer);
  }, [until]);
  return waiting;
}

function LinkedPanel({ link, savingUnknown, busy, onSave, onUnlink }: {
  link: GitRecordLink; savingUnknown: boolean; busy: boolean; onSave: (shown: GitRecordLink) => void; onUnlink: (shown: GitRecordLink) => void;
}) {
  const [unlinkAsked, setUnlinkAsked] = useState(false);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const unlinkButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationTextId = useId();
  const waitingTextId = useId();
  const waiting = useWaiting(link.nextManualSaveAt);
  useEffect(() => { if (unlinkAsked) confirmationRef.current?.focus(); }, [unlinkAsked]);

  const becamePublic = link.reason === "became_public";
  const alertText = saveAlertText(link);
  return (
    <>
      {alertText !== null && <p role="alert" className={becamePublic ? styles.publicWarning : styles.alert}>{alertText}</p>}
      <dl className={styles.facts}>
        <div><dt>저장소</dt><dd className={styles.repositoryName}>{link.repositoryName}</dd></div>
        <div>
          <dt>공개 여부</dt>
          <dd className={becamePublic || !link.private ? styles.public : undefined}>{becamePublic ? "공개로 바뀜" : link.private ? "비공개" : "공개(쓴 답이 누구에게나 보입니다)"} · 마지막으로 확인한 때 기준</dd>
        </div>
        <div><dt>마지막 저장</dt><dd>{link.lastSuccessAt === null ? "아직 없습니다" : `${koreanTime(link.lastSuccessAt)} (한국 시간)`}</dd></div>
        {link.reason !== null && link.lastAttemptAt !== null && !link.saving && (
          <div><dt>저장하지 못한 때</dt><dd>{`${koreanTime(link.lastAttemptAt)} (한국 시간)`}</dd></div>
        )}
        {link.nextAutoSaveAt !== null && (
          <div><dt>다음 자동 저장</dt><dd>{Date.parse(link.nextAutoSaveAt) > Date.now() ? `${koreanTime(link.nextAutoSaveAt)} (한국 시간)` : "곧 합니다"}</dd></div>
        )}
      </dl>
      <p className={styles.actions}>
        <button type="button" className={button.secondary} disabled={busy || waiting || (link.saving && !savingUnknown)}
                aria-describedby={waiting ? waitingTextId : undefined} onClick={() => onSave(link)}>지금 저장</button>
        <button type="button" ref={unlinkButtonRef} className={button.secondary} disabled={busy} onClick={() => setUnlinkAsked(true)}>연결 끊기</button>
      </p>
      {waiting && !link.saving && link.nextManualSaveAt !== null && (
        <p id={waitingTextId} className={styles.quiet}>
          {`저장은 5분에 한 번 할 수 있습니다. ${koreanTime(new Date(Date.parse(link.nextManualSaveAt) + MINUTE_MS - 1).toISOString()).slice(-5)}부터 다시 누를 수 있습니다.`}
        </p>
      )}
      {unlinkAsked && (
        <div role="group" aria-label="연결을 끊기 전 확인" aria-describedby={confirmationTextId} ref={confirmationRef} tabIndex={-1} className={styles.confirmation}>
          <p id={confirmationTextId}>
            연결을 끊으면 더 저장하지 않습니다. <strong>저장소에 이미 올라간 파일은 그대로 남습니다.</strong>
            {link.saving && " 지금 하고 있는 저장은 끝까지 올라갈 수 있습니다."} 사이트의 학습 기록은 지워지지 않습니다.
          </p>
          <p className={styles.actions}>
            <button type="button" className={button.secondary} disabled={busy} onClick={() => { setUnlinkAsked(false); onUnlink(link); }}>연결 끊기 확인</button>
            <button type="button" className={button.secondary} disabled={busy} onClick={() => { setUnlinkAsked(false); unlinkButtonRef.current?.focus(); }}>그만두기</button>
          </p>
        </div>
      )}
      <p className={styles.quiet}>
        연결을 끊어도 GitHub 에 설치한 App 은 남습니다. App 의 설치는 <GitHubLink href={link.settingsUrl ?? INSTALLATIONS_URL}>GitHub 설정</GitHubLink>에서 바꾸거나 지울 수 있습니다.
      </p>
    </>
  );
}

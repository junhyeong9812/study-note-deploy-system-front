"use client";
import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import Link from "next/link";
import { isLoggedOut, refreshAccount, useLatestAccount } from "@/shared/lib/account";
import { isFocusLost, mayTakeFocus } from "@/shared/ui/mayTakeFocus";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import type { LearningTopicRef } from "@/features/learning/lib/learningPaths";
import {
  DISCONNECTED_NOTICE, ROADMAP_QUESTION_MAX_LENGTH, askRoadmap, enterRoadmapPanel, isTooLongQuestion, loadRoadmapConversation, noteRoadmapAccount,
  retryRoadmapConversation, setRoadmapDraft, setRoadmapOpen, useRoadmapState, type RoadmapMessage, type RoadmapState,
} from "@/features/learning/lib/roadmapConversation";
import LoginForClaude from "./LoginForClaude";
import styles from "./RoadmapAgentPanel.module.css";

/** 시스템이 계산한 진행 — 쪽이 이미 받은 `GET /api/learning/paths` 의 답에서 센 것 */
export interface RoadmapProgressSummary {
  completed: number; inProgress: number;
  currentPath: { name: string; completed: number; total: number } | null;
}

const EXAMPLE_QUESTIONS = ["지금 상황 정리하기", "다음에 뭘 할까?", "복습은 언제?"];

interface ShownMessage extends RoadmapMessage { unsaved?: boolean }

/** 보일 차례의 대화 — 저장된 대화 사이에 방금 받은 답을 받은 자리에 끼우고, 기다리는 질문을 맨 뒤에 둔다 */
function shownMessages({ conversation, receivedAnswers, pendingQuestion }: RoadmapState): ShownMessage[] {
  const shown: ShownMessage[] = [...(conversation?.messages ?? [])];
  [...receivedAnswers].reverse().forEach(({ question, answer, recommendations, saved, position }) => {
    shown.splice(position, 0, { role: "user", content: question }, { role: "assistant", content: answer, recommendations, unsaved: !saved });
  });
  if (pendingQuestion !== null) shown.push({ role: "user", content: pendingQuestion });
  return shown;
}

/** 서버가 경로에 있는 주제인지 확인해 준 추천 — 대화에서 링크는 이것뿐이다 */
function Recommendations({ topics }: { topics: LearningTopicRef[] }) {
  if (topics.length === 0) return null;
  return (
    <div className={styles.recommendations}>
      <span>추천</span>
      <ul>
        {topics.map(({ topic, name }) => (
          <li key={topic}><Link href={`/wiki/${topic}`}>{`${topic.split("/").slice(0, 2).join("/")} · ${name}`}</Link></li>
        ))}
      </ul>
    </div>
  );
}

/** 대화 — 글은 받은 글자 그대로 그린다(마크다운 · HTML · 주소를 링크로 바꾸지 않는다). 새 말이 오면 마지막 질문이 위에 오게 안에서만 굴린다 */
function ConversationLog({ messages }: { messages: ShownMessage[] }) {
  const logRef = useRef<HTMLDivElement>(null);
  const lastQuestionRef = useRef<HTMLDivElement>(null);
  const lastQuestionIndex = messages.findLastIndex((message) => message.role === "user");
  useEffect(() => {
    if (logRef.current && lastQuestionRef.current) logRef.current.scrollTop = lastQuestionRef.current.offsetTop;
  }, [messages.length]);
  return (
    <div role="log" aria-label="로드맵 대화" tabIndex={0} ref={logRef} className={styles.log}>
      {messages.map((message, index) => (
        <div key={index} ref={index === lastQuestionIndex ? lastQuestionRef : undefined} className={styles.message}>
          <span className={styles.speaker}>{message.role === "user" ? "나" : "Claude"}</span>
          <p className={styles.content}>{message.content}</p>
          {message.recommendations && <Recommendations topics={message.recommendations} />}
          {message.unsaved && <p className={styles.quiet}>이 답은 저장하지 못했습니다. 다시 열면 이 답이 보이지 않습니다.</p>}
        </div>
      ))}
    </div>
  );
}

/** 학습 기록이 없는 방문자 — 모델 없이 시작 링크와 절차만. 경로의 쪽으로 잇는다(주제는 방문자의 진행마다 다르다) */
function StartGuide({ firstPath }: { firstPath: { id: string; name: string } | null }) {
  return (
    <>
      {firstPath && <p><Link href={`/learn/${firstPath.id}`}>{`첫 경로 보기: ${firstPath.name}`}</Link></p>}
      <ol className={styles.steps}>
        <li>글을 읽기 전에 답을 예측해 적고, 읽은 글과 맞춰 봅니다.</li>
        <li>글을 덮고 퀴즈에 답합니다. 끝낸 주제가 진행에 쌓입니다.</li>
        <li>날짜가 되면 오늘의 복습에서 다시 풉니다. 기록이 생기면 여기에서 Claude 에게 물을 수 있습니다.</li>
      </ol>
    </>
  );
}

/** 시스템이 센 진행 한 줄 — 방문자가 바뀌었으면 앞사람의 수라 보이지 않고 쪽을 다시 열게 한다(`a` — 서버에서 다시 받는다) */
function ProgressLine({ progress, visitorChanged }: { progress: RoadmapProgressSummary | null; visitorChanged: boolean }) {
  if (visitorChanged) {
    return <p className={styles.quiet}>로그인 상태나 기록이 바뀌었습니다. <a href="/learn">다시 열면</a> 지금의 진행이 보입니다.</p>;
  }
  if (progress === null) return null;
  const { completed, inProgress, currentPath } = progress;
  return (
    <p className={styles.quiet}>
      {`끝낸 주제 ${completed} · 공부 중 ${inProgress}`}
      {currentPath && ` · 지금 경로 ${currentPath.name} ${currentPath.completed}/${currentPath.total}`}
    </p>
  );
}

/** 잠그며 잃은 초점을 입력 칸에 돌려준다 — 보낼 때 초점이 이 칸 안에 있었고 그 뒤 아무것도 누르지 않았을 때만.
 *  돌려주는 함수는 보내기 직전에 부른다. 질문 칸이 사라질 때 초점이 이 몸 안에 있었거나 돌려줄 것이었으면 `focusLeft` 에 남긴다 */
function useFocusReturn(
  formRef: RefObject<HTMLElement | null>, inputRef: RefObject<HTMLInputElement | null>, waiting: boolean, focusLeft: RefObject<boolean>,
): () => void {
  const returnsFocus = useRef(false);
  useLayoutEffect(() => {
    const body = formRef.current?.parentElement;
    // DOM 에서 빠지기 전에 불린다 — 그 뒤에는 초점이 어디에 있었는지 알 수 없다
    return () => { focusLeft.current = returnsFocus.current || (!isFocusLost() && body?.contains(document.activeElement) === true); };
  }, [formRef, focusLeft]);
  useEffect(() => {
    if (!waiting) {
      if (returnsFocus.current && document.activeElement === document.body) inputRef.current?.focus({ preventScroll: true });
      returnsFocus.current = false;
      return;
    }
    const forget = () => { returnsFocus.current = false; };
    document.addEventListener("pointerdown", forget, true);
    document.addEventListener("keydown", forget, true);
    return () => {
      document.removeEventListener("pointerdown", forget, true);
      document.removeEventListener("keydown", forget, true);
    };
  }, [waiting, inputRef]);
  return () => { returnsFocus.current = formRef.current?.contains(document.activeElement) ?? false; };
}

function QuestionForm({ state, focusLeft }: { state: RoadmapState; focusLeft: RefObject<boolean> }) {
  const inputId = useId();
  const formRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const waiting = state.pendingQuestion !== null;
  const tooLong = isTooLongQuestion(state.draft);
  const rememberFocus = useFocusReturn(formRef, inputRef, waiting, focusLeft);
  const send = (question: string) => {
    rememberFocus();
    void askRoadmap(question);
  };
  return (
    <div ref={formRef} className={styles.asking}>
      <div className={styles.examples}>
        {EXAMPLE_QUESTIONS.map((question) => (
          <button key={question} type="button" className={styles.button} disabled={waiting} onClick={() => send(question)}>{question}</button>
        ))}
      </div>
      <form className={styles.form} onSubmit={(event) => { event.preventDefault(); send(state.draft); }}>
        <label htmlFor={inputId}>질문</label>
        <input id={inputId} ref={inputRef} type="text" autoComplete="off" className={styles.input}
               placeholder="학습의 순서와 흐름을 물어보세요" value={state.draft} disabled={waiting}
               aria-invalid={tooLong || undefined} aria-describedby={tooLong ? `${inputId}-too-long` : undefined}
               onChange={(event) => setRoadmapDraft(event.target.value)} />
        <button type="submit" className={styles.button} disabled={waiting || tooLong || state.draft.trim() === ""}>보내기</button>
      </form>
      {tooLong && <p id={`${inputId}-too-long`} role="alert" className={styles.tooLong}>{`${ROADMAP_QUESTION_MAX_LENGTH}자를 넘어 보낼 수 없습니다. 줄여 주세요.`}</p>}
    </div>
  );
}

function SentToClaude() {
  return (
    <>
      <p className={styles.quiet}>모델의 답은 틀릴 수 있습니다. 진행은 퀴즈 기록으로 정하고, 추천은 답 아래의 목록이 기준입니다.</p>
      <details className={styles.quiet}>
        <summary>Claude 에 보내는 것</summary>
        <p>
          보내는 것: 이번 질문, 이 칸의 최근 대화, 학습 진행의 요약(경로마다 끝낸 수와 다음 주제, 지금 경로의 주제마다의 상태와 답한 수 · 맞은 수, 끝낸 주제와 날짜, 틀린 문항의 번호와 수,
          힌트를 쓴 수, 최근 14일의 날짜별 수, 오늘 복습할 수).
        </p>
        <p>따로 싣지 않는 것: 퀴즈에 쓴 답과 모델의 의견. 다만 질문에 직접 적은 글은 그대로 보냅니다.</p>
        <p>이 칸의 대화는 마지막 대화부터 7일이 지나면 지워지고, 그 전에 &apos;내 기록 지우기&apos;로 지울 수 있습니다.</p>
      </details>
    </>
  );
}

/** 로그인하지 않은 사람에게 질문 칸 대신 — 보내지 못한 질문이 있으면 옮겨 적을 수 있게 보인다.
 *  초점을 가진 질문 칸이 이것으로 바뀌었으면 초점을 이어받는다 */
function LoginInstead({ unsentQuestion, focusLeft }: { unsentQuestion: string; focusLeft: RefObject<boolean> }) {
  const guideRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusLeft.current && isFocusLost() && mayTakeFocus(guideRef.current)) guideRef.current?.focus();
    focusLeft.current = false;
  }, [focusLeft]);
  return (
    <div ref={guideRef} tabIndex={-1} className={styles.asking}>
      <LoginForClaude benefit="로드맵에게 물을" className={styles.quiet} />
      {unsentQuestion !== "" && <p className={styles.quiet}>{`보내지 못한 질문: ${unsentQuestion}`}</p>}
    </div>
  );
}

/** 펼친 몸 — 기록이 있으면 대화와 질문 칸(로그인하지 않았으면 로그인 안내), 없으면 시작 안내, 읽지 못했으면 다시 불러오기만 */
function PanelBody({ state, loggedOut, progress, firstPath }: { state: RoadmapState; loggedOut: boolean } & Omit<RoadmapAgentPanelProps, "className">) {
  const focusLeft = useRef(false);
  const recordProgress = state.conversation?.progress ?? "unavailable";
  const messages = shownMessages(state);
  const waiting = state.pendingQuestion !== null;
  // 끊긴 질문을 다시 확인한 결과가 있으면 그것이 끊겼다는 글을 대신한다
  const notices = [state.notice, state.disconnected && !state.loadNotice ? DISCONNECTED_NOTICE : null, state.loadNotice].filter((notice) => notice !== null).join(" ");
  return (
    <>
      {recordProgress === "loaded" && <ProgressLine progress={progress} visitorChanged={state.visitorChanged} />}
      {recordProgress === "none" && <StartGuide firstPath={firstPath} />}
      {messages.length > 0 && <ConversationLog messages={messages} />}
      <p role="status" className={styles.status}>{waiting ? "Claude 가 답을 쓰는 중입니다" : notices}</p>
      {recordProgress === "loaded" && state.disconnected !== null && !waiting && (
        <p><button type="button" className={styles.button} onClick={retryRoadmapConversation}>다시 불러오기</button></p>
      )}
      {recordProgress === "unavailable" && (
        <p className={styles.quiet}>
          학습 기록이나 대화를 읽지 못해 지금은 물을 수 없습니다.{" "}
          <button type="button" className={styles.button} onClick={retryRoadmapConversation}>다시 불러오기</button>
        </p>
      )}
      {recordProgress !== "unavailable" && loggedOut && <LoginInstead unsentQuestion={state.draft} focusLeft={focusLeft} />}
      {recordProgress === "loaded" && !loggedOut && <><QuestionForm state={state} focusLeft={focusLeft} /><SentToClaude /></>}
    </>
  );
}

interface RoadmapAgentPanelProps { progress: RoadmapProgressSummary | null; firstPath: { id: string; name: string } | null; className?: string }

/** `/learn` 의 "로드맵에게 묻기" — 서버 렌더에는 없다. 마운트 뒤 대화를 물어 기능이 켜졌다는 답을 받은 뒤에만 접힌 칸으로 선다:
 *  꺼짐 · 이 주소가 없는 옛 backend · 닿지 못함이면 아무것도 그리지 않는다(쪽은 칸이 없던 때와 같다).
 *  답을 받기 전에는 자리(`className`)만 비워 두어 칸이 서도 옆과 아래가 밀리지 않게 하고, 그릴 것이 없다고 알면 자리도 접는다 */
export default function RoadmapAgentPanel({ progress, firstPath, className }: RoadmapAgentPanelProps) {
  const state = useRoadmapState();
  const account = useLatestAccount();
  const bodyId = useId();
  const shown = state.conversation !== null || state.loadFailed;

  useEffect(() => enterRoadmapPanel(QUIZ_RECORDS_DELETED_EVENT), []);

  // 이 탭으로 돌아오면 다시 묻는다 — 다른 탭에서 로그인 · 로그아웃했거나 물었을 수 있다
  useEffect(() => {
    if (!shown) return;
    const reloadWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      void loadRoadmapConversation();
      void refreshAccount();
    };
    document.addEventListener("visibilitychange", reloadWhenVisible);
    return () => document.removeEventListener("visibilitychange", reloadWhenVisible);
  }, [shown]);

  useEffect(() => noteRoadmapAccount(account), [account]);

  return (
    <div className={className} hidden={state.settled && !shown}>
      {shown && (
        <section aria-label="로드맵에게 묻기" className={styles.panel}>
          <h2 className={styles.title}>
            <button type="button" aria-expanded={state.open} aria-controls={bodyId} className={styles.toggle} onClick={() => setRoadmapOpen(!state.open)}>
              <span>로드맵에게 묻기</span><span aria-hidden="true">{state.open ? "접기" : "펼치기"}</span>
            </button>
          </h2>
          <div id={bodyId} hidden={!state.open} className={styles.body}>
            {state.open && <PanelBody state={state} loggedOut={state.loginRequired || isLoggedOut(account)} progress={progress} firstPath={firstPath} />}
          </div>
        </section>
      )}
    </div>
  );
}

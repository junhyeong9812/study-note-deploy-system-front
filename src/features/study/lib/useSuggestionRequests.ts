"use client";
import { useCallback, useRef, useState, type RefObject } from "react";
import { latestKnownAccount, refreshAccount, useLatestAccount, type Account } from "@/shared/lib/account";
import type { StudySuggestion } from "./studyTopic";
import { LOGIN_REQUIRED, mayAskAfterLogin, suggestionRefusalOf } from "./suggestionRefusal";

const WAITING_NOTICE = "Claude 가 내 답을 살피는 중입니다 — 기다리는 동안 먼저 골라도 됩니다.";
const FILLED_NOTICE = "Claude 의 제안을 채웠습니다 — 근거 구절을 살펴보고 확정해 주세요.";
const CHOOSE_BY_HAND: StudySuggestion = { manual: true };
/** 한 시도에 제안을 청하는 요청의 상한 — 처음 하나와, 로그인하지 않아 거절된 뒤 로그인한 것을 알았을 때 하나 */
const MAX_REQUESTS = 2;

/** 시도마다 청한 일 — `refusal` 은 마지막 까닭(받기 전 · 제안이 왔으면 null). `busy` 는 묻거나 기다리는 중 */
interface Asked { requests: number; refusal: string | null; busy: boolean }

export interface SuggestionScreen<Data> {
  path: string;
  /** 성공 봉투의 data → 화면의 상태(꼴이 틀리면 null) */
  read: (data: unknown) => Data | null;
  /** 받은 상태에서 그 시도(확정 전)의 제안 */
  suggestionIn: (data: Data, question: string, attemptId: string) => StudySuggestion | undefined;
  /** 제안을 그 시도에 얹은 새 상태 — 얹을 곳이 없으면(확정 뒤 · 다른 시도) 같은 상태 */
  withSuggestion: (data: Data, question: string, attemptId: string, suggestion: StudySuggestion) => Data;
}

/** 확정 칸의 채점 제안을 청한다 — 단계 학습과 오늘의 복습이 함께 쓴다(`screen` 은 모듈의 상수, 나머지도 바뀌지 않는 것을 준다).
 *  시도마다 한 번 청한다. 로그인하지 않아 거절된 시도만, 뒤에 로그인한 것을 알면 한 번 더 청한다 — 다른 까닭에는 저절로 다시 청하지 않는다.
 *  받지 못한 까닭은 `suggestionRefusals` 로 확정 칸이 보인다. 제안은 그 시도가 아직 확정 전일 때만 얹는다 */
export function useSuggestionRequests<Data>(
  screen: SuggestionScreen<Data>, dataRef: RefObject<Data | null>, deletionsRef: RefObject<number>,
  showData: (data: Data) => void, setNotice: (notice: string | ((current: string) => string)) => void,
) {
  const account = useLatestAccount();
  const [suggestionRefusals, setSuggestionRefusals] = useState<Readonly<Record<string, string | undefined>>>({});
  const askedRef = useRef(new Map<string, Asked>());

  const requestSuggestion = useCallback(async (question: string, attemptId: string) => {
    const asked = askedRef.current.get(attemptId) ?? { requests: 0, refusal: null, busy: false };
    askedRef.current.set(attemptId, asked);
    const mayAsk = asked.refusal === null ? asked.requests === 0
      : mayAskAfterLogin(asked.refusal) && account?.kind === "member" && asked.requests < MAX_REQUESTS;
    if (asked.busy || !mayAsk) return;

    const deletionsWhenAsked = deletionsRef.current;
    /** 제안을 기다리는 시도의 화면 — 기록을 지웠거나 그 시도를 이미 확정했으면 null */
    const waitingScreen = (): Data | null => {
      const current = dataRef.current;
      if (deletionsWhenAsked !== deletionsRef.current || current === null) return null;
      return screen.withSuggestion(current, question, attemptId, CHOOSE_BY_HAND) === current ? null : current;
    };
    const noteRefusal = (refusal: string | null) => {
      asked.refusal = refusal;
      setSuggestionRefusals((current) => ({ ...current, [attemptId]: refusal ?? undefined }));
    };
    const refuse = (refusal: string) => {
      noteRefusal(refusal);
      setNotice((current) => (current === WAITING_NOTICE ? "" : current));   // 까닭은 확정 칸이 알린다 — 여기서 되풀이하지 않는다
    };
    /** 한 번 청한 결과 — 제안(직접 고르기 포함)과 거절의 까닭 */
    const ask = async (askingAs: Account | null | undefined) => {
      let suggestion = CHOOSE_BY_HAND;
      let refusal = "";
      try {
        const response = await fetch(screen.path, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attempt_id: attemptId }),
        });
        const envelope = await response.json().catch(() => null);
        if (!response.ok) refusal = await suggestionRefusalOf(response.status, envelope, askingAs);
        const next = response.ok && envelope?.success === true ? screen.read(envelope.data) : null;
        suggestion = (next === null ? undefined : screen.suggestionIn(next, question, attemptId)) ?? CHOOSE_BY_HAND;
      } catch {
        // 닿지 못함 — 직접 고르기
      }
      return { suggestion, refusal };
    };

    asked.busy = true;
    try {
      let askingAs = account;
      if (account?.kind === "anonymous") {
        // 다른 탭에서 로그인했을 수 있다 — 청하지 않기로 하기 전에 한 번 다시 묻는다. 묻지 못하면 알던 대로
        askingAs = (await refreshAccount()) ?? account;
        if (waitingScreen() === null) return;
      }
      if (askingAs?.kind === "anonymous" || askingAs?.kind === "off") {
        refuse(LOGIN_REQUIRED);
        return;
      }
      while (true) {
        asked.requests += 1;
        noteRefusal(null);
        setNotice(WAITING_NOTICE);
        const { suggestion, refusal } = await ask(askingAs);
        const current = waitingScreen();
        if (current === null) return;
        if (mayAskAfterLogin(refusal)) {
          // 기다리는 사이 로그인한 것을 알았으면 바로 한 번 더. 아니면 로그인한 것을 알게 될 때 확정 칸이 다시 부른다
          askingAs = latestKnownAccount();
          if (askingAs?.kind === "member" && asked.requests < MAX_REQUESTS) continue;
          refuse(refusal);
          return;
        }
        showData(screen.withSuggestion(current, question, attemptId, suggestion));
        if (suggestion.manual) refuse(refusal);
        else setNotice(FILLED_NOTICE);
        return;
      }
    } finally {
      asked.busy = false;
    }
  }, [account, dataRef, deletionsRef, screen, setNotice, showData]);

  /** 기록을 지웠다 — 청한 일을 잊는다 */
  const forgetSuggestionRequests = useCallback(() => { askedRef.current = new Map(); }, []);
  return { suggestionRefusals, requestSuggestion, forgetSuggestionRequests };
}

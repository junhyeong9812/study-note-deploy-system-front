/** 제출 하나에 대한 Claude 의 의견 — 채점 결과와 따로 선 칸(계약: `TESTING-practice.md` "Claude 의 의견").
 *  부르는 쪽이 제출마다 새로 세운다(`key` = 제출 번호): 다른 제출 · 다른 문제로 옮기면 이 칸이 사라지고, 그 뒤에 온 답은 버린다.
 *  모든 글은 React 의 글자로만 그린다(마크다운 · HTML · 링크로 바꾸지 않는다). */
import { useEffect, useId, useRef, useState } from "react";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { REVIEW_DISCONNECTED_NOTICE, readReviewLookup, readReviewReply, type PracticeReview, type ReviewLocation } from "@/features/practice/lib/practiceReview";
import styles from "./PracticeWorkspace.module.css";

const WAITING_TEXT = "Claude 가 의견을 쓰는 중입니다(길면 1분).";
const RECEIVED_TEXT = "의견을 받았습니다.";
const UNSAVED_TEXT = "의견을 받았지만 저장하지 못했습니다. 이 제출을 다시 열면 보이지 않습니다.";

interface SubmissionReviewProps {
  submissionId: string;
  /** 통과한 제출 — 감출 답이 없어 세 단계를 모두 펴서 보인다 */
  passed: boolean;
  Heading: "h2" | "h3";
  /** 주인으로 확인되지 않았다 — 화면이 주인 전용의 것을 모두 거둔다 */
  onOwnerOnly: () => void;
}

export default function SubmissionReview({ submissionId, passed, Heading, onOwnerOnly }: SubmissionReviewProps) {
  /** 조회의 답 — 받기 전 · 의견의 길이 없으면 null(칸을 그리지 않는다) */
  const [lookup, setLookup] = useState<{ available: boolean; review: PracticeReview | null } | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState("");
  /** 지금 선 칸의 표 — 칸이 사라지면 null 이 되어 그 뒤에 온 답을 버린다 */
  const mountRef = useRef<object | null>(null);
  /** 보낸 요청이 있나 — 다시 그리기 전에 또 눌러도 한 번만 나가게 ref 로 든다 */
  const requestingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const review = lookup?.review ?? null;

  useEffect(() => {
    const mount = {};
    mountRef.current = mount;
    browserPracticeApi.loadReview(submissionId).then(
      (response) => {
        if (mountRef.current !== mount) return;
        const reading = readReviewLookup(response);
        if (reading.kind === "owner_only") onOwnerOnly();
        else if (reading.kind === "found") setLookup(reading);
      },
      () => undefined,   // 닿지 못함 — 칸이 없다
    );
    return () => { mountRef.current = null; };
    // onOwnerOnly 는 ref 와 setState 만 쓴다 — 제출이 바뀔 때만 다시 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionId]);

  // 의견이 오면 단추가 사라진다 — 단추에 있던 초점을 잃지 않게 칸의 제목으로 옮긴다(그 사이 다른 곳으로 옮겼으면 그대로)
  useEffect(() => {
    if (review !== null && requestingRef.current) {
      requestingRef.current = false;
      if (document.activeElement === document.body) headingRef.current?.focus({ preventScroll: true });
    }
  }, [review]);

  if (lookup === null || (review === null && !lookup.available)) return null;

  const requestReview = async () => {
    if (requestingRef.current) return;
    requestingRef.current = true;
    const mount = mountRef.current;
    setRequesting(true);
    setNotice("");
    const reply = await browserPracticeApi.requestReview(submissionId).then(
      readReviewReply, () => ({ kind: "refused", notice: REVIEW_DISCONNECTED_NOTICE }) as const,
    );
    if (mount === null || mountRef.current !== mount) return;
    setRequesting(false);
    if (reply.kind === "received") {
      setLookup({ available: lookup.available, review: reply.review });   // requestingRef 는 위의 효과가 푼다
      setNotice(reply.saved ? RECEIVED_TEXT : UNSAVED_TEXT);
      return;
    }
    requestingRef.current = false;
    if (reply.kind === "owner_only") onOwnerOnly();
    else setNotice(reply.notice);
  };

  return (
    <section aria-label="Claude 의 의견" className={styles.opinion}>
      <Heading ref={headingRef} tabIndex={-1} className={styles.panelTitle}>Claude 의 의견</Heading>
      {review === null && (
        // disabled 가 아니라 aria-disabled — 기다리는 동안 키보드의 초점을 잃지 않는다
        <button type="button" className={`${styles.action} ${styles.opinionRequest}`} aria-disabled={requesting} onClick={requestReview}>의견 받기</button>
      )}
      <p role="status" className={styles.opinionStatus}>{requesting ? WAITING_TEXT : notice}</p>
      {review !== null && <ReviewBody review={review} passed={passed} ItemHeading={Heading === "h2" ? "h3" : "h4"} />}
      <p className={styles.quiet}>Claude 의 의견은 틀릴 수 있습니다. 통과 여부는 테스트가 정합니다.</p>
      <SentToClaude />
    </section>
  );
}

/** 위치는 글자일 뿐 누르는 것이 아니다 — 편집기의 코드는 제출 뒤에 바뀌었을 수 있다 */
const locationText = (location: ReviewLocation | null) => (location === null ? "위치 없음" : `${location.file} ${location.line}줄`);

function Quote({ location }: { location: ReviewLocation | null }) {
  return location === null ? null : <pre className={styles.message}>{location.quote}</pre>;
}

function ReviewBody({ review, passed, ItemHeading }: { review: PracticeReview; passed: boolean; ItemHeading: "h3" | "h4" }) {
  return (
    <>
      {review.summary !== null && <p className={styles.opinionText}>{review.summary}</p>}
      {review.issues.map((issue, index) => {
        const name = `${passed ? "살펴볼 곳" : "막힌 곳"} ${index + 1}`;
        return (
          <div key={index} className={styles.opinionItem}>
            <ItemHeading className={styles.opinionItemTitle}>{`${name} — ${locationText(issue.location)}`}</ItemHeading>
            <Quote location={issue.location} />
            <p className={styles.opinionText}>볼 곳: {issue.look}</p>
            {passed ? (
              <>
                <p className={styles.opinionText}>까닭: {issue.why}</p>
                <p className={styles.opinionText}>방향: {issue.direction}</p>
              </>
            ) : (
              <>
                <Step itemName={name} label="까닭" text={issue.why} />
                <Step itemName={name} label="방향" text={issue.direction} />
              </>
            )}
          </div>
        );
      })}
      {review.good.length > 0 && (
        <div className={styles.opinionItem}>
          <ItemHeading className={styles.opinionItemTitle}>잘한 곳</ItemHeading>
          <ul className={styles.testList}>
            {review.good.map((praise, index) => (
              <li key={index}>
                <p className={styles.opinionText}>{praise.text} <span className={styles.quiet}>({locationText(praise.location)})</span></p>
                <Quote location={praise.location} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {review.next !== null && <p className={styles.opinionText}>다음에 할 것: {review.next}</p>}
      {review.dropped > 0 && <p className={styles.quiet}>확인되지 않았거나 규칙에 맞지 않은 글 {review.dropped}개를 뺐습니다.</p>}
      {review.unreadable > 0 && <p className={styles.quiet}>꼴이 틀려 읽지 못한 의견 {review.unreadable}개를 뺐습니다.</p>}
    </>
  );
}

/** 힌트의 한 단계 — 누를 때만 펼친다. 접힌 글은 문서에 두지 않는다 */
function Step({ itemName, label, text }: { itemName: string; label: string; text: string }) {
  const [expanded, setExpanded] = useState(false);
  const textId = useId();
  return (
    <div>
      <button type="button" className={styles.testGroupToggle} aria-expanded={expanded} aria-controls={expanded ? textId : undefined}
              aria-label={`${itemName}의 ${label} 보기`} onClick={() => setExpanded(!expanded)}>
        {label} 보기
      </button>
      {expanded && <p id={textId} className={`${styles.opinionText} ${styles.opinionStep}`}>{text}</p>}
    </div>
  );
}

function SentToClaude() {
  return (
    <details className={styles.quiet}>
      <summary className={styles.opinionSummary}>Claude 에 보내는 것</summary>
      <p>
        보내는 것: 문제 글, 채점의 판정, 실패한 테스트의 이름과 메시지(필요하면 실행 출력의 끝부분), 채점에 쓰인 제출 파일 전체.
        통과한 설계 문제에서는 모범 답안의 파일 경로도 보냅니다.
      </p>
      <p>보내지 않는 것: 테스트 코드 파일, 모범 답안의 내용, 다른 제출, 제출의 번호와 시각, 쿠키와 계정, 접속 주소. 다만 실패한 테스트의 메시지에 테스트 코드의 일부가 들어 있을 수 있습니다.</p>
      <p>제출한 파일에 적은 이름이나 비밀번호 같은 값은 가려지지 않고 그대로 나갑니다.</p>
    </details>
  );
}

/** 작업 화면의 제출 쪽 그림 — 채점 결과 · 제출 기록 · 지난 제출 · 모범 답안(계약: `TESTING-practice.md` 7 · 8절).
 *  상태와 부르기는 `PracticeWorkspace` 가 들고, 여기는 받은 것을 그리기만 한다.
 *  러너 · backend 에서 온 글(테스트 이름 · 메시지 · 출력 · 까닭 · 경로 · 파일 내용)은 모두 React 의 글자로만 그린다(HTML · 마크다운으로 해석하지 않는다). */
import { useEffect, useRef, useState, type ReactNode } from "react";
import NumberCell, { type NumberCellState } from "@/shared/ui/NumberCell";
import type { PracticeFile, SubmissionDetailData, SubmissionResultData, SubmissionSummary, TestResult, Verdict } from "@/features/practice/lib/practiceContract";
import styles from "./PracticeWorkspace.module.css";

/** 판정의 이름 — 결과의 제목 · 기록의 글. backend 의 코드명(`memory_exceeded` 등)은 화면에 내지 않는다 */
export const VERDICT_LABEL: Record<Verdict, string> = {
  passed: "통과", failed: "실패", incomplete: "테스트가 끝까지 돌지 않았습니다", timeout: "시간 초과",
  memory_exceeded: "메모리 초과", rejected: "러너가 제출을 거절했습니다",
};

/** 판정의 까닭 — 러너의 낱말(러너 README "응답" 표의 `reason`)을 문장으로. 러너의 낱말은 화면에 내지 않는다.
 *  러너가 준 글자로 찾으므로 Map 으로 든다 — 그냥 객체면 `constructor` · `__proto__` 같은 낱말이 내장 속성에 걸린다 */
const REASON_TEXT: ReadonlyMap<string, string> = new Map([
  ["build_failed", "빌드 단계(컴파일 · 타입 검사)가 실패해 테스트를 돌리지 못했습니다 — 출력에서 컴파일러의 글을 확인해 주세요."],
  ["tool_failed", "테스트는 모두 통과했지만 테스트 도구가 오류로 끝나 통과로 치지 않았습니다 — 출력에서 오류를 확인해 주세요."],
  ["no_result", "테스트의 결과를 받지 못했습니다 — 테스트가 끝까지 돌지 않았거나 결과 파일이 깨졌습니다."],
  ["no_tests", "돈 테스트가 하나도 없습니다."],
  ["duplicate_tests", "같은 이름의 테스트 결과가 두 번 나왔습니다."],
  ["missing_tests", "돌아야 할 테스트 가운데 결과에 없는 것이 있습니다."],
  ["unexpected_tests", "문제에 없는 이름의 테스트가 결과에 있습니다."],
  ["skipped", "건너뛴 테스트가 있습니다 — 건너뛴 것은 통과로 치지 않습니다."],
]);

/** 표에 없는 낱말(러너가 뒤에 더한 까닭 등)은 버리지 않고 받은 글자 그대로 */
const reasonText = (reason: string) => REASON_TEXT.get(reason) ?? reason;

const secondsOf = (durationMs: number) => `${(durationMs / 1000).toFixed(1)}초`;

/** 받은 시각(ISO) — 읽지 못하면 받은 글 그대로 */
function submittedAtText(submittedAt: string): string {
  const date = new Date(submittedAt);
  return Number.isNaN(date.getTime()) ? submittedAt : date.toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });
}

type NumberedTest = { test: TestResult; index: number };

/** 테스트를 이름의 처음 `::` 앞(빈 글자가 아닐 때)의 파일로 묶는다 — 묶음은 처음 나온 차례, 안은 받은 차례.
 *  묶이지 않은 것은 받은 차례로 따로 둔다(받은 테스트는 어느 한쪽에 꼭 한 번 든다) */
function groupByTestFile(tests: readonly TestResult[]) {
  const groups = new Map<string, NumberedTest[]>();
  const ungrouped: NumberedTest[] = [];
  tests.forEach((test, index) => {
    const separatorAt = test.name.indexOf("::");
    if (separatorAt <= 0) {
      ungrouped.push({ test, index });
      return;
    }
    const file = test.name.slice(0, separatorAt);
    const group = groups.get(file);
    if (group === undefined) groups.set(file, [{ test, index }]);
    else group.push({ test, index });
  });
  return { groups: [...groups.entries()], ungrouped };
}

const isPassed = (test: TestResult) => test.outcome === "passed";

/** 테스트 하나의 칸과 낱말 — 러너가 준 outcome 에서 아는 것만: 통과 · 건너뜀 · 그 밖(실패 · 오류)은 실패 */
const OUTCOME_CELLS = {
  passed: { state: "done", word: "통과" }, failed: { state: "bad", word: "실패" }, skipped: { state: "noQuiz", word: "건너뜀" },
} as const satisfies Record<string, { state: NumberCellState; word: string }>;

function outcomeOf(test: TestResult): (typeof OUTCOME_CELLS)[keyof typeof OUTCOME_CELLS] {
  if (isPassed(test)) return OUTCOME_CELLS.passed;
  return test.outcome === "skipped" ? OUTCOME_CELLS.skipped : OUTCOME_CELLS.failed;
}

/** 테스트마다의 번호 칸과 범례 — 번호는 받은 차례이고 아래 줄의 번호와 같다. 보이기만 한다(누르는 것이 아니다) */
function TestCells({ tests }: { tests: readonly TestResult[] }) {
  const outcomes = tests.map(outcomeOf);
  const legend = Object.values(OUTCOME_CELLS)
    .map((kind) => ({ ...kind, count: outcomes.filter((outcome) => outcome === kind).length })).filter(({ count }) => count > 0);
  return (
    <>
      <div role="group" aria-label="테스트마다의 칸" className={styles.cells} data-many={tests.length > 99 ? "" : undefined}>
        {outcomes.map(({ state, word }, index) => <NumberCell key={index} state={state} number={index + 1} word={word} />)}
      </div>
      <p className={styles.legend}>
        {legend.map(({ state, word, count }) => <span key={state}><NumberCell state={state} />{word} {count}</span>)}
      </p>
    </>
  );
}

/** 테스트의 줄들 — 접근성 이름이 묶음의 파일 이름 또는 "테스트마다"인 목록. 통과가 아닌 줄은 까닭(메시지)이 이름보다 먼저 */
function TestList({ label, tests }: { label: string; tests: readonly NumberedTest[] }) {
  return (
    <ul aria-label={label} className={styles.testList}>
      {tests.map(({ test, index }) => {
        const { state, word } = outcomeOf(test);
        const message = test.message !== null && test.message.trim() !== "" && <pre className={styles.message}>{test.message}</pre>;
        return (
          <li key={`${index}:${test.name}`} className={styles.testItem}>
            <NumberCell number={index + 1} state={state} word={word} />{" "}
            {state !== "done" && message}
            <span className={styles.outcome} data-passed={state === "done" ? "true" : state === "bad" ? "false" : undefined}>{word}</span>{" "}
            <code className={styles.testName}>{test.name}</code>
            {state === "done" && message}
          </li>
        );
      })}
    </ul>
  );
}

/** 통과가 아닌 것이 있는 묶음의 줄 — 실패 → 건너뜀 → 접은 통과. 번호는 받은 차례의 것 그대로라 위의 칸과 맞는다 */
function MixedTestList({ file, tests, passedShown, onTogglePassed }: {
  file: string; tests: readonly NumberedTest[]; passedShown: boolean; onTogglePassed: () => void;
}) {
  const of = (kind: ReturnType<typeof outcomeOf>) => tests.filter(({ test }) => outcomeOf(test) === kind);
  const passed = of(OUTCOME_CELLS.passed);
  const passedToggleText = `통과 ${passed.length} ${passedShown ? "접기" : "펼치기"}`;
  return (
    <>
      <TestList label={file} tests={[...of(OUTCOME_CELLS.failed), ...of(OUTCOME_CELLS.skipped)]} />
      {passed.length > 0 && (
        <button type="button" className={`${styles.testGroupToggle} ${styles.passedToggle}`} aria-expanded={passedShown} aria-label={`${file} — ${passedToggleText}`} onClick={onTogglePassed}>
          {passedToggleText}
        </button>
      )}
      {passedShown && <TestList label={`${file} — 통과`} tests={passed} />}
    </>
  );
}

/** 판정의 색 — 통과와 실패만. 시간 초과 · 거절처럼 다른 판정은 글의 색 */
const passedMarkOf = (status: Verdict) => (status === "passed" ? "true" : status === "failed" ? "false" : undefined);

/** 판정 하나의 몸 — 방금의 결과와 지난 제출이 같이 쓴다.
 *  묶음은 처음에 전부 통과면 접고 하나라도 통과가 아니면 편다(그 안의 통과는 접는다). 사람이 누른 펼침은 그 결과(응답 객체 하나)의 것이라
 *  받은 결과가 바뀌면 버린다 — submission_id 는 같거나 둘 다 null 일 수 있어 결과 객체 자체로 가른다 */
function ResultBody({ result, Heading }: { result: SubmissionResultData; Heading: "h2" | "h3" }) {
  // 펼침 기록의 열쇠는 러너가 준 파일 이름이라 Map 으로 든다 — 그냥 객체면 `__proto__` · `constructor` 같은 이름이 내장 속성에 걸린다
  const [chosen, setChosen] = useState<{ result: SubmissionResultData; expanded: ReadonlyMap<string, boolean>; passedShown: ReadonlySet<string> }>(
    { result, expanded: new Map(), passedShown: new Set() });
  const { expanded: chosenExpanded, passedShown } = chosen.result === result ? chosen : { expanded: new Map<string, boolean>(), passedShown: new Set<string>() };
  const passedCount = result.tests.filter(isPassed).length;
  const { groups, ungrouped } = groupByTestFile(result.tests);
  const GroupHeading = Heading === "h2" ? "h3" : "h4";
  return (
    <>
      <div className={styles.resultHead}>
        <Heading className={styles.verdict} data-passed={passedMarkOf(result.status)}>{VERDICT_LABEL[result.status]}</Heading>
        {result.tests.length > 0 && <p>통과 {passedCount} / {result.tests.length}</p>}
        <p className={styles.quiet}>걸린 시간 {secondsOf(result.duration_ms)}</p>
      </div>
      {result.tests.length > 0 && <TestCells tests={result.tests} />}
      {result.reason !== null && <p className={styles.resultLine}>까닭: {reasonText(result.reason)}</p>}
      {groups.map(([file, tests]) => {
        const groupPassedCount = tests.filter(({ test }) => isPassed(test)).length;
        const allPassed = groupPassedCount === tests.length;
        const expanded = chosenExpanded.get(file) ?? !allPassed;
        const toggle = () => setChosen({ result, passedShown, expanded: new Map(chosenExpanded).set(file, !expanded) });
        const togglePassed = () => {
          const next = new Set(passedShown);
          if (!next.delete(file)) next.add(file);
          setChosen({ result, expanded: chosenExpanded, passedShown: next });
        };
        return (
          <div key={file} className={styles.testGroup}>
            <GroupHeading className={styles.testGroupTitle} data-passed={allPassed ? "true" : undefined}>
              <button type="button" className={styles.testGroupToggle} aria-expanded={expanded} onClick={toggle}>
                {`${file} — 통과 ${groupPassedCount} / ${tests.length}`}
              </button>
            </GroupHeading>
            {expanded && (allPassed ? <TestList label={file} tests={tests} />
              : <MixedTestList file={file} tests={tests} passedShown={passedShown.has(file)} onTogglePassed={togglePassed} />)}
          </div>
        );
      })}
      {ungrouped.length > 0 && <TestList label="테스트마다" tests={ungrouped} />}
      {result.overwritten_paths.length > 0 && <p className={styles.resultLine}>테스트가 덮어쓴 경로: {result.overwritten_paths.join(", ")}</p>}
      {result.rejected_paths.length > 0 && <p className={styles.resultLine}>러너가 받지 않은 경로: {result.rejected_paths.join(", ")}</p>}
      {result.output_truncated && <p className={styles.quiet}>출력이 길어 끝부분만 보입니다.</p>}
      {result.output !== "" && <pre className={styles.output}>{result.output}</pre>}
      {!result.recorded && <p className={styles.quiet}>기록에는 남지 않았습니다.</p>}
    </>
  );
}

/** 방금 낸 제출의 채점 결과. `previous` = 새로 낸 것을 채점하는 중이거나 그 판정이 나지 않아, 이것은 앞선 제출의 것 */
export function SubmissionResult({ result, previous }: { result: SubmissionResultData; previous: boolean }) {
  return (
    <section aria-label="채점 결과" className={styles.result} data-previous={previous ? "" : undefined}>
      {previous && <p className={styles.quiet}>앞선 결과 — {submittedAtText(result.submitted_at)}</p>}
      <ResultBody result={result} Heading="h2" />
    </section>
  );
}

/** 파일마다 경로와 내용 — 글자로만(편집할 곳이 없다) */
function FileTexts({ files }: { files: readonly PracticeFile[] }) {
  return (
    <ul className={styles.fileTexts}>
      {files.map((file) => (
        <li key={file.path}>
          <p className={styles.fileTextPath}>{file.path}</p>
          <pre className={styles.output}>{file.content}</pre>
        </li>
      ))}
    </ul>
  );
}

export type HistoryLoad = { kind: "loading" } | { kind: "ready"; submissions: SubmissionSummary[] } | { kind: "failed" };

/** 제출 기록 — 받은 차례(최근 것부터) 그대로. 한 건을 누르면 지난 제출로 연다.
 *  영역 안의 단추는 기록의 줄뿐이다(새로 부르기는 판정이 날 때마다 화면이 한다) */
export function SubmissionHistory({ history, openedId, onOpen }: {
  history: HistoryLoad; openedId: string | null; onOpen: (submissionId: string) => void;
}) {
  return (
    <section aria-label="제출 기록">
      <h2 className={styles.panelTitle}>제출 기록</h2>
      {history.kind === "loading" && <p className={styles.quiet}>기록을 불러오는 중…</p>}
      {history.kind === "failed" && <p className={styles.quiet}>제출 기록을 불러오지 못했습니다.</p>}
      {history.kind === "ready" && history.submissions.length === 0 && <p className={styles.quiet}>아직 제출이 없습니다.</p>}
      {history.kind === "ready" && history.submissions.length > 0 && (
        <ul className={styles.historyList}>
          {history.submissions.map((submission) => (
            <li key={submission.submission_id}>
              <button type="button" className={styles.historyEntry} aria-pressed={openedId === submission.submission_id}
                      onClick={() => onOpen(submission.submission_id)}>
                <span className={styles.outcome} data-passed={passedMarkOf(submission.status)}>{VERDICT_LABEL[submission.status]}</span>
                <PassedMeter passed={submission.passed_count} total={submission.total_count} />
                <span>{" · "}통과 {submission.passed_count} / {submission.total_count}{" · "}{secondsOf(submission.duration_ms)}</span>
                <span className={styles.quiet}>{submittedAtText(submission.submitted_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 통과한 만큼 찬 칸 막대 — 곁의 "통과 n / m"을 모양으로 되풀이할 뿐이라 읽지 않는다. 칸이 너무 잘아지는 수(40 초과)면 없다 */
function PassedMeter({ passed, total }: { passed: number; total: number }) {
  if (total < 1 || total > 40) return null;
  return (
    <span aria-hidden="true" className={styles.meter}>
      {Array.from({ length: total }, (_, index) => <i key={index} data-passed={index < passed ? "true" : undefined} />)}
    </span>
  );
}

export type PastLoad =
  | { kind: "loading"; submissionId: string }
  | { kind: "ready"; submissionId: string; detail: SubmissionDetailData }
  | { kind: "failed"; submissionId: string };

/** 지난 제출 — 그 결과 · 그 제출에 대한 의견의 칸(`review`) · 낸 파일. "이 제출을 편집기로"는 화면이 확인을 받은 뒤 묶음을 바꾼다 */
export function PastSubmission({ past, review, onToEditor, onClose }: {
  past: PastLoad; review: ReactNode; onToEditor: (detail: SubmissionDetailData) => void; onClose: () => void;
}) {
  return (
    <section aria-label="지난 제출" className={styles.review}>
      <div className={styles.reviewHead}>
        <h2 className={styles.panelTitle}>지난 제출</h2>
        {past.kind === "ready" && <span className={styles.quiet}>{submittedAtText(past.detail.submitted_at)}</span>}
        <button type="button" className={styles.action} onClick={onClose}>닫기</button>
      </div>
      {past.kind === "loading" && <p role="status" className={styles.quiet}>지난 제출을 불러오는 중…</p>}
      {past.kind === "failed" && <p role="alert" className={styles.notice}>지난 제출을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요.</p>}
      {past.kind === "ready" && (
        <>
          <ResultBody result={past.detail} Heading="h3" />
          {review}
          <div className={styles.reviewHead}>
            <h3 className={styles.panelTitle}>낸 파일</h3>
            <button type="button" className={styles.action} onClick={() => onToEditor(past.detail)}>이 제출을 편집기로</button>
          </div>
          <FileTexts files={past.detail.files} />
        </>
      )}
    </section>
  );
}

export type SolutionLoad = { kind: "loading" } | { kind: "ready"; files: PracticeFile[] } | { kind: "no_submission" } | { kind: "failed" };

/** 모범 답안 — 읽기 전용의 글자. 쓰던 묶음은 바꾸지 않는다. 409 no_submission 과 못 불러옴은 알림만(영역 없음).
 *  머리의 "나란히 보기"는 켜고 끄기만 한다 — 켜짐은 화면이 들고, 나란히 보기(`SideBySide`)는 화면의 맨 아래에 따로 선다 */
export function SolutionView({ solution, sideBySide, onToggleSideBySide, onClose }: {
  solution: SolutionLoad; sideBySide: boolean; onToggleSideBySide: () => void; onClose: () => void;
}) {
  if (solution.kind === "no_submission" || solution.kind === "failed") {
    return (
      <>
        <p role="alert" className={styles.notice}>
          {solution.kind === "failed" ? "모범 답안을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요." : "먼저 제출해야 모범 답안을 볼 수 있습니다."}
        </p>
        <button type="button" className={styles.action} onClick={onClose}>닫기</button>
      </>
    );
  }
  if (solution.kind === "loading") return <p role="status" className={styles.quiet}>모범 답안을 불러오는 중…</p>;
  return (
    <section aria-label="모범 답안" className={styles.review}>
      <div className={styles.reviewHead}>
        <h2 className={styles.panelTitle}>모범 답안 <span className={styles.quiet}>(읽기 전용)</span></h2>
        <button type="button" className={styles.action} aria-pressed={sideBySide} onClick={onToggleSideBySide}>나란히 보기</button>
        <button type="button" className={styles.action} onClick={onClose}>닫기</button>
      </div>
      <FileTexts files={solution.files} />
    </section>
  );
}

type Comparison = "내 것에만" | "모범 답안에만" | "같음" | "다름";

/** 경로 하나의 견줌 — 글자 그대로 같을 때만 같음(끝 줄바꿈 하나도 다름) */
function comparisonOf(mine: PracticeFile | undefined, theirs: PracticeFile | undefined): Comparison {
  if (theirs === undefined) return "내 것에만";
  if (mine === undefined) return "모범 답안에만";
  return mine.content === theirs.content ? "같음" : "다름";
}

/** 모범 답안과 나란히 — 두 쪽의 파일 경로를 합쳐(폴더 줄 없이) 파일 탭과 같은 차례로 두고, 고른 경로의 두 내용을 글자로 나란히.
 *  읽기 전용 — 고르는 것은 이 칸 안의 상태일 뿐 묶음 · 임시 저장 · 편집기를 건드리지 않는다. 줄 단위 diff 는 없다.
 *  화면의 맨 아래에 서므로, 켜질 때 이 영역이 보이게 한 번 스크롤한다(`scrollIntoView` 가 없는 환경 — jsdom — 에서는 건너뛴다) */
export function SideBySide({ mine, theirs }: { mine: readonly PracticeFile[]; theirs: readonly PracticeFile[] }) {
  const [chosenPath, setChosenPath] = useState<string | null>(null);
  const regionRef = useRef<HTMLElement>(null);
  useEffect(() => { regionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, []);
  // 기본 sort 는 UTF-16 단위의 비교 — 파일 탭의 `<` 비교와 같은 차례(대문자가 소문자 앞)
  const paths = [...new Set([...mine.map((file) => file.path), ...theirs.map((file) => file.path)])].sort();
  // 고른 경로가 묶음에서 사라지면(지우기 · 이름 바꾸기) 첫 경로로
  const selectedPath = chosenPath !== null && paths.includes(chosenPath) ? chosenPath : paths[0] ?? null;
  const mineOf = (path: string) => mine.find((file) => file.path === path);
  const theirsOf = (path: string) => theirs.find((file) => file.path === path);
  const selectedMine = selectedPath === null ? undefined : mineOf(selectedPath);
  const selectedTheirs = selectedPath === null ? undefined : theirsOf(selectedPath);
  return (
    <section ref={regionRef} aria-label="모범 답안과 나란히" className={styles.sideBySide}>
      <h2 className={`${styles.panelTitle} ${styles.sideTitle}`}>모범 답안과 나란히</h2>
      <ul className={styles.sidePaths}>
        {paths.map((path) => {
          const comparison = comparisonOf(mineOf(path), theirsOf(path));
          return (
            <li key={path}>
              <button type="button" className={styles.sideEntry} aria-label={`${path} — ${comparison}`}
                      aria-pressed={path === selectedPath} onClick={() => setChosenPath(path)}>
                <span>{path}</span>
                <span className={styles.sideComparison} data-same={comparison === "같음" ? "true" : undefined}>{comparison}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <SidePane label="내 파일" title="내 파일" file={selectedMine} />
      <SidePane label="모범 답안 파일" title="모범 답안" file={selectedTheirs} />
    </section>
  );
}

/** 나란히의 한 칸 — 고른 경로의 내용을 글자로만, 그쪽에 없으면 "없음" */
function SidePane({ label, title, file }: { label: string; title: string; file: PracticeFile | undefined }) {
  return (
    <section aria-label={label} className={styles.sidePane}>
      <h3 className={styles.fileTextPath}>{title}</h3>
      {file === undefined
        ? <p className={styles.quiet}>없음</p>
        : <pre className={`${styles.output} ${styles.sideContent}`}>{file.content}</pre>}
    </section>
  );
}

"use client";
/** 주제 화면의 "실습" 영역 — 그 주제의 문제 목록과, 주인에게만 문제마다 마지막 제출의 결과. 계약: `TESTING-practice.md` "주제 화면". */
import { useEffect, useState } from "react";
import Link from "next/link";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { practiceHrefOf } from "@/features/practice/lib/practicePaths";
import type { PracticeApiResponse, ProblemListData, ProblemSummary, SubmissionListData } from "@/features/practice/lib/practiceContract";
import NumberCell from "@/shared/ui/NumberCell";
import { usePracticeCountReport } from "./PracticeCountContext";
import styles from "./PracticeList.module.css";

export interface PracticeListProps { topic: string }

/** 마지막 제출의 결과 — 못 불러온 문제는 표에 없다(표시 없음) */
interface LatestSubmission { result: "passed" | "not_yet" | "none"; counts: string | null }

const LATEST_SUBMISSION_TEXT: Record<LatestSubmission["result"], string> = { passed: "통과", not_yet: "아직", none: "제출 없음" };

/** 성공 봉투의 data — 2xx 가 아니거나 봉투가 아니면 null */
function dataOf(response: PracticeApiResponse): unknown {
  const body = response.body as { success?: unknown; data?: unknown } | null;
  const isSuccessStatus = response.status >= 200 && response.status < 300;
  return isSuccessStatus && typeof body === "object" && body !== null && body.success === true ? body.data ?? null : null;
}

function problemsOf(response: PracticeApiResponse): ProblemSummary[] {
  const problems = (dataOf(response) as Partial<ProblemListData> | null)?.problems;
  return Array.isArray(problems) ? problems : [];
}

function latestSubmissionOf(response: PracticeApiResponse): LatestSubmission | null {
  const submissions = (dataOf(response) as Partial<SubmissionListData> | null)?.submissions;
  if (!Array.isArray(submissions)) return null;
  if (submissions.length === 0) return { result: "none", counts: null };
  // 최근 것부터 온다 — 맨 앞이 마지막 제출
  const { status, passed_count, total_count } = submissions[0];
  if (status === "passed") return { result: "passed", counts: null };
  return { result: "not_yet", counts: total_count > 0 ? `${passed_count}/${total_count}` : null };   // 돌지 못한 제출은 0/0 — 수를 적지 않는다
}

/** 제목이 같은 문제(언어만 다른 같은 문제)를 한 묶음으로 — 처음 나온 차례 그대로 */
function groupsByTitle(problems: ProblemSummary[]): { title: string; problems: ProblemSummary[] }[] {
  const groups = new Map<string, ProblemSummary[]>();
  for (const problem of problems) groups.set(problem.title, [...(groups.get(problem.title) ?? []), problem]);
  return [...groups].map(([title, sameTitle]) => ({ title, problems: sameTitle }));
}

export default function PracticeList({ topic }: PracticeListProps) {
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [latestByPath, setLatestByPath] = useState<Record<string, LatestSubmission>>({});

  useEffect(() => {
    // 주제가 바뀌거나 화면이 사라진 뒤에 온 응답은 버린다
    let current = true;
    setProblems([]);
    setLatestByPath({});
    const loadedProblems = browserPracticeApi.loadProblems(topic).then(problemsOf, () => [] as ProblemSummary[]);
    Promise.all([loadedProblems, browserPracticeApi.checkOwner()]).then(([loaded, owner]) => {
      if (!current) return;
      setProblems(loaded);
      // 방문자는 제출 목록을 부르지 않는다(주인에게만 열리는 길)
      if (!owner) return;
      for (const problem of loaded) {
        browserPracticeApi.loadSubmissions(problem.path).then((response) => {
          const latest = latestSubmissionOf(response);
          if (current && latest !== null) setLatestByPath((previous) => ({ ...previous, [problem.path]: latest }));
        }, () => { /* 그 문제만 표시 없음 — 다른 문제는 그대로 */ });
      }
    });
    return () => { current = false; };
  }, [topic]);

  const reportPracticeCount = usePracticeCountReport();
  useEffect(() => { reportPracticeCount?.(problems.length); }, [problems.length, reportPracticeCount]);

  // 문제가 없거나 못 불러오면 영역을 그리지 않는다 — 퀴즈 · 질문 칸은 그대로
  if (problems.length === 0) return null;

  const latestMark = (problem: ProblemSummary) => {
    const latest = latestByPath[problem.path];
    return latest && <NumberCell state={latest.result === "passed" ? "done" : "left"} />;
  };
  const latestWord = (problem: ProblemSummary) => {
    const latest = latestByPath[problem.path];
    return latest && (
      <span className={styles.latest} data-latest={latest.result}>
        <span>{LATEST_SUBMISSION_TEXT[latest.result]}</span>{latest.counts && <span> {latest.counts}</span>}
      </span>
    );
  };
  const groups = groupsByTitle(problems);
  const titleInHead = groups.length === 1 && problems.length > 1;
  // 링크는 미리 받지 않는다 — 한꺼번에 보여 앞단의 요청 제한에 걸린다
  return (
    <section aria-label="실습" className={styles.practice}>
      <h2 className={styles.title}>실습{titleInHead && <span className={styles.titleNote}> {groups[0].title}</span>}</h2>
      <ul className={styles.problems}>
        {groups.map((group) => group.problems.length === 1 ? (
          <li key={group.title} className={styles.problem}>
            {latestMark(group.problems[0])}
            <Link prefetch={false} href={practiceHrefOf(group.problems[0].path)} className={styles.link}>{group.title}</Link>
            <span className={styles.language}>{group.problems[0].language}</span>
            {latestWord(group.problems[0])}
          </li>
        ) : (
          <li key={group.title}>
            {!titleInHead && <p className={styles.groupTitle}>{group.title}</p>}
            <ul className={styles.languages}>
              {group.problems.map((problem) => (
                <li key={problem.path} className={styles.problem}>
                  {latestMark(problem)}
                  <Link prefetch={false} href={practiceHrefOf(problem.path)} aria-label={`${group.title} ${problem.language}`}
                        className={`${styles.link} ${styles.languageLink}`}>{problem.language}</Link>
                  {latestWord(problem)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

"use client";
/** 주제 화면의 "실습" 영역 — 그 주제의 문제 목록과, 주인에게만 문제마다 마지막 제출의 결과. 계약: `TESTING-practice.md` "주제 화면". */
import { useEffect, useState } from "react";
import Link from "next/link";
import { browserPracticeApi } from "@/features/practice/lib/browserPracticeApi";
import { practiceHrefOf } from "@/features/practice/lib/practicePaths";
import type { PracticeApiResponse, ProblemListData, ProblemSummary, SubmissionListData } from "@/features/practice/lib/practiceContract";
import styles from "./PracticeList.module.css";

export interface PracticeListProps { topic: string }

/** 마지막 제출의 결과 — 못 불러온 문제는 표에 없다(표시 없음) */
type LatestSubmission = "passed" | "not_yet" | "none";

const LATEST_SUBMISSION_TEXT: Record<LatestSubmission, string> = { passed: "통과", not_yet: "아직", none: "제출 없음" };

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
  if (submissions.length === 0) return "none";
  // 최근 것부터 온다 — 맨 앞이 마지막 제출
  return submissions[0].status === "passed" ? "passed" : "not_yet";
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

  // 문제가 없거나 못 불러오면 영역을 그리지 않는다 — 퀴즈 · 질문 칸은 그대로
  if (problems.length === 0) return null;
  return (
    <section aria-label="실습" className={styles.practice}>
      <h2 className={styles.title}>실습</h2>
      <ul className={styles.problems}>
        {problems.map((problem) => {
          const latest = latestByPath[problem.path];
          return (
            <li key={problem.path} className={styles.problem}>
              <Link href={practiceHrefOf(problem.path)} className={styles.link}>{problem.title}</Link>
              <span className={styles.language}>{problem.language}</span>
              {latest && <span className={styles.latest} data-latest={latest}>{LATEST_SUBMISSION_TEXT[latest]}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

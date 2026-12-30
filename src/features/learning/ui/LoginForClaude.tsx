"use client";
import { useLatestAccount } from "@/shared/lib/account";
import { LoginLink } from "./LearningRecordDialog";

/** Claude 는 로그인한 사람만 부른다 — 부르는 칸의 자리에 두는 까닭과 로그인하러 가는 길.
 *  `benefit` 은 "…수 있습니다" 앞의 말. 로그인 기능이 꺼진 배포에는 갈 곳이 없어 까닭만 말한다 */
export default function LoginForClaude({ benefit, className }: { benefit: string; className?: string }) {
  const account = useLatestAccount();
  if (account?.kind === "off") return <p className={className}>{`지금은 로그인을 열지 않아 ${benefit} 수 없습니다.`}</p>;
  const applicationsOpen = account?.kind === "anonymous" && account.applicationsOpen === true;
  return (
    <p className={className}>
      {`로그인하면 ${benefit} 수 있습니다.`}{" "}
      <LoginLink applicationsOpen={applicationsOpen}>{applicationsOpen ? "GitHub 로 로그인 · 가입 신청" : "GitHub 로 로그인"}</LoginLink>
    </p>
  );
}

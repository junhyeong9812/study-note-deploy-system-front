"use client";
import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { loadGitRecord, type GitRecordStatus } from "@/features/git-record/lib/gitRecord";
import { lastSaveLine } from "@/features/git-record/lib/gitRecordTexts";

/** 로그인한 "나" 탭의 깃 저장 — 이 쪽의 링크와, 연결돼 있으면 마지막 저장의 상태 한 줄. 탭을 열 때 한 번 묻는다.
 *  꺼져 있거나 답이 오기 전이면 아무것도 그리지 않는다. 확인하지 못했으면 링크만 — 그 쪽이 다시 묻는다 */
export default function GitRecordEntry({ className, onFollowLink }: { className?: string; onFollowLink: (event: ReactMouseEvent) => void }) {
  const [status, setStatus] = useState<GitRecordStatus | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void loadGitRecord().then((loaded) => { if (active) setStatus(loaded); });
    return () => { active = false; };
  }, []);

  if (status === undefined || (status !== null && status.kind !== "on")) return null;
  return (
    <p className={className}>
      <Link href="/account/git-record" onClick={onFollowLink}>GitHub 저장소에 기록 저장</Link>
      {status !== null && status.link !== null && ` · ${lastSaveLine(status.link)}`}
    </p>
  );
}

import Link from "next/link";

// 로그인에 실패했을 때만 오는 쪽 — 색인하지 않는다
export const metadata = { robots: { index: false, follow: false } };

const MISMATCH_TEXT = "로그인 요청이 맞지 않습니다 — 다시 시도해 주세요.";
const EXPIRED_TEXT = "시간이 지났습니다 — 다시 시도해 주세요.";
const UNAVAILABLE_TEXT = "지금 GitHub 로그인을 쓸 수 없습니다.";

/** 까닭의 낱말마다 고정 문구 — 주소의 글자는 화면에 그리지 않는다 */
const REASON_TEXTS = new Map<unknown, string>([
  ["denied", "로그인을 취소했습니다."],
  ["state_mismatch", MISMATCH_TEXT],
  ["state_reused", MISMATCH_TEXT],
  ["invalid_request", MISMATCH_TEXT],
  ["state_expired", EXPIRED_TEXT],
  ["code_rejected", EXPIRED_TEXT],
  ["github_unavailable", UNAVAILABLE_TEXT],
  ["login_unavailable", UNAVAILABLE_TEXT],
  ["not_allowed", "이 GitHub 계정은 이 사이트에 로그인할 수 없습니다. 이 브라우저의 기록은 그대로입니다."],
  ["storage_unavailable", "기록을 합치지 못했습니다 — 브라우저의 기록은 그대로입니다. 다시 시도해 주세요."],
  ["busy", "잠시 뒤 다시 시도해 주세요."],
  ["backend_unreachable", "로그인이 끝났는지 확인하지 못했습니다. 다시 로그인하면 이 브라우저의 기록은 계정에서 보입니다."],
]);
const UNKNOWN_TEXT = "로그인하지 못했습니다. 다시 시도해 주세요.";

/** 로그인 결과(실패) — 서버가 고정 문구만 그린다. 머리띠를 두지 않는다(로그인 앞의 공부 기록을 다시 쥐지 않게) */
export default async function LoginResultPage({ searchParams }: { searchParams: Promise<{ reason?: string | string[] }> }) {
  const { reason } = await searchParams;
  return (
    <main style={{ maxWidth: 800, margin: "0 auto", padding: "2rem 1.5rem" }}>
      <h1 style={{ marginBottom: "1rem", fontSize: "1.3rem" }}>GitHub 로그인</h1>
      <p style={{ marginBottom: "1.5rem" }}>{REASON_TEXTS.get(reason) ?? UNKNOWN_TEXT}</p>
      <p style={{ display: "flex", gap: "1.5rem" }}>
        {/* 라우트로 가는 링크 — Link 는 미리 불러와 로그인을 시작시킬 수 있다 */}
        <a href="/api/account/login">다시 로그인</a>
        <Link href="/">돌아가기</Link>
      </p>
    </main>
  );
}

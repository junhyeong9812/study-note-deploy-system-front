import Header from "@/shared/ui/Header";
import GitRecordView from "@/features/git-record/ui/GitRecordView";

// 뿌리 레이아웃의 푸터가 방문 기록의 고지를 뜬 서버의 환경 변수로 정한다 — 빌드 때 그려 두면 그 고지가 이 쪽에서만 빠진다
export const dynamic = "force-dynamic";
export const metadata = { title: "GitHub 저장소에 기록 저장 — study-note", robots: { index: false, follow: false } };

/** 학습 기록을 내 GitHub 저장소에 저장하는 쪽 — 상태는 브라우저가 묻는다. GitHub 이 주소에 붙여 보내는 질의(설치 번호 등)는 읽지 않는다 */
export default function GitRecordPage() {
  return (
    <div>
      <Header />
      <GitRecordView />
    </div>
  );
}

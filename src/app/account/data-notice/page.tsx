import Link from "next/link";
import Header from "@/shared/ui/Header";
import narrowPage from "@/shared/ui/narrowPage.module.css";
import pageTitle from "@/shared/ui/pageTitle.module.css";
import styles from "./dataNotice.module.css";

// 뿌리 레이아웃의 푸터가 방문 기록의 고지를 뜬 서버의 환경 변수로 정한다 — 빌드 때 그려 두면 그 고지가 이 쪽에서만 빠진다
export const dynamic = "force-dynamic";
export const metadata = { title: "저장하는 정보 — study-note" };

/** 로그인할 수 없는 사람이 지움을 청하는 곳 */
const DELETION_REQUEST_URL = "https://github.com/junhyeong9812/study-note/issues";
/** 내 계정에 설치한 App 의 목록 */
const INSTALLATIONS_URL = "https://github.com/settings/installations";

/** 저장하는 정보의 안내 — 고정된 글뿐이다. 적은 사실은 backend 의 동작이라, 저장하는 칸이나 답을 보내는 곳이 바뀌면 여기도 고친다 */
export default function DataNoticePage() {
  return (
    <div>
      <Header />
      <main className={`${narrowPage.page} ${styles.page}`}>
        <div className={pageTitle.head}><h1 className={pageTitle.title}>저장하는 정보와 지우는 법</h1></div>
        <p>GitHub 으로 가입을 신청하거나 로그인할 때 이 사이트가 저장하는 것, 쓴 답이 보내지는 곳, 지우는 법입니다.</p>

        <h2>저장하는 것</h2>
        <ul>
          <li>GitHub 계정의 번호와 이름</li>
          <li>가입을 신청한 시각(신청 없이 로그인이 허용된 계정은 처음 로그인한 시각)</li>
          <li>마지막으로 로그인한 시각(승인된 뒤 로그인했을 때)</li>
          <li>신청의 상태(대기 · 승인 · 거절 · 정지)와 그것이 바뀐 시각</li>
          <li>학습 기록: 퀴즈와 단계 학습에서 쓴 글(답 · 예측 · 힌트를 열 때 쓰던 글 · 연결해 쓴 글), 채점, 모델의 의견, 복습, 읽음 표시</li>
          <li>GitHub 저장소를 연결했을 때: 그 저장소의 이름과 번호, 공개 여부, App 설치의 번호, 마지막으로 저장한 시각과 결과</li>
        </ul>
        <p>쓴 글은 한 사람에 50MB까지 저장합니다. 다 쓰면 새 글은 저장되지 않고, &apos;내 기록 지우기&apos;로 지우면 다시 저장됩니다.</p>
        <p><strong>가입을 신청만 해도 GitHub 계정의 번호와 이름, 신청한 시각이 저장됩니다.</strong> 승인되지 않아도 남습니다.</p>
        <p>GitHub 의 비밀번호는 받지 않고, 메일 주소는 저장하지 않습니다.</p>
        <p>로그인하기 전의 학습 기록은 이 브라우저의 것으로 저장되고, 승인된 뒤 로그인하면 계정의 기록으로 합쳐집니다.</p>

        <h2>쓴 답이 보내지는 곳</h2>
        <p>채점이나 의견을 청할 때 쓴 답을 Claude(Anthropic 의 모델) 또는 이 사이트의 로컬 모델에 보냅니다. 답을 내면 화면이 스스로 청하는 곳도 있습니다.</p>
        <ul>
          <li>단계 학습과 복습에서 낸 답의 채점 제안: Claude. 로그인한 사람의 답만 보냅니다</li>
          <li>퀴즈에서 낸 답에 대한 모델의 의견: 로컬 모델. 로컬 모델이 꺼져 있으면 Claude 에 보낼 수 있습니다</li>
          <li>문서에 대해 묻는 질문: 로컬 모델 또는 Claude. 그 글에서 틀렸거나 일부만 맞은 답, 또는 그 절에 쓴 예측의 앞부분을 함께 보낼 수 있습니다</li>
          <li>로드맵에게 묻는 질문: Claude. 로그인한 사람만 물을 수 있고, 최근 대화와 학습 진행의 요약을 함께 보냅니다</li>
        </ul>

        <p>가입한 사람은 Claude 의 채점 제안을 하루 15번, 로드맵 질문을 하루 3번까지 쓸 수 있습니다. 사이트 전체의 몫이 먼저 차면 그 전에도 받지 못할 수 있습니다.</p>

        <h2>내 GitHub 저장소에 저장하기</h2>
        <p>로그인한 사람이 저장소를 연결했을 때만 해당합니다. 사이트가 이 기능을 켜 두지 않은 때에는 연결할 수 없습니다.</p>
        <ul>
          <li>연결하면 쓴 답과 채점, 예측과 대조의 설명, 연결해 쓴 글, 읽음 표시가 내 저장소의 <code>study-record</code> 폴더에 올라갑니다.</li>
          <li>연결해 두면 새로 쓴 답도 하루에 한 번 자동으로 올라갑니다. 연결을 끊으면 멈춥니다.</li>
          <li><strong>공개 저장소에 저장하면 누구나 그 답을 읽을 수 있습니다.</strong></li>
          <li>비공개 저장소를 공개로 바꾸면 이미 올라간 답과 지난 이력도 함께 공개됩니다.</li>
          <li>연결을 끊거나, 기록을 지우거나, 탈퇴해도 <strong>이미 올라간 파일과 이력은 저장소에 남습니다.</strong> 지우려면 GitHub 에서 직접 지워 주세요.</li>
          <li>
            저장소를 연결하려면 GitHub 에 이 사이트의 App 을 설치합니다. App 은 고른 저장소의 파일과 커밋을 읽고 쓰는 권한(Contents)과 저장소의 기본 정보를 읽는 권한(Metadata)을 받습니다.
            이 사이트는 <code>study-record</code> 폴더에만 씁니다.
          </li>
          <li>
            연결을 끊거나 탈퇴해도 App 의 설치는 남습니다.{" "}
            <a href={INSTALLATIONS_URL} target="_blank" rel="noopener noreferrer">GitHub 설정의 Installed GitHub Apps</a>에서 지울 수 있습니다.
          </li>
        </ul>

        <h2>지우는 법</h2>
        <ul>
          <li><strong>내 기록 지우기</strong>(화면 맨 아래): 학습 기록과 이 브라우저의 대화 이력을 지웁니다. 로그인한 채 누르면 모든 기기의 기록이 지워지고 로그아웃됩니다. GitHub 계정의 번호와 이름, 신청과 로그인 시각, 연결한 GitHub 저장소의 정보는 남습니다.</li>
          <li><strong>연결 끊기</strong>(로그인한 뒤 <Link href="/account/git-record">GitHub 저장소에 기록 저장</Link>): 연결한 저장소의 정보를 지웁니다. 학습 기록은 남습니다.</li>
          <li><strong>탈퇴</strong>(로그인한 뒤 공부 기록의 &quot;나&quot; 탭): 계정과 모든 기기의 학습 기록, 연결한 GitHub 저장소의 정보를 지웁니다. 되돌릴 수 없습니다. 대화 이력은 지워지지 않고 마지막 대화부터 7일 뒤에 지워집니다.</li>
        </ul>
        <p>지운 기록과 계정도 백업에는 보통 14일 남습니다. 새 백업이 이어서 실패하면 옛 백업을 지우지 않아 더 오래 남을 수 있습니다.</p>
        <p>로그인을 처리한 서버의 로그에는 GitHub 계정의 번호가 남을 수 있고, 위의 방법으로는 지워지지 않습니다.</p>

        <h2>로그인할 수 없을 때</h2>
        <p>
          승인을 기다리는 중이거나 거절 · 정지된 계정은 로그인할 수 없어 스스로 지울 수 없습니다.{" "}
          <a href={DELETION_REQUEST_URL} target="_blank" rel="noopener noreferrer">GitHub 저장소의 이슈</a>로 지워 달라고 청해 주세요.
          지울 계정으로 이슈를 쓰면 본인인지 확인할 수 있습니다.
        </p>
        <p><strong>이슈는 누구나 볼 수 있습니다.</strong> 청하는 데 필요 없는 개인 정보는 적지 마세요.</p>
      </main>
    </div>
  );
}

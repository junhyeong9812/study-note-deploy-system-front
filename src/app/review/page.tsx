import Header from "@/shared/ui/Header";
import ReviewTodayView from "@/features/review/ui/ReviewTodayView";
import { loadReviewToday } from "@/features/review/lib/loadReviewToday";
import type { ReviewTodayData } from "@/features/review/lib/reviewToday";
import { serverRequestId } from "@/shared/api/requestId";
import { serverVisitorCookie } from "@/shared/api/visitorCookie";

// 오늘의 복습은 방문자마다 다르다 — 요청마다 그리고 담아 두지 않는다
export const dynamic = "force-dynamic";
// 방문자마다 다른 목록 — 색인하지 않는다
export const metadata = { robots: { index: false, follow: false } };

/** app = 라우팅만 — 오늘의 복습 화면 `/review`. backend 의 `GET /api/review/today` 하나만 부른다 — 답 전 항목의 요소 · 정답 글 · 바꾼 질문의 답은
 *  그 답에 없고, 잘못 실려 와도 `loadReviewToday` 가 상태로 거른다(서버의 HTML 과 클라이언트로 넘기는 props 에 싣지 않는다). 실패면 쪽이 서고 안내만.
 *  사이트 머리띠는 검색 칸 없이 — 검색의 자동완성이 정리 글의 조각(정답 글 포함)을 보인다 */
export default async function ReviewPage() {
  const requestId = await serverRequestId();
  let data: ReviewTodayData | null = null;
  try {
    data = await loadReviewToday(requestId, { cookie: await serverVisitorCookie() });
  } catch {
    data = null;
  }
  return (
    <>
      <Header search={false} />
      <ReviewTodayView initialData={data} />
    </>
  );
}

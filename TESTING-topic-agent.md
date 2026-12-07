# 주제 에이전트(조각 3 · T5a) — front 의 테스트

정본: 명세 `docs/cross-cutting/plans/2026-12-06/learning-path/requirement-spec.md`(study-note)의 "조각 3 의 계약" — T5a-1(backend 의 응답 꼴 · 오류 코드) · "T5a — front" 와 "조각 3 — 설계 선검증의 반영"(뒤가 우선 — 3 · 8 · 11). T5b(안내 글)는 이 글의 범위가 아니다.

## 지키는 계약

### 중계 `POST /api/quiz/opinions`
- POST 만 내보낸다.
- backend `${BACKEND_URL}/api/quiz/opinions` 로 본문을 글자 그대로, `cookie` · `Accept` · `Content-Type` · `X-Request-Id`(꼴이 맞으면 그대로 · 틀리면 새 값) · `X-Caller-Service: front` 를 싣는다. 브라우저만의 머리글은 넘기지 않는다.
- `X-Visitor-Address` 는 채팅 중계(`src/app/api/chat/route.ts`)와 같은 규칙 — `visitorAddress(x-forwarded-for)` 로 뽑은 주소 하나. 브라우저가 보낸 같은 이름의 값은 버리고, 뽑지 못하면 없다. (`visitorAddressHeader.ts` 의 "채팅 중계만" 이라는 주석은 함께 고친다.)
- backend 의 SSE 를 오는 대로 흘린다 — `relayToBackend` 처럼 몸을 다 모은 뒤 돌려주지 않는다. 스트림을 열기 전의 거절(404 · 409 · 422 · 429 · 503 의 JSON 봉투)은 상태 · 몸 · content-type 그대로.
- backend 에 닿지 못하면 503 `{"success":false,"error":{"code":"backend_unreachable"}}`. 모든 응답에 `Cache-Control` 의 `no-store`.

### `QuizPanel` 의 "모델의 의견"
- 답이 저장되고(`saved: true`) 정답이 보이면, 정답 아래 "모델의 의견" 칸이 스스로 `POST /api/quiz/opinions` 를 본문 `{"attempt_id": <낸 답의 시도 번호>}` · `Accept: text/event-stream` · `Content-Type: application/json` 으로 **한 질문에 한 번** 부른다(채점한 뒤에도 다시 부르지 않는다). 정답을 다시 받아(다시 시도) 보이게 되면 그때 한 번.
- 저장되지 않은 답 · 정답을 얻지 못한 답(정답 없음 — 불러올 수 없음 · 질문이 바뀜)에는 부르지 않고 칸도 없다.
- 토큰이 오는 대로 칸의 글이 는다. 사건 꼴은 채팅과 같다(`createSseParser` 를 그대로 쓸 수 있다). 저장된 의견은 token 하나 + done(start 없음)으로 온다.
- 채점 단추는 의견을 기다리지 않는다(요청 전 · 스트림 중에도 누를 수 있다). 의견이 무엇을 권해도 어느 단추도 `aria-pressed="true"` 가 아니고 채점 요청은 나가지 않는다.
- done 뒤: 의견 글의 **마지막 줄**이 `[권하는 채점: 맞음|부분|틀림]` 꼴에 맞을 때만 그 줄을 글에서 뺀다. **측정(12-07): 권하는 채점은 보이지 않는다** — "권하는 채점: X" 를 그리지 않는다(로컬 모델의 권하는 채점이 정확하지 않았다 · 서버에는 저장된다). 채점 줄 하나뿐이라 글이 비면 칸 안의 `role="status"` "의견이 비어 있습니다". 본문 가운데의 흉내 낸 줄은 글로 남는다. 안내 "모델의 의견은 틀릴 수 있습니다 — 채점은 직접" 이 칸 안에 보인다.
- 실패 — error 사건(답 글자 뒤 포함) · 끝 표시 없이 닫힘 · 404 · 409 `question_changed` · 422 · 429 · 503 `backend_unreachable` · JSON 이 아닌 몸 · fetch 거절: 칸 안의 `role="status"` 에 "의견을 받지 못했습니다" 한 줄. `role="alert"` 를 쓰지 않는다(퀴즈의 알림 글에 "의견" 이 없어야 한다). 정답 · 채점 · 다음 질문은 그대로.
- 503 `busy` · 409 `in_progress`: "의견 다시 청하기" 단추. 누르면 같은 시도 번호로 다시 부르고, 받으면 단추가 사라진다.
- 다음 질문으로 가면 칸이 사라지고 앞 요청을 끊는다(fetch 의 `signal` 이 abort). 늦게 온 토큰 · 거절이 새 질문의 화면에 붙지 않는다. 화면이 사라지면(언마운트) 요청을 끊고, 뒤에 온 사건으로 `console.error` 가 나지 않는다.
- 의견의 글은 채팅의 답처럼 글자로 그린다 — `Markdown` · `dangerouslySetInnerHTML` 을 쓰지 않는다(`<img>` · `<script>` 가 DOM 에 생기지 않는다). 2만 자도 자르지 않는다.
- 잠금: `/api/quiz/opinions` 가 404(봉투가 아닌 몸)인 옛 backend 에서도 정답 · 채점 · 다음 질문이 그대로이고 알림이 없다.

### 채팅 칸의 안내 글자
- 주제 화면(페이지의 꼴 그대로 — `CsTopicView` 의 `quiz` 자리에 `<QuizPanel topic>` · `chatDocPath` 는 정리 글)에서 **이 주제의 퀴즈 기록이 있으면** 질문 칸 입력의 `placeholder` 가 정확히 "이 주제의 내 답과 진행을 알고 답합니다".
- "기록이 있다" = 질문 목록의 어느 질문이든 `status.answered === true` · 또는 이 화면에서 낸 답이 저장됨(`saved: true`).
- 그 밖(`progress` none · 답한 질문 없음 · unavailable · 저장되지 않은 답 · 퀴즈 없이 그린 `ChatPanel`)은 지금의 "질문 입력" 그대로. 답을 만드는 동안의 "답변 생성 중…" 은 그대로.
- 전하는 길(문맥 · props · 사건)은 구현이 정한다 — 테스트는 화면만 본다. 질문 목록을 `ChatPanel` 쪽에서 다시 불러도 가짜 경로는 답한다.

### 푸터의 저장 고지
- "퀴즈 기록(…)" 의 괄호 안에 "쓴 답" · "채점" · "모델의 의견".
- 낸 답이 모델(로컬 모델 · 넘길 때 Claude)에 보내진다는 문장 하나 — 마침표로 끊은 한 문장에 "답" · "모델" · "Claude" · "보내" 가 함께 든다.
- "퀴즈 기록과 읽음 표시는 마지막 방문부터 1년" 은 그대로.

## DOM 의 약속
| 것 | 역할 · 이름 · 글 |
|---|---|
| 의견 칸 | `role="region"`, 이름 "모델의 의견"(`<section aria-label="모델의 의견">`) — 정답 영역 아래. 청하지 않는 때는 없다 |
| 권하는 채점 | 측정(12-07): 권하는 채점은 보이지 않는다 — 칸 안에 글 전체가 "권하는 채점: X" 인 요소가 없고 원문 `[권하는 채점` 도 없다 |
| 안내 | 칸 안에 "모델의 의견은 틀릴 수 있습니다" 로 시작하는 글 |
| 실패 한 줄 | 칸 안의 `role="status"`, 글에 "의견을 받지 못했습니다" |
| 다시 청하기 | `role="button"`, 이름 "의견 다시 청하기" |
| 채팅 안내 글자 | `CsTopicView` 의 "문서에게 질문" 영역 안 textbox 의 `placeholder` |

## 가짜가 주는 꼴
- `src/features/quiz/lib/quizOpinion.testing.ts` — `opinionSse(사건들)` · `freshOpinionEvents(글)`(start · 둘로 나눈 token · done) · `storedOpinionEvents(글)`(token 하나 · done) · `opinionText(본문, 권함)`(마지막 줄 `[권하는 채점: X]`) · `manualOpinionStream()`(사건을 하나씩 · 닫기).
- 거절은 `{ success: false, error: { code } }` 봉투(`backendResponse`). 옛 backend 의 404 는 Spring 의 기본 몸(`{timestamp, status, error, path}`).

## 테스트
| 파일 | 내용 | 지금 구현(1aae02c) |
|---|---|---|
| `src/app/api/quiz/opinions/opinionsRoute.test.ts` (새) | 중계 19 | **빨강** — `./route` 가 없다(파일 통째) |
| `src/features/quiz/ui/QuizPanelOpinion.test.tsx` (새) | 청함 · 흐름 · 권하는 채점 12 · 다시 받은 정답 1 · 실패 12 · 넘김 · 언마운트 3 · HTML · 긴 글 2 | **빨강** 30 — "의견을 청하지 않았다" |
| 〃 | 청하지 않는 때 5 · 옛 backend 잠금 1 | 초록(구현 뒤에도 지켜야 하는 것) |
| `src/features/quiz/ui/CsTopicViewChatProgress.test.tsx` (새) | 기록이 있으면 안내 글자 2 | **빨강** 2 |
| 〃 | 기록 없음 · 저장 안 됨 · 단일 글 잠금 5 | 초록 |
| `src/shared/ui/SiteFooterOpinion.test.tsx` (새) | 모델의 의견 · 모델에 보냄 2 | **빨강** 2 |
| 〃 | 1년 문장 잠금 1 | 초록 |
| `src/app/api/quiz/answers/revisitOpinionRoute.test.ts` (새) | 다시 보기에 `opinion` 칸이 있든 없든 중계가 그대로 넘김 2 | 초록(잠금) |

## 고칠 기존 단언(구현과 함께)
- `src/features/quiz/ui/QuizPanel.test.tsx` — `afterEach` 가 준비하지 않은 경로를 실패로 센다. 의견을 부르면 정답까지 가는 테스트 27 이 깨진다(`routeOf` 에 `/api/quiz/opinions` 를 더하고 기본 답을 두는 고침).
- `src/shared/ui/SiteFooterReadingEdges.test.tsx:89` — "퀴즈 기록(쓴 답과 채점), 읽음 표시와 …" 를 글자 그대로 본다.

## 돌리는 법
`export PATH=$HOME/.nvm/versions/node/v20.19.6/bin:$PATH && npx vitest run` (또는 `docker build --target test`).

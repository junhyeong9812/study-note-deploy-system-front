# 절 단위 학습 — 조각 3b(S3b · 인출 → 통합) — front 의 테스트

정본: 명세 `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md`(study-note)의 **"조각 3b 의 계약"** 과 **"조각 3b 의 계약 — 고침 1"**(뒤가 이긴다 — 특히 4 · 5 · 9 · 10 · 11 · 19). 3a 의 약속(`TESTING-study-predict.md`)은 그대로다.
3b 의 구현보다 먼저 썼다. 칸 이름이 계약에 없는 곳은 테스트 워커가 정했다 — **[정함]**. backend 의 `TESTING-study-retrieve.md` 가 생기면 그쪽에 맞춘다(바꿀 곳은 `src/features/study/lib/studyRetrievalFixtures.testing.ts` 와 아래 본문 셋).

## 꼴 — backend 의 `TESTING-study-retrieve.md` 가 정본(명세 "고침 1 의 덧붙임" (라)) · 타입은 `src/features/study/lib/studyTopic.ts`

- 절의 상태에 **`QUIZ`**(대조를 냈고 퀴즈가 남은 절 — 열린 절) · 퀴즈까지 끝났거나 퀴즈가 없는 절은 `CONTRASTED`. 열린 네 단계 절마다 `quiz: [...]`(없으면 `[]` — 3a 의 응답처럼 칸이 없어도 퀴즈 없는 절로 읽는다).
- 질문 `{ question: "Q1", text, state: LOCKED|ANSWER|CONFIRM|RETRY|DONE, hints_opened, hint_texts(연 칸만) }`
  + CONFIRM: `attempt_id, attempt_ordinal, elements: string[], suggestion?`
  + RETRY: `elements, answer_text, grade: CORRECT|PARTIAL|WRONG` · DONE: + `gave_up`.
- `suggestion`: 성공 `{ elements: [{ present: true|false|null, quote: string|null }] }`(null 이면 채우지 않는다) · 실패 `{ manual: true }`.
- 통합 `data.integration = { state: LOCKED|CONNECT|QUIZ|DONE, connecting_questions, connections?, quiz }` · `connections = [{ slot(1부터), text, submitted_at }]`(명세 "조각 3b 의 계약 — 고침 2" 의 1).
- 글을 가리는 범위(그 절 · 통합이면 모든 네 단계 절)의 DONE 질문은 `elements` · `answer_text` 가 없다 · RETRY 는 자신의 정답 글이 있다(고침 2 의 4) — 가짜 `withoutTruth`.
- 한 절에 질문이 여럿이면 **함께 열린다**(모두 ANSWER — 고침 1 의 덧붙임 (나)) → 화면은 질문마다 `role="group"` 이름 **"질문 <이름>"**(예 "질문 Q2") 안에 그 질문의 칸을 둔다.
- **인출 중(그 절의 질문에 ANSWER · CONFIRM · RETRY)인 절에는 `markdown` 이 없다**(통합 퀴즈가 그 상태면 모든 네 단계 절) — 지금의 `studyTopicOf` 는 열린 절에 `markdown` 이 없으면 꼴이 틀렸다고 본다 → **고쳐야 한다**(제목만 그린다). `QUIZ` 도 열린 절로 다룬다(`isClosedSection` 밖).
- 화면 · 쪽은 상태로 거른다(3a 의 방어와 같게): ANSWER · LOCKED 질문의 `elements` · `answer_text` · `hint_texts` 의 `hints_opened` 뒤 칸 · 인출 중인 절의 `markdown` 은 받았어도 버린다.

## 중계 다섯 (`src/app/api/study/studyRetrievalRoutes.test.ts`)
`POST /api/study/{hints,answers,suggestions,confirmations,connections}` → `relayToBackend(request, "/api/study/<이름>")` — 3a 의 관례 그대로(본문 · cookie · no-store · 상태와 봉투 그대로 · 503). 포기는 answers 의 `give_up: true`(고침 1 의 10). **suggestions 중계의 기한 = 70초(고침 2 의 6 — backend 60초 < 70초 < 러너 120초)** — `AbortSignal.timeout` 을 가로채 70초 신호가 backend 호출을 끊고, 70초보다 짧은 기한이 걸려 있지 않은지 본다.

## 보내는 본문 [정함 — 3a 의 관례: 응답 data = 갱신된 주제 상태 + already]
| 길 | 본문 |
|---|---|
| hints | `{ hint_id: UUID, topic, question: "Q1", draft }` |
| answers | `{ attempt_id: UUID, topic, question, answer }` · 포기 `{ attempt_id, topic, question, give_up: true }`(answer 없음) |
| suggestions | `{ attempt_id }` — 확정 칸이 서면(답의 응답이 CONFIRM 이고 저장된 `suggestion` 이 없으면) 한 번. 로그인하지 않은 것을 알면 청하지 않는다 |
| confirmations | `{ attempt_id, elements: boolean[] }`(있음 = true) |
| connections | `{ connection_id: UUID, topic, texts: string[] }` |

제안의 실패: 403 `login_required` · 409 · 429 · 503(봉투 `error.manual: true` — 있든 없든) · 닿지 못함 · 성공이지만 `suggestion.manual` → 직접 고르기. 오류 코드: `not_current` · `id_taken` · `content_changed` · `in_progress` · `daily_limit` · `daily_limit_all` · `limit_reached` · `busy` · `login_required` · `record_full`(글을 쓰는 POST). 까닭마다의 글은 `suggestionRefusal.ts` 의 표(`SuggestionRefusal.test.tsx`)이고, 저절로 다시 청하지 않는다 — `login_required` 로 거절된 시도만, 뒤에 로그인한 것을 알면 한 번 더 청한다(한 시도에 모두 둘까지).

## 화면 (`src/features/study/ui/StudyRetrieval.test.tsx` — `StudyTopicView` 안)

| 것 | 역할 · 이름 · 글 |
|---|---|
| 인출 | 대조를 낸 절의 region 안 · heading 이름이 "인출" 로 시작 · 질문의 글(`text`) · textbox **"내 답"** · button **"힌트 보기"** · **"답 내기"** · **"포기하고 정답 보기"** |
| 힌트 보기 | 칸의 글이 공백을 뺀 10자 아래 · 마지막으로 힌트를 연 초안과 글이 같음 · 세 칸을 다 엶 → 잠김(셋째는 없어도 됨). 연 힌트들의 글이 보인다. 힌트를 연 뒤 칸의 글은 남는다 |
| 답 내기 | 칸이 비면(공백뿐) 잠김 |
| 포기 | 처음 누름은 요청 없이 button **"확인: 포기하고 정답 보기"** 를 보인다(그것으로 보낸다). DONE 의 `gave_up` 이면 글에 "포기" |
| 확정 | heading "확정…" · 요소마다 **`radiogroup` 이름 = 요소의 글** · 그 안의 radio **"있음" · "없음"** · 근거 구절을 그 group 안의 글로 · button **"확정하기"**(모든 요소를 골라야) · 제안을 기다리는 동안 알림 "…살피는…" · 실패면 까닭을 이 칸 안의 `role="status"` 에(요소의 바로 위 — 쪽 머리의 알림 줄에는 되풀이하지 않고 초점도 옮기지 않는다) · 제안은 **학습자가 아직 고르지 않은 group 만** 채운다 · 저장된 `suggestion` 이 있으면(새로 고침) 그것으로 채운다 · 확정 뒤에 온 제안은 무시 |
| 결과 | heading "결과…" · 글 "맞음" / "부분" / "틀림" · RETRY 와 DONE 에 정답 글 · RETRY 에 button **"도움 없이 한 번 더"** |
| 한 번 더 | 누르면 새 "내 답"(빈 칸) — **그 절의 화면에 정답 글 · 힌트 글 · "힌트 보기"가 없다** · 새 `attempt_id` |
| 차례 | 절의 질문이 모두 DONE 이어야 다음 절(서버의 상태 그대로 그린다) |
| 통합 | `region` **"통합"** · 연결 물음 · textbox **"연결 쓰기 1"**(물음이 둘이면 "연결 쓰기 2") · button **"연결 쓰기 내기"**(칸마다 공백을 뺀 10자 이상) · QUIZ 면 그 region 안에 절의 퀴즈와 같은 칸 |
| 단계 표시 | `<ol aria-label="학습 단계">`(role list) — li 넷 "① 예측" · "② 대조" · "③ 인출" · "④ 통합", 지금 단계에 `aria-current="step"` 하나. 지금 단계 = 처음으로 끝나지 않은 네 단계 절의 차례(PREDICT → 예측 · CONTRAST → 대조 · 퀴즈가 남음 → 인출) · 모든 네 단계 절이 끝났으면 통합. 글 **"네 단계 절 N 가운데 M"**(M = 대조 ∧ 퀴즈 모두 DONE 인 네 단계 절의 수) · **"끝낸 주제"라는 말을 쓰지 않는다** |
| 의견 | 학습 화면에 의견 단추가 없다 |
| 초점 · 알림 | 대조를 내 그 절의 퀴즈가 열림 → heading "인출…" · 답을 냄 → heading "확정…" · 확정해 RETRY → heading "결과…"(알림에 "부분" 등 결과의 낱말) · 확정해 다음 절이 PREDICT → 그 절의 heading "예측…" · 409 `not_current` → 다시 받아 그리고 "다시 불러왔" |

## 쪽 (`studyPage.test.tsx` 끝의 "3b" 두 묶음)
- ANSWER — HTML · props 에 요소 · 정답 글 · 열지 않은 힌트 · 인출 중인 절의 글이 없다(backend 가 잘못 실어도) · 질문 · 연 힌트 · "내 답" 은 있다.
- 통합 퀴즈가 인출 중이면 모든 네 단계 절의 글이 없다.
- 새로 고침으로 이어 가기: CONFIRM(저장된 제안으로 채운 radio · "확정하기") · RETRY(정답 글 · "부분" · "도움 없이 한 번 더") · DONE(맞음 · 정답 글 · 다음 절의 "내 예측").

## 고침 2 (`studyTopic.test.ts` 새 파일 · `StudyRetrieval.test.tsx` 끝의 "고침 2" 묶음)
- `studyTopicOf` 가 connections 객체 · 범위의 DONE 질문(요소 · 정답 글 없음)을 받는다(null 아님).
- 화면: 통합 QUIZ · DONE 에 낸 연결 쓰기의 글 · 답 칸은 공백을 뺀 1자면 "답 내기"가 켜진다(고침 2 의 5) · 범위의 DONE 질문은 결과의 낱말("맞음")만 · RETRY 는 자신의 정답 글.
- backend 표본 `src/features/study/lib/topic-contract.json` = backend `src/test/resources/study/topic-contract.json`(`cf366a9`)의 복사 — 몸 셋(connecting · integrating · retrieving)을 `studyTopicOf` 에 넣어 null 아님 · 절의 quiz · integration 이 표본과 같다(LOCKED 통합의 없는 connecting_questions 만 `[]` 로 받아들인다). backend 가 표본을 바꾸면 다시 복사한다.
- 표본은 backend `182e720` 판으로 다시 복사했다(범위의 DONE 에 `hint_texts` 칸이 없다 — 파서가 `[]` 로 채우는 것만 받아들인다).
- 방어(고침 3 의 7): 범위의 DONE 질문은 연 힌트 글(`hint_texts`)을 받았어도 버린다 — 파서(절 · 통합 인출 중) · 쪽 서버 렌더의 HTML · props(절 인출 중). `hints_opened` 의 수는 남는다.
- 방어: backend 가 범위의 DONE 질문에 요소 · 정답 글을 잘못 실어도 `studyTopicOf` · 쪽 서버 렌더(HTML · props)가 버린다(절 인출 중 · 통합 퀴즈 인출 중) · RETRY 자신의 정답 글은 남는다 — 가짜 `leakingDoneTruth`.

## 고침 3 의 2 (`StudyRetrieval.test.tsx` 끝의 "고침 3" 묶음)
- 가린 범위(인출 중인 절 집합 · 통합 인출)가 바뀌면 학습 채팅(영역 "문서에게 질문")은 화면의 대화를 비우고 `GET /api/chat/history?study_topic=<주제>` 를 한 번 더 부른다 — 대조로 인출 시작 · 확정으로 인출 끝 · 연결 쓰기로 통합 인출 시작.
- 국면이 그대로면(힌트 · 답 · 확정 칸) 다시 부르지 않고 대화도 남는다.
- 기록 GET 의 질의는 그대로 `study_topic` 하나(국면 표지는 backend 가 상태로 정한다 — 고침 3 의 1). 국면을 알리는 길(ChatPanel 의 `key` · prop)은 테스트가 정하지 않는다.

## 고침 4 의 1 (`StudyRetrieval.test.tsx` 끝의 "고침 4" 묶음)
- 확정이 409 `content_changed` 면 그 절의 확정 칸에 "포기하고 정답 보기" → "확인: 포기하고 정답 보기"(인출 칸의 포기와 같은 꼴) → `POST /api/study/answers { attempt_id: 새 UUID, topic, question, give_up: true }` → DONE(정답 글 · "확정하기" 없음).
- 409 전에는 확정 칸에 /포기/ 단추가 없다 · 409 뒤 상태를 다시 받아도(같은 CONFIRM) 단추가 남는다.

## 테스트의 수(3b 구현 전 — 첫 커밋 때)
| 파일 | 빨강 / 초록 |
|---|---|
| `src/app/api/study/studyRetrievalRoutes.test.ts` | 56 / 1(route 마다 POST 하나 — 껍데기의 꼴) |
| `src/features/study/ui/StudyRetrieval.test.tsx` | 52 / 0 |
| `src/app/study/[...topic]/studyPage.test.tsx` 의 3b | 6 / 1(그린 위장 막기) |

## 확인하지 않은 것
- 판이 바뀐 뒤(409 `content_changed`)의 화면 · 하루 상한의 알림(3a 의 "오늘" 그대로라고 본다).
- 통합의 연결 물음이 둘인 주제 · 통합에 퀴즈가 없는 주제(고침 1 의 17).
- 학습 채팅의 3b 몫(backend 만 — 화면은 바뀌지 않는다).

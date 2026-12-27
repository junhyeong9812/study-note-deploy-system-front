# 절 단위 학습 — 조각 3a(S3a · 예측 → 대조) — front 의 테스트

정본: 명세 `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md`(study-note)의 **"조각 3a 의 계약"** 과 **"조각 3a 의 계약 — 고침 1"**(뒤가 이긴다) — front 줄 · API 셋의 꼴 · 채팅의 `study_topic` · 캐시 · 서버 렌더. 앞 조각: "조각 1 의 계약"의 front(절마다 그리기 · 채팅의 대상 절 — `TESTING-section-study.md`).
테스트는 구현을 보지 않고 계약에서만 썼다(테스트 워커 S3a-front-test). **응답 · 오류 코드의 꼴은 backend 의 `TESTING-study-predict.md`(backend 저장소)에 맞췄고, 예측이 절을 가리키는 칸은 명세 "고침 1 의 덧붙임"(PREDICT 절에 `id` · 본문 `section_id`)을 따른다.** 계약에 없어 테스트 워커가 정한 것은 **[정함]** 으로 적는다 — 메인이 backend 와 맞춰 바꿀 수 있다(바꾸면 테스트도 함께).

## 파일 · 이름(구현 워커가 채운다 — 지금은 컴파일만 되는 빈 껍데기)

| 파일 | 내보내는 것 |
|---|---|
| `src/app/api/study/topic/route.ts` | `GET` 하나 — `relayToBackend(request, "/api/study/topic")` |
| `src/app/api/study/predictions/route.ts` | `POST` 하나 — `relayToBackend(request, "/api/study/predictions")` |
| `src/app/api/study/contrasts/route.ts` | `POST` 하나 — `relayToBackend(request, "/api/study/contrasts")` |
| `src/app/study/[...topic]/page.tsx` | `export const dynamic = "force-dynamic"` · 기본 내보내기 `StudyTopicPage({ params: Promise<{ topic: string[] }> })` |
| `src/features/study/lib/studyTopic.ts` | 타입(`StudyTopicData` · `StudySection` · `StudySectionState` · `StudyContrast` …) — 이미 있다. 더할 것(이름은 권장): 꼴의 검사 + 닫힌 절 거르기 `studyTopicOf(data: unknown): StudyTopicData \| null` · 서버에서 부르는 `loadStudyTopic(topic, requestId, options)` |
| `src/features/study/ui/StudyTopicView.tsx` | `"use client"` · 기본 내보내기 `StudyTopicView({ topic: string; initialData: StudyTopicData \| null })` |
| `src/features/chat/ui/ChatPanel.tsx` | prop 하나 더 — `studyTopic?: string`(있으면 질문 · 넘김의 본문에 `study_topic` · 기록 조회는 `GET /api/chat/history?study_topic=<주제>` — `doc_path` 없이) **[정함 — prop 이름]** |
| `src/app/wiki/[...slug]/page.tsx` | 퀴즈 주제면 학습 상태를 묻고 "단계로 공부하기" 링크 |
| `src/features/study/lib/studyFixtures.testing.ts` | 테스트의 가짜 상태(테스트 전용) |

## 지키는 계약

### 중계 셋 (`studyRoutes.test.ts`)
기존 학습 중계(`/api/learning/*` · `/api/quiz/answers`)의 관례 그대로 — 메서드 · 경로 · 질의 · 본문 · `content-type` · `cookie` 만 · `X-Request-Id`(들어온 값) · `X-Caller-Service: front` · 상태와 봉투 그대로(`already` · 404 `not_found` · 409 `not_current`/`id_taken` · 422 `invalid_request` · 429 `daily_limit`/`new_visitor_rate_limited` · 503 `storage_unavailable`/`content_unavailable`) · Set-Cookie 하나씩 · **모든 응답 `cache-control: private, no-store`** · 닿지 못하면 503 `backend_unreachable` · route 파일마다 메서드 하나.

### 쪽 `/study/<주제>` (`studyPage.test.tsx` — 서버 컴포넌트를 `renderToString` 하고, 돌려준 요소 나무를 JSON 으로 펴서 props(= RSC 내용)를 본다)
- `force-dynamic`. 주제 = 주소의 조각을 `/` 로 이은 것.
- 서버는 backend 의 **`GET /api/study/topic?topic=<주제>` 하나만** 부른다(`/api/doc` · `/api/doc/sections` · `/api/tree` 도 부르지 않는다 — 학습 화면에 사이드바 트리가 없다 **[정함]**). 서버의 방문자 쿠키(`serverVisitorCookie()` — `study_visitor` 하나)와 들어온 추적의 ID 를 싣는다. 쿠키가 없으면 쿠키 없이.
- **닫힌 절(LOCKED · PREDICT)의 제목 · 글이 HTML 과 props 어디에도 없다 · LOCKED 절의 id 도 없다** — backend 가 잘못 실어 보내도 쪽이 **상태로 거른다**(LOCKED = `order` · `kind` · `state` · PREDICT = + `id` · `pre_reading_question`) **[정함 — 방어]**. 쪽은 데이터를 다 받은 뒤 **비동기가 아닌 요소 나무**를 돌려준다(`/learn/<경로>` 쪽과 같은 꼴 — 테스트가 그 나무를 그대로 그린다).
- `available=false` → 안내(글에 "단계로 공부할 수 없" 가 든다) + 링크 **"주제 화면으로 가기"** → `/wiki/<주제>` · 쓰기 칸 · 채팅 · "생각의 실마리" 없음.
- 닿지 못함 · 꼴이 틀린 답 → 쪽은 선다(던지지 않는다): 안내(글에 "불러오지 못했" 가 든다) + 같은 링크 · 쓰기 칸 없음.
- backend 가 주제를 404 · 422 로 거절 → `notFound()` **[정함]**.

### 화면 `StudyTopicView` (`StudyTopicView.test.tsx`)
화면은 `initialData` 로 서고, 예측 · 대조를 낸 뒤에는 **응답의 주제 상태**로 다시 그린다(스스로 다음 상태를 짐작하지 않는다). 받은 상태는 쪽과 같은 규칙으로 닫힌 절을 거른다.

| 것 | 역할 · 이름 · 글 |
|---|---|
| 절 | `section`(`role="region"`) 하나가 절 하나, 정리 글의 차례대로. 이름: 닫힌 절 = 정확히 `절 N`(N = `order`) · 열린 절 = `절 N: <title>`. 닫힌 절 안에 `절 N` 글자 |
| 열린 절의 자리 | 열린 절의 `section` 의 `id` = `s-<절의 id>`. PREDICT 절의 `id` 는 예측을 보낼 때만 쓴다 — `s-<id>` 자리 · 목차 링크로 쓰지 않는다 |
| 열린 절의 글 | `markdown` 그대로 렌더(머리 줄이 제목 heading 이 된다 — 지금의 `ClientMarkdown`) |
| 예측(PREDICT 절 안) | heading 이름이 "예측" 으로 시작 · 읽기 전 질문의 글 · `<details>`(처음 닫힘) 안 `<summary>생각의 실마리</summary>` 와 `thinking_prompts` 셋 · textbox **"내 예측"**(처음 빈 칸) · button **"예측 내기"** |
| 예측 내기의 잠김 | 쓴 글에서 유니코드 공백(`\s` — 전각 공백 · NBSP · 탭 · 줄바꿈 포함)을 뺀 **코드 포인트** 수가 10 아래면 disabled · 저장 중 disabled(다시 눌러도 요청 하나) |
| 없는 단추 | "모르겠다" · "건너뛰기" · "넘어가기" · "생략" · "포기" · skip · pass 류의 button 이 없다 |
| 대조(CONTRAST 절 안) | heading 이름이 "대조" 로 시작 · 내 예측(`prediction`)의 글 · button 셋 **"같았다" · "방향은 같았다" · "달랐다"**(`aria-pressed` — 고른 것만 true) · "달랐다" 를 고르면 한 줄 `<input>` **"어디서 왜 달랐나 (한 줄)"** · button **"대조 내기"**(고르지 않았거나 · "달랐다" 인데 칸이 비었거나 공백뿐이면 · 저장 중이면 disabled) |
| 대조를 낸 절(CONTRASTED) | 글 · 내 예측 · 고른 대조의 글자("같았다" / "방향은 같았다" / "달랐다")와 "달랐다" 의 설명. 대조의 세 단추는 없다 |
| 읽기만 절(OPEN) | 글 그대로 — 예측 칸 · 대조 없음 |
| 목차 | `<nav aria-label="목차">` — 접지 않는다 **[정함]**. 평평한 목록: 머리말(`intro` · order 0 · title 은 `""`)을 뺀 절마다 `li` 하나, 차례대로 — 열린 절은 `<a href="#s-<id>">제목</a>` · 닫힌 절은 글자 `절 N`(링크 아님) |
| 상태 알림 | `role="status"` 하나 이상(처음부터 있다). 예측 저장 → "예측을 저장" · 대조 저장 → "대조를 저장" · `already: true` → "이미 낸" · 409 `not_current` → `GET /api/study/topic?topic=<주제>` 로 다시 받아 그리고 "다시 불러왔" · 429 `daily_limit` → "오늘" · 그 밖의 실패(429 `new_visitor_rate_limited` · 503 `storage_unavailable` · `content_unavailable` · `backend_unreachable`) → "잠시 뒤" (글은 그 낱말이 들기만 하면 된다) |
| 실패 뒤 | 쓴 글은 칸에 남는다 · 단추가 다시 눌린다 · 같은 글로 다시 내면 **같은 `prediction_id`** **[정함]** |
| 키보드 | Tab 만으로 내 예측 → 예측 내기(Enter) → 같았다(Space) → 대조 내기(Enter) → 다음 절의 내 예측 |

**보내는 본문**
- `POST /api/study/predictions` = `{ prediction_id: <UUID>, topic, section_id: <PREDICT 절의 id>, prediction: <쓴 글 그대로> }`(명세 "고침 1 의 덧붙임" — 가짜의 `predictionTargetOf` 한 곳).
- `POST /api/study/contrasts` = `{ contrast_id: <UUID>, topic, section_id: <그 절의 id>, verdict: "SAME" | "SAME_DIRECTION" | "DIFFERENT", explanation }` — `explanation` 은 DIFFERENT 일 때만 글(칸 그대로), 그 밖에는 싣지 않거나 `null`.

### 채팅(같은 파일)
- 영역 `region` **"문서에게 질문"** 안의 `ChatPanel` — `docPath = <주제>/2-summary.md`(그 주제의 정리 글 **[정함 — 계약은 "정리 글" 만]**) · `studyTopic = <주제>`.
- 기록: `GET /api/chat/history?study_topic=<주제>`(`doc_path` 없이 — 위키 채팅의 기록과 다른 키).
- `POST /api/chat` · `/api/chat/escalate` 본문 = `{ doc_path, question, study_topic }`(+ 대상 절이면 `section_id`) — `companion_doc_path` 없음.
- "이 절에 질문: <제목>" 단추(S1 과 같은 이름)는 **열린 절(머리말 제외)에만**. 누르면 S1 과 같이 채팅의 대상(`대상: <제목>`).

### 주제 화면의 링크 (`studyLink.test.tsx`)
- "있는가"를 아는 법 **[정함]**: 쪽(서버)이 퀴즈 주제(cs · playground · languages)일 때만 `backendGet("/api/study/topic?topic=<주제>", requestId, { timeoutMs: ≤ 1,500 })`(쿠키는 보지 않는다 — 있어도 없어도 됨)로 묻고 **`data.available === true`** 일 때만 링크 **"단계로 공부하기"** → `/study/<주제>`. 거절 · 닿지 못함 · 봉투가 아님 · 던짐 · 꼴이 틀린 답(`available` 이 글자 · 없음 · data null)이면 링크 없이 지금 화면 그대로. 퀴즈 주제가 아닌 화면(단일 글 · history 의 편 · 퀴즈 주제가 아닌 묶음 · 폴더)은 묻지 않는다. 자리는 화면 어디든(테스트는 문서 전체에서 찾는다).
- 기존 주제 화면의 테스트는 그대로 통과해야 한다 — 기존 테스트의 가짜 `backendGet` 은 모르는 길에 `not_found` 를 던지거나 글 모양의 답을 준다(`requestIdPages.test.tsx`) → `available === true` 로만 판정하면 링크가 생기지 않는다.

## 가짜가 주는 꼴 (`src/features/study/lib/studyFixtures.testing.ts`)
- 주제 `cs/os/kernel-mode` · 절 다섯(order 0 ~ 4): `intro`(머리말 · 읽기만) · `a1a1a1a1` "해결하는 문제"(읽기만 · 처음부터 열림) · `b2b2b2b2` 네 단계 · `c3c3c3c3` 네 단계 · `d4d4d4d4` 읽기만(끝). 제목 · 글마다 그 절에만 있는 표지 글자(`모드제목표지` · `모드글표지` …).
- 걸음 `studyTopicAt(step)`: `start`(절 2 PREDICT) → `predicted2`(절 2 CONTRAST) → `contrasted2`(절 3 PREDICT) → `predicted3` → `contrasted3`(절 4 OPEN). 열린 절 = `{order, kind, state, id, title, markdown, pre_reading_question?, prediction?, contrast?}` · PREDICT = `{order, kind, state, id, pre_reading_question}` · LOCKED = `{order, kind, state}`. 머리말은 `id: "intro"` · `title: ""`.
- `prediction` = `{ text, submitted_at }` · `contrast` = `{ verdict, explanation: string | null, submitted_at }` · `unavailable_reason` = `"no_content"` | `"malformed"` | null · 상태 이름 `CONTRASTED`. POST 의 응답 `data` = 주제 상태 + `already: false|true`(`submittedStudyTopic`) — backend 의 TESTING 문서 그대로.

## 테스트

| 파일 | 계약 | 수 | 빈 껍데기(지금) |
|---|---|---|---|
| `src/app/api/study/studyRoutes.test.ts` | 1. 중계 셋 | 35 | 빨강 34 · 초록 1(route 파일마다 메서드 하나 — 껍데기가 이미 그 꼴) |
| `src/app/study/[...topic]/studyPage.test.tsx` | 2. 쪽 | 16 | 빨강 15 · 초록 1(그린 위장 막기 — 가짜의 약속) |
| `src/features/study/ui/StudyTopicView.test.tsx` | 3. 화면 · 4. 채팅 · 6. 접근성 | 50 | 빨강 50 |
| `src/app/wiki/[...slug]/studyLink.test.tsx` | 5. 주제 화면의 링크 | 15 | 빨강 3 · 초록 12(링크가 없어야 하는 경우 — 구현 뒤에도 지켜야 하는 것) |

## 돌리는 법
`export PATH=$HOME/.nvm/versions/node/v20.19.6/bin:$PATH && npx vitest run`

## 리뷰 루프 1회차 뒤 — 명세 "조각 3a 의 계약 — 고침 2"(3 · 8)의 테스트

구현(`3807918`)을 보고 썼다(블라인드 아님) — 리뷰어가 고장 내도 통과한 것을 막는다.

| 것 | 약속(구현이 따른다) | 테스트 |
|---|---|---|
| 기록 중계 | `GET /api/chat/history?study_topic=x` → backend 질의 `study_topic=x` 하나(둘 다 와도) · `doc_path` 만이면 지금처럼 | `src/app/api/chat/history/studyHistoryRoute.test.ts` 4 |
| 검색 칸 없는 머리띠 | `/study` 의 모든 응답(학습 화면 · 안내)에 사이트 머리띠 `<header>`(banner — 링크 "study-note" → `/`)가 본문 `<main>` 앞에. 검색 칸(placeholder "노트 검색")과 "검색" 단추 · `/api/suggest` 호출이 없다. 권장: `Header({ search = true }: { search?: boolean })` → `<Header search={false} />`(기존 `Header()` 의 호출은 그대로) | `studyPage.test.tsx` 3 |
| 학습 본문 | 학습 화면 · 안내 모두 `<main>` 하나 안 — 학습 칸(textbox)은 그 안에서 찾는다 | 기존 셋을 `main` 으로 좁힘 |
| 목차 | `nav "목차"` 안의 button(이름에 "목차") · `aria-expanded` · 처음 `false`(서버 HTML 부터) · 접으면 링크가 접근성 트리에 없다(`hidden`) · 펼치면 열린 절만 링크. 넓은 화면(≥1200)은 스타일이 접힘을 이겨 늘 펴 있고 단추를 감춘다 · 좁은 화면은 아래 막대가 여는 시트(`StudyTopicLayout.test.tsx`) | `StudyTopicView.test.tsx` 새 1 + 기존 2 를 펼쳐 두고 보게 고침 |
| 초점 | 예측 저장 → 그 절의 heading "대조…"(`tabIndex=-1` 로 초점) · 대조 저장 → 다음 절의 heading "예측…" (`document.activeElement`) | 2 |
| 예측 칸의 열쇠 | 쓰던 글과 요청 id 는 절의 `id` 에 묶는다(예: `<PredictionForm key={section.id}>`) — 다시 받은 상태에서 같은 차례의 PREDICT 절 id 가 바뀌면 칸이 비고 다음 제출은 새 `prediction_id` · 새 `section_id`. id 가 같으면 쓰던 글이 남는다 | 2 |
| 채팅 대상 | 상태가 바뀔 때(다시 받음 포함) 대상 절의 id 가 열린 절에 없으면 대상을 푼다(머리의 `대상:` 이 사라지고 본문에 `section_id` 없음) · 여전히 열려 있으면 남는다 | 2 |
| 공백 · 제어 글자 | "공백" = White_Space(U+0009 ~ U+000D · U+0020 · U+0085 · U+00A0 · U+1680 · U+2000 ~ U+200A · U+2028 · U+2029 · U+202F · U+205F · U+3000) — JS `\s` 가 아니다(U+0085 를 빠뜨리고 U+FEFF 를 넣는다). 예측 · 설명에 C0(탭 · LF · CR 밖 — U+000B · U+000C 포함) · U+007F · 홀로 선 서로게이트가 있으면 단추 잠김. 설명은 줄을 바꾸는 공백(U+000A ~ U+000D · U+0085 · U+2028 · U+2029)이 있으면 잠김. 상한 4,000 · 1,000 코드 포인트(경계 둘) | 17 |
| noindex | `export const metadata = { robots: { index: false, follow: false } }`(또는 `generateMetadata`) | 1 |
| 받는 꼴 | 절은 `order` 로 정렬 · 같은 차례 둘 · PREDICT 에 읽기 전 질문 없음 = 꼴이 틀림(쪽: 안내 · POST 응답: `GET /api/study/topic` 으로 다시 받아 그린다) · 대조 실패 뒤 같은 갈래 · 같은 글은 같은 `contrast_id` · `id_taken` 뒤에는 새 id(예측 · 대조) | 10 |

## 리뷰 루프 2회차 뒤 — 명세 "조각 3a 의 계약 — 고침 3" 의 2(초점)

| 낸 것 · 다음 상태 | 초점(`document.activeElement`) | 테스트 |
|---|---|---|
| 예측 저장 | **열린 그 절의 제목** — 그 절의 region 안 h1 ~ h6 · 접근 이름 = 절의 `title` · `tabindex="-1"`(대조 단계 제목이 아니다 — 글의 첫머리가 보이게) | 고침 2 의 테스트를 바꿈 |
| 대조 저장 → 다음 절 PREDICT | 그 절의 heading "예측…" | 고침 2 그대로 |
| 대조 저장 → 다음 절 CONTRAST(앞선 판의 예측이 있음) | 그 절의 heading "대조…" | 새 1 |
| 할 일이 없음(마지막 네 단계 절) · 응답 `already: true` | 알림 줄(`role="status"` — `tabIndex=-1` 등으로 초점을 받을 수 있게) | 새 2 |
| 409 `not_current` 로 다시 받음(예측 · 대조) | BODY 가 아니다 — 알림 줄 또는 지금 할 일의 단계 제목 | 새 2 |

고장 내도 통과하던 것: 공백 집합의 U+1680(9자를 U+1680 으로 이으면 잠김) · `ContrastForm` 을 절의 `id` 에 묶음(다시 받은 상태에서 같은 차례의 CONTRAST 절 id 가 바뀌면 고른 판정 · 설명이 비고 다음 제출은 새 `contrast_id` · 새 `section_id`) — 새 2(지금 구현에서 초록 · 각 줄을 고장 내면 빨강).

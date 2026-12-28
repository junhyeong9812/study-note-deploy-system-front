# 학습 경로(로드맵)의 화면 — front 의 테스트 (⑩ S4 조각 1 · T2)

정본: 명세 `docs/cross-cutting/plans/2026-12-06/learning-path/requirement-spec.md`(study-note) 0절 "기본으로 정한 것(조각 1)"의 화면 줄 · 2절 표의 front 줄 · 9절 "T1 의 계약"(backend 응답의 꼴 — 가짜 backend 는 이 꼴 그대로).

## 지키는 계약
- **중계**: front `GET /api/learning/paths` · `GET /api/learning/path?id=`(`src/app/api/learning/{paths,path}/route.ts`)는 backend 의 같은 경로로 넘긴다 — 질의 그대로 · `cookie` · 들어온 추적의 ID · `X-Caller-Service: front` 만 · 상태 코드와 봉투 그대로(404 `not_found` · 422 `invalid_request`) · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`. 열린 메서드는 GET 하나.
- **쪽 `/learn`**(`src/app/learn/page.tsx`): 서버가 backend `/api/learning/paths` 를 `study_visitor` 쿠키 · 들어온 추적의 ID 와 함께 부른다(쿠키가 없으면 싣지 않고 쪽은 선다).
  - 제목 h1 "학습 경로". 묶음마다 `section`(접근 이름 = 묶음의 title, backend 의 차례). Part 0(병행)에만 "필요할 때 당겨 읽는 도구 트랙".
  - 경로의 줄(칸 막대): 이름 h3 · 이름은 `/learn/<경로 id>` 링크 · "N 가운데 M"(N = `topics_total` · M = `topics_completed`) · `role="progressbar"`(`aria-valuenow` = M · `aria-valuemax` = N · `aria-label` "<이름> 진행") · 링크 "다음: <주제 이름>"(→ `/wiki/<topic>`) 또는 "모두 끝냄"(다음 링크 없음).
  - 맨 위(첫 묶음보다 앞) 링크 "이어서 공부: <주제 이름>"(→ `/wiki/<resume.topic>`). `resume` 이 null 이면 "처음부터 시작: <Part 1 첫 경로의 next_topic 이름>"(Part 0 이 아니다).
  - `progress` unavailable → `role="status"` "진행 기록을 읽지 못했습니다 — 경로만 보입니다."(경로의 줄은 그대로 · 지금 경로의 표시는 없다) · none → "퀴즈에 답하면 여기에 진행이 쌓입니다." · loaded → 둘 다 없음.
- **쪽 `/learn/<경로 id>`**(`src/app/learn/[...path]/page.tsx`, params `{ path: string[] }`): backend `/api/learning/path?id=<조각을 / 로 이은 것>` 을 쿠키 · 추적의 ID 와 함께. 404 면 `notFound()`.
  - h1 = 경로 이름 · "N 가운데 M" · progressbar("<이름> 진행").
  - `ol` 의 줄(`li`)마다 주제 이름의 링크(→ `/wiki/<topic>` — **상태와 무관하게 늘 링크**) · 상태 글자: 끝냄 · "진행 중 (<questions_total> 가운데 <questions_correct> 맞음)" · 시작 전 · 퀴즈 없음.
  - `next_topic` 의 줄(`li`)에만 `aria-current="step"`(모두 끝났으면 없음).
- **홈**(`src/app/page.tsx`): 링크 "이어서 공부: <주제 이름>" · "학습 경로 전체 보기"(→ `/learn`)가 README 보다 앞. 경로를 가져오지 못하면(503 · 닿지 못함) 둘 다 없고 README · 사이드바는 그대로. 상태마다의 홈(복습 없음 · 모두 끝냄 · 처음 온 사람 · 일부만 받음)과 지도는 `src/app/homeToday.test.tsx`.
- **머리띠**(`src/shared/ui/Header.tsx`): `/learn` 으로 가는 "로드맵 보기" 링크 하나(둘째 줄).
- **cs 주제 화면**(`/wiki/<cs 주제>`): 경로에 속한 주제면 제목(h1) 뒤에 `nav`(이름 "학습 경로") — "<경로 이름> 경로의 N 번째 (전체 M)"(N = 그 경로의 `topics` 에서의 차례 · M = 그 수) · 링크 "다음 주제: <이름>"(차례의 바로 다음 — 진행과 무관 · 마지막이면 없음) · 링크 "경로 보기"(→ `/learn/<경로 id>`). 옛 컬렉션 · playground · 경로의 목록에 없는 주제 · 경로 조회 실패(503 · 닿지 못함)면 nav 가 없고 정리 · 퀴즈는 그대로.

## 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/app/api/learning/learningRoutes.test.ts` | 중계 둘의 경로 · 머리글 · 봉투 · no-store · 503 · GET 하나 | 빨강(route 없음) |
| `src/app/learn/learnPage.test.tsx` | `/learn` 의 호출(쿠키 · 추적의 ID) · 묶음 · 카드 · 이어서 공부 · 안내 | 빨강(쪽 없음 — 파일 전체) |
| `src/app/learn/[...path]/learnPathPage.test.tsx` | 경로 쪽의 호출 · 404 · 진행 · 차례 목록 · 잠그지 않음 · `aria-current` | 빨강(쪽 없음 — 파일 전체) |
| `src/app/homeLearningPath.test.tsx` | 홈의 이어서 공부 | 빨강 1 · 초록 2(실패 때 카드 없음 — 지금 동작의 잠금) |
| `src/shared/ui/HeaderLearningPath.test.tsx` | 머리띠의 링크 | 빨강 |
| `src/app/wiki/[...slug]/learningPathLine.test.tsx` | cs 주제 화면의 경로 줄 | 빨강 3 · 초록 5(줄이 없는 때 — 지금 동작의 잠금) |

- 가짜 backend: `src/shared/api/fakeLearningBackend.testing.ts` — fetch 하나를 갈아 끼워 서버의 호출(`BACKEND_URL` + 경로)과 브라우저의 호출(front 의 상대 주소)을 **경로 이름으로** 함께 받는다. 홈 · cs 주제 화면의 테스트는 경로를 서버가 부르든 브라우저가 부르든 통과한다(쪽 `/learn` · `/learn/<id>` 는 서버의 호출을 본다).
- 서버 컴포넌트는 `next/headers` 의 `headers()` · `cookies()` 를 흉내 낸 값으로 그린다(`render(await Page(props))`). `backendGet` 은 흉내 내지 않는다 — 쿠키를 싣는 길은 구현이 고른다.

## 조각 1b (T2c) — 머리띠의 진행 단추 · 사용자 표시 · 공부 기록의 모달

정본: 같은 명세 끝의 "조각 1b 의 계약"(T2b 의 `GET /api/learning/history` 응답 꼴 — 가짜는 이 꼴 그대로 · T2c) · 9절 "T1 의 계약"(모달의 "경로" 탭이 쓰는 `paths` · `path`).

### 지키는 계약
- **중계** `GET /api/learning/history`(`src/app/api/learning/history/route.ts`): 기존 중계 둘과 같은 관례 — 질의(`days`) 그대로 · `cookie` · 들어온 추적의 ID · `X-Caller-Service: front` 만 · 상태 코드와 봉투 그대로(422 `invalid_request`) · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable` · GET 하나.
- **머리띠의 진행 단추**: 마운트 뒤 **브라우저에서** `/api/learning/history?days=84` 를 한 번(서버 렌더의 HTML 에는 단추가 없고 조회도 없다). `progress === "loaded"` 일 때만 그린다.
  - `button`(이름 "공부 기록 열기") 안에 막대 그림 `role="img"`(이름 "최근 30일의 공부량") — 그림의 **바로 아래 요소가 날마다 막대 하나**(30개 · 왼쪽 = `today` 의 29일 앞 · 가장 오른쪽 = `today`) · 막대마다 `data-date="YYYY-MM-DD"` · 높이는 인라인 `style.height`(그날의 `answered` 에 비례 — 시도가 없는 날은 0). 오늘은 **답의 `today`**(브라우저의 시계가 아니다). 그리고 "<경로 이름> <끝낸 수>/<전체 수>"(예 "os 9/38" — `current_path` 가 null 이면 없음).
  - 같은 줄의 오른쪽 끝에 `button`(이름 "사용자 정보 열기") — 글자 "세션 <visitor_label>".
  - `none` · `unavailable` · 실패(503 · fetch 가 던짐) · 꼴이 틀린 답(`days` 가 배열이 아님 · `data` null)이면 둘 다 없음 · 머리띠의 나머지는 그대로 · `console.error` 없음.
  - `QUIZ_RECORDS_DELETED_EVENT`(푸터의 "내 기록 지우기")를 받으면 다시 조회한다(기록이 없어졌으면 사라진다).
  - 좁은 화면의 숨김(세션 표시 · 막대)은 CSS — 단위 테스트로 보지 않는다(브라우저로 잰다).
- **모달**: 진행 단추 → `role="dialog"`(`aria-modal="true"` · 이름 "공부 기록") — "기록" 탭으로. 사용자 표시 → 같은 모달의 "나" 탭으로.
  - `role="tablist"`(이름 "공부 기록의 보기") — 탭 "기록" · "경로" · "나"(`aria-selected`) · 보이는 `tabpanel` 은 고른 탭 하나.
  - 기록 탭: 막대 `role="img"`(이름 "최근 12주의 공부량" · 84개 · 같은 꼴) + 탭의 첫 목록 `ol` — 줄(`li`)마다 "MM-DD (요일)" · "<낸 수>문제 · <맞은 수> 맞음" · 주제 링크(이름 = 주제 이름 → `/wiki/<topic>`)와 "<낸 수> 가운데 <맞은 수> 맞음" · 끝낸 주제가 있으면 "끝냄: <이름>, <이름>". `days` 가 비면 "아직 기록이 없습니다."
  - 경로 탭: 처음 고를 때 `/api/learning/paths` 를 한 번(그 전에도 · 다시 골라도 부르지 않는다). Part 묶음의 제목 · 경로마다 이름 · "<전체> 가운데 <끝낸 수>" · `role="progressbar"`(`aria-valuenow` · `aria-valuemax`) · "단계 보기"(`aria-expanded`) — 차례는 backend 의 차례. "단계 보기" → `/api/learning/path?id=<경로 id>` → 주제마다 `li`(`aria-label` "<주제 이름>: 끝냄 | 진행 중 | 시작 전 | 퀴즈 없음" · 안의 번호 칸 `role="img"` 의 이름 "N번 끝냄" 등 · 모양은 `data-state`). 실패면 그 자리에 "불러오지 못했습니다."
  - 나 탭: "세션 <visitor_label>" · "이 브라우저에만 남는 기록입니다. 로그인은 준비 중입니다." · 링크 없음.
  - 모달 아래 링크 "전체 보기"(→ `/learn`).
  - 닫기: 단추 "닫기" · Esc(포커스된 요소에서 낸 keydown — 한글 조합 중 `isComposing` 이면 닫지 않음) · 배경(= **dialog 를 감싼 부모 요소**)을 누름 — 모달 안을 누르면 닫히지 않는다. 닫으면 DOM 에서 사라지고 포커스는 모달을 연 단추로. 열리면 포커스가 모달 안으로. 열린 동안 `document.body.style.overflow` 가 `hidden`, 닫으면 원래 값.
- 기존 "학습 경로" 링크(`/learn`)는 그대로(`HeaderLearningPath.test.tsx`).

### 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/app/api/learning/historyRoute.test.ts` | 중계의 경로 · 질의 · 머리글 · 봉투(422) · no-store · 503 · GET 하나 | 빨강(route 없음 — 파일 전체 7) |
| `src/shared/ui/HeaderLearningProgress.test.tsx` | 진행 단추 · 사용자 표시 · 그리지 않는 때 · 지우기 사건 · 모달(탭 · 기록 · 경로 · 나 · 닫기 · 포커스 · 스크롤 잠금) | 빨강 30 · 초록 1(서버 렌더의 HTML 에 단추가 없음 — 지금 동작의 잠금) |

- `Header` 를 `render(<Header />)` 로 그린다(`next/navigation` · `matchMedia` 흉내). 서버 렌더는 `renderToString(<Header />)`. 가짜는 `stubSiteFetch`(경로 이름마다의 답) — history 의 data 는 테스트 파일 안의 `historyData()`.
- 시계: `vi.useFakeTimers({ toFake: ["Date"] })` 로 브라우저의 날을 2026-12-09 에 두고 답의 `today` 는 2026-12-06 — 막대는 답의 `today` 를 따라야 통과한다.

## 조각 2 (T4) — 갈래마다의 로드맵 · 경로 줄의 일반화 · "다 읽음" · 읽음의 중계와 수

정본: 같은 명세 끝의 "조각 2 의 계약"(T3 의 응답 꼴 — 묶음의 `section` · 주제의 `kind` · 날의 `read` · `POST /api/learning/reading` · `reading_marks`)과 "조각 2 — 설계 선검증의 반영"(뒤의 절이 우선 — 상태 넷 `completed` · `in_progress` · `not_started` · `no_quiz` · 종류 둘 `quiz` · `reading` · 배포는 backend 먼저).

### 지키는 계약
- **중계** `POST /api/learning/reading`(`src/app/api/learning/reading/route.ts`): 퀴즈의 답 중계와 같은 관례 — POST 하나 · 본문과 `content-type` 그대로 · `cookie` · 들어온 추적의 ID · `X-Caller-Service: front` 만 · backend 의 `Set-Cookie` 그대로(첫 "읽음"에 방문자가 만들어진다) · 상태 코드와 봉투 그대로(404 `not_found` · 409 `quiz_topic` · 422 `invalid_request` · 429 · 503) · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`.
- **쪽 `/learn`**: 갈래마다 `section`(접근 이름 = 갈래의 제목) — `cs` "CS 커리큘럼" · `history` "변천사" · `playground` "Playground" · `languages` "언어"(답의 묶음 차례 · 같은 갈래의 묶음은 한 갈래 제목 아래 · 갈래마다 하나). 갈래와 경로 id 의 뿌리는 다를 수 있다 — `languages` 갈래의 묶음 안에 `playground/<갈래>` 경로가 선다. 그 안에 묶음의 제목(답의 `title` — 제목 요소 · 갈래에 묶음이 하나이고 제목이 갈래의 제목과 같으면 다시 그리지 않는다)과 경로의 줄(조각 1 의 꼴 그대로). "필요할 때 당겨 읽는 도구 트랙"은 `section === "cs"` 이고 `parallel` 인 묶음에만. `section` 이 없는 답(옛 backend)은 모두 `cs`.
- **쪽 `/learn/<경로 id>`**: `kind === "reading"` 이면 `completed` "읽음" · `not_started` "읽기 전" / `kind === "quiz"`(또는 없음)이면 조각 1 의 글자 그대로.
- **경로 줄의 일반화**: 주제 경로의 앞 두 마디가 경로 id(`cs/<영역>` · `history/<주제>` · `playground/<갈래>` · `languages/<언어>`). history 의 편 화면(단일 글의 분할 리더)과 playground · languages 의 주제 화면에 조각 1 과 같은 `nav`("학습 경로"). 서버의 조회는 쿠키 없이 · 조회 실패 · 경로 밖이면 없다.
- **"다 읽음"**(history 의 편 · 질문 글이 없는 언어의 글 — 경로의 `reading` 주제일 때만): 분할 리더의 왼쪽(처음) 창의 글 끝에 `button`(이름 "다 읽음" · `aria-pressed`). 처음 상태는 **브라우저가** 부른 `/api/learning/path?id=<경로 id>` 의 그 주제의 `state`(서버 렌더는 눌리지 않은 모습). 누르면 `POST /api/learning/reading` 본문 `{"topic","read":true}`(`content-type: application/json`) → 200 이면 `aria-pressed="true"` 와 링크 "다음 편: <이름>"(→ `/wiki/<다음 주제>` — 마지막 편이면 "경로를 다 읽었습니다"와 링크 "경로 보기"). 다시 누르면 `read:false`. 요청하는 동안 `disabled`. 실패(4xx · 5xx · 닿지 못함)면 상태를 되돌리고 `role="status"` "기록하지 못했습니다. 다시 눌러 주세요." · 429 면 "잠시 뒤 다시 눌러 주세요." 저장하면(200) 머리띠가 `/api/learning/history` 를 다시 부른다. 오른쪽 창 · 퀴즈 주제(cs · playground · languages)의 화면 · 경로 조회 실패 · 경로의 목록에 없는 글에는 없다.
- **머리띠**: 막대의 높이 = 그날의 `answered + read`(`read` 가 없으면 0). 모달의 기록 탭 줄에 읽음이 있으면 "읽음 N편"("1문제 · 1 맞음 · 읽음 3편" · 시도 0 이면 "읽음 2편" — "0문제"를 쓰지 않는다). "끝냄: …" 줄은 그대로.
- **푸터의 "내 기록 지우기"**: 수를 묻는 답의 `reading_marks` 를 확인 문구에 — "퀴즈 기록 3개와 읽음 기록 2개를 지웁니다." · 0 인 쪽은 뺀다 · 시도 0 이고 읽음만 있어도 확인으로 간다. `reading_marks` 가 없는 답은 지금과 같다.
- **꼴**: 더해진 칸(`section` · `kind` · `read` · `reading_marks`)이 있어도 지금의 검증이 답을 버리지 않는다(배포의 차례 — 잠금). `kind` 가 있으면 `quiz` | `reading` 만 · `read` 가 있으면 0 이상의 정수.

### 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/app/api/learning/readingRoute.test.ts` | 중계의 경로 · 본문 · 머리글 · Set-Cookie · 봉투 · no-store · 503 · POST 하나 | 빨강(route 없음 — 파일 전체 13) |
| `src/features/learning/lib/learningShapesReading.test.ts` | 더해진 칸의 잠금 · `kind` · `read` 의 꼴 | 빨강 8 · 초록 6(잠금 4 · 받는 값 2) |
| `src/app/learn/learnSections.test.tsx` | `/learn` 의 갈래 · 묶음 제목 · 도구 트랙 문구 · 옛 답 | 빨강 5 · 초록 3(잠금 1 · 지금도 맞는 것 2) |
| `src/app/learn/learnLanguages.test.tsx` | 언어 묶음 안의 경로 둘 · 하나 · 없음 · 갈래의 차례 · 모르는 갈래 · `/learn/languages/<언어>` | 빨강 4 · 초록 6(지금 동작의 잠금) |
| `src/features/learning/lib/learningPathIdOfTopic.test.ts` | 주제의 경로 id — 네 뿌리의 앞 두 마디 · 그 밖은 null | 빨강 4 · 초록 11(다른 뿌리 · 거절의 잠금) |
| `src/app/learn/[...path]/learnReadingPath.test.tsx` | 경로 쪽의 "읽음" · "읽기 전" · 퀴즈 주제는 그대로 | 빨강 2 · 초록 3 |
| `src/app/wiki/[...slug]/readingTopicPage.test.tsx` | history · playground 의 경로 줄 · "다 읽음"(자리 · 처음 상태 · 누르기 · 실패 · 머리띠 다시 부름) | 빨강 21 · 초록 3(없어야 하는 때) |
| `src/shared/ui/HeaderLearningReading.test.tsx` | 막대 높이 · 모달의 "읽음 N편" | 빨강 6 · 초록 4(잠금 · 옛 답) |
| `src/shared/ui/SiteFooterReading.test.tsx` | 확인 문구의 읽음 기록 · 읽음만 있어도 지우기 | 빨강 3 · 초록 4(잠금 · 옛 답) |

- wiki 쪽의 가짜는 `fakeFrontRoutes`(메서드 · 본문을 적는다) 하나로 서버의 호출(`BACKEND_URL` 출처)과 브라우저의 호출(`TEST_FRONT_ORIGIN` 출처)을 함께 받고 **출처로 가른다** — 서버의 경로 조회는 방문자의 상태가 없는 답(`not_started`), 브라우저의 조회는 그 방문자의 답. "처음 상태는 브라우저의 답"을 이 차이로 본다.
- 쪽은 `render(await WikiPage({ params }))` · `next/headers` 흉내(조각 1 과 같다). 왼쪽 창 · 오른쪽 창은 DOM 의 차례로 본다(왼쪽 글의 마지막 링크 → 단추 → 오른쪽 글의 제목).

## 돌리는 법
`docker build --target test -t learning-path-test:f .` (안에서 `npm test` = `vitest run`).

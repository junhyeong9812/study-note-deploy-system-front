# 학습 경로(로드맵)의 화면 — front 의 테스트 (⑩ S4 조각 1 · T2)

정본: 명세 `docs/cross-cutting/plans/2026-12-06/learning-path/requirement-spec.md`(study-note) 0절 "기본으로 정한 것(조각 1)"의 화면 줄 · 2절 표의 front 줄 · 9절 "T1 의 계약"(backend 응답의 꼴 — 가짜 backend 는 이 꼴 그대로).

## 지키는 계약
- **중계**: front `GET /api/learning/paths` · `GET /api/learning/path?id=`(`src/app/api/learning/{paths,path}/route.ts`)는 backend 의 같은 경로로 넘긴다 — 질의 그대로 · `cookie` · 들어온 추적의 ID · `X-Caller-Service: front` 만 · 상태 코드와 봉투 그대로(404 `not_found` · 422 `invalid_request`) · 모든 응답에 `cache-control: private, no-store` · 닿지 못하면 503 `backend_unreachable`. 열린 메서드는 GET 하나.
- **쪽 `/learn`**(`src/app/learn/page.tsx`): 서버가 backend `/api/learning/paths` 를 `study_visitor` 쿠키 · 들어온 추적의 ID 와 함께 부른다(쿠키가 없으면 싣지 않고 쪽은 선다).
  - 제목 h1 "학습 경로". 묶음마다 `section`(접근 이름 = 묶음의 title, backend 의 차례). Part 0(병행)에만 "필요할 때 당겨 읽는 도구 트랙".
  - 경로의 카드: 이름 h3 · 이름은 `/learn/<경로 id>` 링크 · "N 가운데 M"(N = `topics_total` · M = `topics_completed`) · `role="progressbar"`(`aria-valuenow` = M · `aria-valuemax` = N · `aria-label` "<이름> 진행") · 링크 "다음: <주제 이름>"(→ `/wiki/<topic>`) 또는 "모두 끝냄"(다음 링크 없음).
  - 맨 위(첫 묶음보다 앞) 링크 "이어서 공부: <주제 이름>"(→ `/wiki/<resume.topic>`). `resume` 이 null 이면 "처음부터 시작: <Part 1 첫 경로의 next_topic 이름>"(Part 0 이 아니다).
  - `progress` unavailable → `role="status"` "진행 기록을 읽지 못했습니다 — 경로만 보입니다."(카드는 그대로) · none → "퀴즈에 답하면 여기에 진행이 쌓입니다." · loaded → 둘 다 없음.
- **쪽 `/learn/<경로 id>`**(`src/app/learn/[...path]/page.tsx`, params `{ path: string[] }`): backend `/api/learning/path?id=<조각을 / 로 이은 것>` 을 쿠키 · 추적의 ID 와 함께. 404 면 `notFound()`.
  - h1 = 경로 이름 · "N 가운데 M" · progressbar("<이름> 진행").
  - `ol` 의 줄(`li`)마다 주제 이름의 링크(→ `/wiki/<topic>` — **상태와 무관하게 늘 링크**) · 상태 글자: 끝냄 · "진행 중 (<questions_total> 가운데 <questions_correct> 맞음)" · 시작 전 · 퀴즈 없음.
  - `next_topic` 의 줄(`li`)에만 `aria-current="step"`(모두 끝났으면 없음).
- **홈**(`src/app/page.tsx`): 링크 "이어서 공부: <주제 이름>" · "학습 경로 전체 보기"(→ `/learn`)가 README 보다 앞. 경로를 가져오지 못하면(503 · 닿지 못함) 둘 다 없고 README · 사이드바는 그대로.
- **머리띠**(`src/shared/ui/Header.tsx`): `/learn` 으로 가는 "학습 경로" 링크 하나.
- **cs 주제 화면**(`/wiki/<cs 주제>`): 경로에 속한 주제면 제목(h1) 뒤에 `nav`(이름 "학습 경로") — "<경로 이름> 경로의 N 번째 (전체 M)"(N = 그 경로의 `topics` 에서의 차례 · M = 그 수) · 링크 "다음 주제: <이름>"(차례의 바로 다음 — 진행과 무관 · 마지막이면 없음) · 링크 "경로 보기"(→ `/learn/<경로 id>`). 옛 컬렉션 · playground · 경로의 목록에 없는 주제 · 경로 조회 실패(503 · 닿지 못함)면 nav 가 없고 정리 · 퀴즈는 그대로.

## 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/app/api/learning/learningRoutes.test.ts` | 중계 둘의 경로 · 머리글 · 봉투 · no-store · 503 · GET 하나 | 빨강(route 없음) |
| `src/app/learn/learnPage.test.tsx` | `/learn` 의 호출(쿠키 · 추적의 ID) · 묶음 · 카드 · 이어서 공부 · 안내 | 빨강(쪽 없음 — 파일 전체) |
| `src/app/learn/[...path]/learnPathPage.test.tsx` | 경로 쪽의 호출 · 404 · 진행 · 차례 목록 · 잠그지 않음 · `aria-current` | 빨강(쪽 없음 — 파일 전체) |
| `src/app/homeLearningPath.test.tsx` | 홈의 카드 | 빨강 1 · 초록 2(실패 때 카드 없음 — 지금 동작의 잠금) |
| `src/shared/ui/HeaderLearningPath.test.tsx` | 머리띠의 링크 | 빨강 |
| `src/app/wiki/[...slug]/learningPathLine.test.tsx` | cs 주제 화면의 경로 줄 | 빨강 3 · 초록 5(줄이 없는 때 — 지금 동작의 잠금) |

- 가짜 backend: `src/shared/api/fakeLearningBackend.testing.ts` — fetch 하나를 갈아 끼워 서버의 호출(`BACKEND_URL` + 경로)과 브라우저의 호출(front 의 상대 주소)을 **경로 이름으로** 함께 받는다. 홈 · cs 주제 화면의 테스트는 경로를 서버가 부르든 브라우저가 부르든 통과한다(쪽 `/learn` · `/learn/<id>` 는 서버의 호출을 본다).
- 서버 컴포넌트는 `next/headers` 의 `headers()` · `cookies()` 를 흉내 낸 값으로 그린다(`render(await Page(props))`). `backendGet` 은 흉내 내지 않는다 — 쿠키를 싣는 길은 구현이 고른다.

## 돌리는 법
`docker build --target test -t learning-path-test:f .` (안에서 `npm test` = `vitest run`).

# 절 단위 학습 프로세스(조각 1 · S1) — front 의 테스트

정본: 명세 `docs/cross-cutting/plans/2026-12-07/section-study-process/requirement-spec.md`(study-note)의 "조각 1 의 계약" — front 와 backend 의 응답 꼴(`GET /api/doc/sections` · 채팅의 `section_id`) · 불변식(S1) 표의 front 줄.

## 지키는 계약

### 중계 `GET /api/doc/sections` (`src/app/api/doc/sections/route.ts`)
- GET 만 내보낸다. 기존 `GET /api/doc` 중계의 관례 그대로:
  - backend `${BACKEND_URL}/api/doc/sections` 에 `path` **하나만** 옮긴다(글자 그대로). `at` 은 옮기지 않는다 — `/api/doc` 중계가 옛 판을 열지 않는 것(H3)과 같다. 쪽(서버)이 `at` 을 쓸 일이 생기면 중계가 아니라 `backendGet` 으로.
  - 머리글은 `X-Request-Id`(들어온 값의 꼴이 맞으면 그대로 · 없거나 틀리면 새 값)와 `X-Caller-Service: front` 뿐 — 쿠키 · 브라우저만의 머리글 · 들어온 `X-Caller-Service` 는 넘기지 않는다.
  - backend 의 답(성공 · 거절 · 옛 backend 의 Spring 기본 404 몸)은 상태와 본문 그대로, backend 는 한 번만 부른다(주제 · 폴더의 대표 글을 다시 찾는 길은 없다).
  - 닿지 못하면 503 `{"success":false,"error":{"code":"backend_unreachable"}}`.

### 주제 화면(`page.tsx` → `CsTopicView`)
- 퀴즈 주제(cs · playground · languages)면 서버가 정리 글의 절을 받는다 — 테스트의 가짜는 `backendGet("/api/doc/sections?path=<정리 글>")` 과 fetch(`…/api/doc/sections`) 어느 쪽으로 불러도 같은 답을 준다. 지금의 `/api/doc` 은 그대로 불러도 된다(테스트가 세지 않는다).
- 받은 `sections` 가 꼴에 맞으면 절마다 `<section id="s-<id>">` 하나를 응답의 차례대로 정리 영역 안에 그린다. 절의 글은 지금의 마크다운 렌더(`ClientMarkdown` — 링크가 B 창을 여는 것 그대로).
- 꼴: `data.sections` 가 비지 않은 배열이고 모든 항목의 `id` · `title` · `markdown` 이 글자 · `level` 이 수 1 · 2 · 3. **하나라도 어긋나면 받지 못한 것**(404 · 503 · 봉투가 아님 · 빈 목록과 같게) — 지금처럼 `/api/doc` 의 글을 한 덩어리로 그리고 목차 · 단추 · `s-` section 이 없다. 쪽은 선다(퀴즈 · 채팅 그대로).
- 범위 밖 — `sections` 를 부르지 않는다: 단일 글의 분할 리더(`cs/gc-tuning` 같은 단일 기록 · history 의 편) · cs 가 아닌 묶음 주제 · 폴더의 README · B 창의 글.
- 절의 대상(채팅): "이 절에 질문" 을 누르면 그 절이 채팅의 대상 — 채팅 칸에 `대상: <절 제목>` 과 "대상 풀기" 단추, 입력 칸으로 초점. 그동안 `POST /api/chat` · `POST /api/chat/escalate` 의 본문 = `{ doc_path, question, section_id }`. 다른 절의 단추는 대상을 바꾸고, "대상 풀기" 뒤 · 대상이 없을 때 · 다른 주제로 옮긴 뒤는 본문에 `section_id` 칸이 없다(`{ doc_path, question }` — 지금과 같다). 대화 기록(`/api/chat/history?doc_path=`)은 그대로 글 하나에 하나.
- "정리 가리고 풀기" 는 목차 · 절 · 단추까지 정리 영역 전체를 가린다. B 창이 열린 동안은 지금처럼(접기 단추 disabled · 원래 칸 숨김).

## DOM 의 약속(테스트가 스스로 정한 것 — 구현이 이대로)
| 것 | 역할 · 이름 · 글 |
|---|---|
| 절 | `<section id="s-<id>">` — 정리 영역(`region` "정리") 안. intro 가 아닌 절은 `role="region"` 이고 접근 이름이 그 절의 `title`(예: `aria-labelledby` 로 머리 줄 · 또는 `aria-label`). intro 의 이름은 보지 않는다 |
| 절의 겹침 | 절의 section 은 다른 절의 section 안에 들지 않는다 — `###` 절도 부모 `##` 절과 나란히(이어 보면 지금 글과 같게) |
| 목차 | 정리 영역 안, 첫 절보다 앞의 `role="navigation"` 이름 "목차"(`<nav aria-label="목차">`) |
| 목차의 링크 | intro 가 아닌 절마다 `<a href="#s-<id>">` 글자 = 절의 `title`, 절의 차례대로. intro 는 목차에 없다 |
| 들여쓰기 | level 3 절의 링크의 `li` 는 부모 level 2 절의 `li` 안의 목록(`ul`/`ol`)에 있다. level 2 의 `li` 는 다른 `li` 안에 들지 않는다 |
| 목차 접기 | 목차(`nav`) 안의 `button`, 이름에 "목차" 가 든다, `aria-expanded`. 접으면 목차의 링크가 접근성 트리에 없다(`hidden` 등). 처음 상태는 **접힘**(서버의 HTML 부터 · 기억하지 않는다)이고 단추의 이름은 `목차 (<intro 가 아닌 절의 수>)` — 이 파일의 테스트는 처음 상태를 보지 않고(펼쳐 두고 본다) `sectionStudyReview.test.tsx` 가 본다 |
| 이 절에 질문 | intro 가 아닌 절마다 그 절 안의 `button`, 이름 정확히 `이 절에 질문: <title>`(글자가 보이지 않으면 `aria-label`) |
| 채팅의 대상 | 영역 "문서에게 질문" 의 글에 `대상: <title>` 이 든다(제목은 글자로 — HTML 이어도 요소를 만들지 않는다). 대상이 없으면 그 영역의 글에 `대상:` 이 없다 |
| 대상 풀기 | 영역 "문서에게 질문" 안의 `button`, 이름 정확히 "대상 풀기"(글자가 ✕ 면 `aria-label`). 대상이 없으면 없다 |
| 초점 | "이 절에 질문" 을 누른 뒤 영역 "문서에게 질문" 의 `textbox` |

- 제목은 어디서든(목차 · 단추의 이름 · 채팅의 머리) 글자로 그린다 — `dangerouslySetInnerHTML` · rehype-raw 를 쓰지 않는다.

## 가짜가 주는 꼴
- `sectionStudy.test.tsx` 의 `PROCESS_SECTIONS` — `cs/os/process/2-summary.md` 의 절 여섯: `intro`(level 1 · `# ` 제목과 머리말) · `a1b2c3d4` "해결하는 문제"(2) · `b2c3d4e5` "프로세스의 상태"(2) · `c3d4e5f6` "준비 상태"(3 · 코드 울타리 안에 `## ` 줄) · `d4e5f6a7` "실행 상태"(3 · 표) · `e5f6a7b8` "관련 주제"(2 · `../thread/` 링크). `/api/doc` 의 글 = 절들의 `markdown` 을 이은 것.
- `cs/os/thread/2-summary.md` — `intro` · `f6a7b8c9` "스레드란".
- 성공 = `{success:true, data:{path, at, sections}}` · 옛 backend = 404 Spring 몸(`backendGet` 으로는 `BackendError("invalid_envelope", 404)`) · 닿지 못함 = 503 `backend_unreachable`.
- 채팅: `/api/chat` 은 SSE(token "절을 보고 한 답" · done) · `/api/chat/escalate` 는 `{answer, truncated:false}` · `/api/owner` 는 테스트마다.

## 테스트
| 파일 | 내용 | 지금 구현(8d7da61) |
|---|---|---|
| `src/app/api/doc/sections/docSectionsRelay.test.ts` (새) | 중계 17 | **빨강** — `./route` 가 없다(테스트마다 `Cannot find module`) |
| `src/app/wiki/[...slug]/sectionStudy.test.tsx` (새) | 절로 그리기 8 · 목차 6 · 이 절에 질문 · 대상 9(대상이 없는 본문 · 주제를 옮김 포함) · HTML 제목 1 · 가리기 · B 창 2 | **빨강** 26 — 절을 부르지 않는다(모두 "절이 보일 때까지" 의 기다림에서) |
| 〃 | 받지 못하면 한 덩어리 5 · 꼴의 검사 10 · 범위 밖 4 | 초록 19(지금 동작의 잠금 — 구현 뒤에도 지켜야 하는 것) |
| `src/app/wiki/[...slug]/sectionStudyReview.test.tsx` (리뷰 반영) | 목차의 처음(접힘 · 서버 HTML · 절의 수) · 첫 `##` 앞의 `###` · 누른 자리를 잃지 않음(preventScroll · 알림 · "질문 칸으로 가기") · 초점(같은 절 · 글이 있는 입력 칸 · 대상 풀기 · 답을 받는 중 · B 창) · 주소의 조각 `#s-…` · 원문을 두 번 싣지 않음 · 실습 자리의 key 17 | — |
| `src/features/quiz/lib/summarySections.test.ts` (리뷰 반영) | 꼴의 검사(겹치는 id · 빈 id · 빈 제목 · intro 의 자리) · 절 조회의 기한 1,500ms 와 조용한 not_found · 단추의 대비 4.5:1 · 높이 24px 12 | — |

## 돌리는 법
`export PATH=$HOME/.nvm/versions/node/v20.19.6/bin:$PATH && npx vitest run`

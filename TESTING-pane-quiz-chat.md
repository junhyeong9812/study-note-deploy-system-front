# 분할 창 안의 질문 · 채팅 — front 의 테스트 (T2)

정본: 명세 `docs/cross-cutting/plans/2026-12-06/pane-quiz-chat-layout/requirement-spec.md`(study-note) 0절 · 2절의 front 줄. cs 주제 페이지(T3)는 아래 "cs 주제 페이지 (T3)" 절.

## 지키는 계약
- 창이 하나일 때(링크를 열지 않음)는 지금과 같다 — 창 안에 탭 · 퀴즈 · 채팅이 없다.
- 링크로 B 글을 열면 맨 위(오른쪽) 창 안, 글 아래에 `role="tablist"`(이름 "질문과 채팅") · 탭 "질문" · "채팅"(`role="tab"` · `aria-selected`) · 고른 탭의 내용 `role="tabpanel"`. 왼쪽 창 · 불러오는 동안 · 오류일 때는 없다.
- 퀴즈가 되는 글 = 실제 글의 경로가 `cs/` · `playground/` · `languages/` 로 시작하고 파일 이름이 `1-question.md` · `2-summary.md` — 주제 값은 부모 폴더의 경로(`quizTopicOfDocPath`).
- 질문 탭: `role="group"`(이름 "퀴즈를 풀 글") 안에 퀴즈가 되는 글마다 단추(글자 = 주제 폴더 이름 · `aria-pressed`), 차례는 A 다음 B. 처음 눌린 쪽은 B(B 가 안 되면 A). 고른 주제로 `/api/quiz/questions?topic=<주제>`.
- 둘 다 퀴즈가 안 되면 "채팅" 탭만 있고 열려 있다. 퀴즈가 되는 글이 있으면 처음 열린 탭은 "질문".
- 채팅 탭: `POST /api/chat` · `POST /api/chat/escalate` 의 본문 = `{ doc_path: B, companion_doc_path: A, question }` · 기록 = `/api/chat/history?doc_path=B`. 함께 보는 글을 주지 않은 채팅은 본문에 `companion_doc_path` 칸이 없다.
- 분할 중에는 `aside#layout-chat` 안에 채팅이 없다 · Ctrl+/ 도 열지 않는다. 창을 닫으면(✕ · Esc) 그 열의 채팅이 A 글로 돌아온다.
- 창이 셋 이상이면 보이는 두 창(왼쪽 = A · 오른쪽 = B) 기준.

## 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/features/quiz/lib/quizTopicOfDocPath.test.ts` | 퀴즈가 되는 글의 주제 값 · 안 되는 글은 null | 빨강(함수 없음) |
| `src/features/wiki/ui/PaneReaderQuizChat.test.tsx` | 탭의 자리 · 질문 탭의 단추와 퀴즈 요청 · 채팅 탭의 요청 본문 · 창 셋 | 빨강(창 하나 · 오류 둘은 초록) |
| `src/features/wiki/ui/PaneReaderLayoutChat.test.tsx` | 분할 중의 오른쪽 채팅 열 · 닫으면 돌아옴 | 빨강(창 하나일 때 하나는 초록) |
| `src/features/chat/ui/ChatPanelCompanion.test.tsx` | 함께 보는 글이 없는 채팅의 본문은 지금과 같다 | 초록(지금 동작의 잠금) |

## cs 주제 페이지 (T3)

### 지키는 계약
- 링크를 열지 않으면 지금과 같다(기존 `CsTopicView.test.tsx` · `page.test.tsx` 가 그대로 통과 · 채팅은 `LayoutShell` 에 넘기지 않는다).
- 정리 글 안의 내부 링크(`/wiki/…` 로 풀리는 것)를 그냥 누르면 click 의 기본 동작(쪽 이동)을 막고 `/api/doc?path=<경로>.md` 로 글을 부른다. 답의 `data.path` 가 실제 글.
- 오른쪽 칸 자리의 B 창 = 머리 줄(실제 글의 경로에서 `.md` 를 뗀 글자 · 닫기 단추 "닫기 (ESC)") → 글 → `role="tablist"`("질문과 채팅"). 정리 글은 그대로 보이고 창은 정리 영역 밖이다.
- Ctrl · Meta · Shift 를 누른 채 누르면 기본 동작(창을 열지 않음). `#` 앵커는 지금처럼. 정리 글의 외부 링크는 창을 열지 않고 분할 리더와 같이 새 탭으로 연다(`target="_blank" rel="noreferrer"` — 사용자 결정 12-06).
- 창이 열린 동안 오른쪽 칸의 원래 내용(영역 "퀴즈" · 실습 · "문서에게 질문")은 접근성 트리에 없다. 원래 칸은 숨겨 살려 둔다 — 닫은 뒤 원래 퀴즈에 쓰던 답이 그대로이고 `/api/quiz/questions?topic=<이 페이지의 주제>` 를 다시 부르지 않는다.
- 질문 탭: `group` "퀴즈를 풀 글" 의 단추는 이 페이지의 주제(정리 글의 부모 폴더) → B 차례, 처음 눌린 쪽은 B(퀴즈가 안 되는 글이면 이 페이지의 주제 하나). 질문 탭은 늘 있다.
- 채팅 탭: `POST /api/chat` 의 본문 = `{ doc_path: B 의 실제 글, companion_doc_path: 이 페이지의 정리 글, question }`.
- 닫기: ✕ · Esc → 창이 DOM 에서 사라지고(숨김으로 남기지 않는다) 원래 칸이 돌아온다. 창 안의 글의 링크는 그 창의 글을 바꾼다 — 창 · 닫기 단추 · 탭 목록은 늘 하나.
- 불러오는 중 "불러오는 중…" · 실패 "문서를 열 수 없습니다 (<코드>)." + "다시 시도"(글을 다시 부른다) · "페이지에서 열기"(`/wiki/<경로>`) — 그때는 탭이 없다.
- 창이 열린 동안 "정리 가리고 풀기" 단추는 `disabled`, 닫으면 다시 누를 수 있다.
- 창이 화면 밖(머리띠 위 · 화면 높이의 60% 아래)에 열리면 창으로 스크롤한다(`scrollIntoView({ block: "start" })`), 화면 안이면 그대로. 열리면 포커스는 닫기 단추, 닫으면(✕ · Esc) 창을 연 정리 글의 링크로 — 창 안의 링크로 글을 바꿔도 처음 연 링크.
- Esc 는 한글 조합 중(`isComposing`)이거나 드로어가 열려 있으면 창을 닫지 않는다(분할 리더도 조합 중의 Esc 는 같다).
- 가져온 글의 실제 경로가 이 페이지의 정리 글이면 창을 닫는다(같은 글 · 채팅 칸이 둘이 되지 않게).
- 이미 받은 다른 글로 바꾸면 탭은 처음 상태(질문 탭 · B 선택), 닫고 다시 열면 글을 다시 부르지 않는다.

### 테스트
| 파일 | 지키는 것 | 기능 전 |
|---|---|---|
| `src/features/quiz/ui/CsTopicViewPane.test.tsx` | 위 계약 전부 — `CsTopicView` 를 지금의 props(`summary={{ path, markdown }}` · `quiz={<QuizPanel topic=… />}` · `practice` 는 이름 붙은 영역)로 그려 역할 · 이름 · 글자 · 보낸 요청 · click 의 `defaultPrevented` 만 본다 | 빨강 14 · 초록 3(링크를 열지 않음 · 보조 키 · 외부와 앵커 — 지금 동작의 잠금) |
| `src/features/quiz/ui/CsTopicViewPaneFocus.test.tsx` | 리뷰 반영 — 화면 밖이면 스크롤 · 포커스(열기 · 닫기) · 조합 중 · 드로어의 Esc · 정리 글 자신 · 외부 링크의 새 탭 · 받은 글로 바꾸면 탭 처음 · 다시 열면 부르지 않음 | 빨강 7 · 초록 5(화면 안 · 드로어 · 외부 링크 · 탭 처음 · 다시 부르지 않음 — 이미 된 동작의 잠금) |
| `src/features/wiki/ui/PaneReaderEscape.test.tsx` | 분할 리더 — 한글 조합 중의 Esc 는 창을 닫지 않는다 | 빨강 |

## 돌리는 법
`npx vitest run`(또는 `docker build --target test .`).

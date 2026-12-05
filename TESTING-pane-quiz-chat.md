# 분할 창 안의 질문 · 채팅 — front 의 테스트 (T2)

정본: 명세 `docs/cross-cutting/plans/2026-12-06/pane-quiz-chat-layout/requirement-spec.md`(study-note) 0절 · 2절의 front 줄. cs 주제 페이지(T3)는 이 문서의 범위가 아니다.

## 지키는 계약
- 창이 하나일 때(링크를 열지 않음)는 지금과 같다 — 창 안에 탭 · 퀴즈 · 채팅이 없다.
- 링크로 B 글을 열면 맨 위(오른쪽) 창 안, 글 아래에 `role="tablist"`(이름 "질문과 채팅") · 탭 "질문" · "채팅"(`role="tab"` · `aria-selected`) · 고른 탭의 내용 `role="tabpanel"`. 왼쪽 창 · 불러오는 동안 · 오류일 때는 없다.
- 퀴즈가 되는 글 = 실제 글의 경로가 `cs/` · `playground/` 로 시작하고 파일 이름이 `1-question.md` · `2-summary.md` — 주제 값은 부모 폴더의 경로(`quizTopicOfDocPath`).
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

## 돌리는 법
`npx vitest run`(또는 `docker build --target test .`).

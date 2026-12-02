# 퀴즈 진입이 playground/ 주제에도 보인다 — 테스트

## 지키는 계약
- `playground/` 아래의 주제 화면에도 `cs/` 주제와 같은 조건(주제 · 질문 · 정리 · 정답 묶음)으로 퀴즈 진입(퀴즈 영역 · 그 주제 값의 질문 목록 요청)이 보이고, 화면은 정리 문서만 가져온다.
- `cs/` 주제의 화면 · 퀴즈는 그대로. `playground` 폴더 · `playground/cse` 폴더 · `playgroundx/…` · `Playground/…` · 다른 폴더의 묶음에는 퀴즈가 없다.
- 지금 가두는 곳: `src/features/quiz/lib/csTopic.ts:6`(`node.path.startsWith("cs/")`) — `quizTopicOf`(위키 화면의 퀴즈 진입, `src/app/wiki/[...slug]/page.tsx:84`)와 `documentsToLoad`(`src/features/wiki/lib/subjectDocuments.ts:8`)가 이 판정을 쓴다.

## 테스트
| 파일 | 테스트 | 지금 구현 |
|---|---|---|
| `src/features/quiz/lib/playgroundQuizTopic.test.ts` | playground 묶음(조각 넷 · 셋)은 퀴즈의 주제 | **빨강**(null) |
| 〃 | playground 주제는 정리 문서만 가져온다 | **빨강**(셋을 가져온다) |
| 〃 | cs 그대로 · playground 폴더 · 단일 문서 · 닮은 경로 아님 · playgroundx 는 셋을 가져온다 | 초록 |
| `src/app/wiki/[...slug]/playgroundQuiz.test.tsx` | playground 주제 화면(×2)에 퀴즈 영역 · 그 주제 값의 질문 목록 요청 | **빨강**(퀴즈 영역 없음) |
| 〃 | playground 주제 화면은 정리 문서만 · DOM 에 질문 · 정답 글 없음 | **빨강**(셋을 가져온다) |
| 〃 | cs 주제 화면의 퀴즈 그대로 · 퀴즈의 주제가 아닌 화면(×3) | 초록 |

`csTopic.ts` 의 이름을 바꾸면 `playgroundQuizTopic.test.ts` 의 import 만 따라 바꾼다(검증하는 것은 `quizTopicOf` · `documentsToLoad` 의 동작).

## 돌리는 법
`docker build --target test -t quiz-playground-test:f .` (안에서 `npm test` = `vitest run`).

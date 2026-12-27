# GitHub 로그인 — front 의 테스트

정본: 설계 `docs/cross-cutting/plans/2026-12-06/learning-path/t7-login-design.md`(study-note)의 1.3(불변식) · 3.9 · 5.2 · 5.3 · 6절, 그리고 `README.md` 의 "GitHub 로그인". 판정 · 합치기 · 세션은 backend 의 테스트가 지킨다.

## 무엇을 어느 테스트가 지키나

| 지키는 것 | 테스트 |
|---|---|
| 돌아갈 경로는 이 사이트의 상대 경로만(I11) — 함수 | `src/shared/lib/returnPath.test.ts` · `returnPathHostile.test.ts` |
| 같은 표를 라우트에 — 콜백의 답으로 온 값과, 시작에서 콜백까지 한 바퀴 돈 값(검사하지 않는 가짜 backend)의 `Location` 이 늘 이 사이트 | `src/app/api/account/accountRoutesHostile.test.ts` "돌아갈 경로가 라우트를 거친 끝" |
| 시작 — GitHub 의 authorize 주소로만 303 · `Sec-Fetch-Site` · 로그인 쿠키를 그대로 · 쓸 수 없는 답이면 결과 쪽 | `accountRoutes.test.ts` · `accountRoutesHostile.test.ts` 의 "로그인의 시작" |
| 콜백 — `code` · `state` · `error` 만 backend 로 · 쿠키의 속성 그대로 · 낱말 열셋과 `unknown` · 30초 기한에 끊김(I20) · 방문자 주소 | 두 파일의 "GitHub 에서 돌아온 뒤" |
| `private, no-store` 와 콜백의 `no-referrer`(I15) — 성공 · 실패 · 거절 모두 | 두 파일의 라우트마다 |
| me — 기능 꺼짐 · 로그인 전 · 뒤 · 옛 backend 의 404 와 500 `NoResourceFoundException`(라우트는 답을 그대로 옮긴다) · 503 · 닿지 못함 | 두 파일의 "로그인 상태" |
| logout — POST 하나 · `cross-site` · `same-site` 는 403 · 쿠키의 만료를 그대로 · 세션이 없었으면 쿠키를 건드리지 않음 | 두 파일의 "로그아웃" |
| `code` · `state` · 쿠키 값이 로그 · 콘솔 · 응답의 몸 · `Location` 에 없다(I8) | `accountRoutesHostile.test.ts` "비밀이 새지 않는다" |
| 기능이 꺼졌으면(옛 backend 의 404 와 500 `NoResourceFoundException` 포함) 머리띠 · "나" 탭 · 푸터 · 지우기의 확인이 로그인이 없던 때와 글자까지 같다(I2 — 뒤에 더한 푸터의 안내 쪽 링크만 빼고) | `src/shared/ui/accountScreens.test.tsx` 의 첫 묶음 — 견주는 글은 `beforeLoginDom.testing.ts` |
| 상태를 모르면 머리띠는 전과 같고 "나" 탭과 푸터는 로그인했는지를 단정하지 않는다 — 다른 500 도 모름이다 | `accountScreens.test.tsx` 의 첫 묶음 · `HeaderAccount.test.tsx` |
| 로그인했으면 공부 기록이 없거나 조회가 실패해도 이름과 로그아웃이 있다(좁은 화면에서 감추는 세션 표시의 클래스가 없다 · 화살표는 있는 탭만) | `accountWithoutRecords.test.tsx` |
| 머리띠와 푸터가 같은 상태를 읽는다 — 지운 뒤 · 다른 탭에서 로그인한 뒤 함께 바뀌고, 다시 마운트되면 마지막 상태를 쓰고, 늦은 답이 새 답을 덮지 않고, 답이 오기 전에는 "확인하는 중" | `HeaderAccount.test.tsx` "머리띠와 푸터는 같은 상태를 읽는다" |
| 로그인 전 · 뒤의 "나" 탭 · 로그아웃의 성공과 실패 | `accountScreens.test.tsx` · `HeaderAccount.test.tsx` |
| 푸터의 보관 문구 — 로그인했을 때는 계정의 보관과 저장하는 계정 정보, 모를 때는 둘 다 맞는 말 | `HeaderAccount.test.tsx` "푸터의 고지" · 익명의 글자는 `accountScreens.test.tsx` |
| "내 기록 지우기" — 누를 때 상태를 묻고, 익명 · 계정의 문구가 다르고, 모르면 지우기를 내밀지 않는다. "모두 지우기"를 누를 때 상태가 바뀌었으면 지우지 않고 다시 묻는다 | `HeaderAccount.test.tsx` · `accountScreens.test.tsx` 의 마지막 묶음 |
| 결과 쪽 — 낱말마다 고정 문구 · 주소의 글자를 그리지 않음 · 나가는 링크 셋 · `pending` 만 돌아가기가 앞 | `src/app/account/login-result/loginResultPage.test.tsx` |
| 푸터의 안내 쪽 링크 — 로그인 상태와 무관하게 늘 | `src/shared/ui/SiteFooter.test.tsx` "푸터 — 고지" |
| 가입 신청의 문구 — `applications_open` 이 참일 때만, 아니면(칸이 없음 포함) 전과 같은 글 | `src/shared/ui/accountMembership.test.tsx` "로그인 전의 '나' 탭" |
| 탈퇴 — 두 걸음 · 한 번만 보냄 · 확인에 보인 이름을 실음 · 계정이 바뀌었으면(409 포함) 지우지 않음 · 지웠는지 모르면 못 지웠다고 하지 않고 쥔 기록을 버림 · 보내는 동안 떠날 수 없음 · 기한 | `accountMembership.test.tsx` · `signupScreens.test.tsx` 의 "탈퇴" |
| 탈퇴의 중계 — `cross-site` · `same-site` 는 403 · 몸과 쿠키의 만료를 그대로 | `src/app/api/account/withdraw/withdrawRoute.test.ts` |
| 저장하는 정보의 안내 — 저장하는 것 · 답이 가는 곳 · 지우는 법 · 청할 길 | `src/app/account/data-notice/dataNoticePage.test.tsx` · `dataNoticeFacts.test.tsx` |
| 깃 저장의 중계 — POST 넷의 `cross-site` · `same-site` 는 403 · 몸과 쿠키를 그대로 · 기한 | `src/app/api/account/git-record/gitRecordRoutes.test.ts` |
| 깃 저장의 쪽 — 상태마다의 글 · 공개 저장소의 확인 · 답을 받지 못한 일 · 저장 중의 되묻기 · 주소의 질의와 GitHub 이 아닌 주소를 쓰지 않음 | `src/features/git-record/ui/gitRecordView.test.tsx` |
| "나" 탭의 깃 저장 — 켜졌을 때의 링크와 한 줄 · 로그인하지 않았으면 묻지 않음 | `accountMembership.test.tsx` "'나' 탭의 깃 저장" |

- 경로의 표는 `src/shared/lib/returnPath.testing.ts` 한 곳에 있다 — 새 꼴은 여기에 더하면 함수와 라우트가 함께 본다.
- `beforeLoginDom.testing.ts` 는 로그인이 없던 main(`6464ab6`)을 같은 가짜 답으로 그려 받은 글이다. 로그인과 상관없이 그 화면을 고치면 함께 고친다. 꺼진 화면의 "나" 탭에는 전부터 있던 "로그인은 준비 중입니다"가 그대로 있다.
- backend 의 리다이렉트와 끊긴 연결은 루프백의 진짜 HTTP 서버로 본다(갈아 끼운 fetch 는 리다이렉트를 따르지 않아 보이지 않는다).

## 테스트가 보지 않는 것

- 실제 GitHub — 허락 화면 · code 교환 · 등록한 콜백 주소와의 일치.
- 엣지 — 접근 로그에 질의(`code` · `state`)가 남는지, 응답을 캐시하는지, `X-Forwarded-For` 를 제대로 적는지.
- 브라우저의 쿠키 — `__Host-` 접두사의 조건 · `SameSite=Lax` 로 돌아올 때 실리는지 · 만료가 실제로 지우는지. 여기서는 `Set-Cookie` 줄이 그대로 가는지만 본다.
- 브라우저가 `Sec-Fetch-Site` 를 실제로 어떤 값으로 붙이는지 · 303 뒤의 이동.
- 좁은 화면에서 로그인 링크를 감추는 것(CSS) · 넘침.
- 공용 중계(`backendRelay.ts`)가 던져진 오류의 글을 로그에 적는 것 — 연결의 거절과 끊김에서는 비밀이 들지 않음을 보지만, 오류의 글 자체에 값이 든 때는 콜백에서만 본다.

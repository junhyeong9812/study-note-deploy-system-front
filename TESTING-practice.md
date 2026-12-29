# 실습 화면(⑭ P4) — 테스트가 정한 것

명세 ⑭ §24(P4 의 계약) · §25(P5 의 화면 — 결과를 테스트 파일별로 묶기 · 모범 답안과 나란히)를 테스트로 옮기며 정한 자리 · 이름 · 꼴 · 글자. 구현은 이 문서와 테스트를 따른다. 테스트는 레이아웃 · 색 · 클래스 이름을 보지 않는다 — 역할(role) · 접근성 이름 · 글자 · 동작 · 보낸 요청 · 저장된 값만 본다. 여기 적힌 글자는 테스트가 그대로 찾는다(바꾸려면 테스트와 함께).

## 1. 자리와 공개 이름

| 파일 | 내보내는 것 |
|---|---|
| `src/features/practice/lib/practiceContract.ts` | backend 응답의 꼴(칸 이름은 `PracticeController` 그대로): `PracticeFile` · `Verdict` · `VERDICTS` · `ProblemSummary` · `ProblemListData` · `ProblemData`(`tests?` 는 주인에게만) · `SolutionData` · `TestResult` · `SubmissionResultData` · `SubmissionSummary` · `SubmissionListData` · `SubmissionDetailData` · `SubmissionBody` · `PracticeApiResponse` · `PracticeApi` |
| `src/features/practice/lib/browserPracticeApi.ts` | `browserPracticeApi: PracticeApi` |
| `src/features/practice/lib/fileBundle.ts` | `BUNDLE_LIMITS` · `BundleRejection` · `BundleChange` · `pathProblem` · `createFile` · `writeFile` · `renamePath` · `deletePath` · `bundleRejectionText` |
| `src/features/practice/lib/draftStorage.ts` | `DRAFT_KEY_PREFIX` · `DRAFT_VERSION` · `StoredDraft` · `DraftNotice` · `DraftOpening` · `draftKeyOf` · `openDraft` · `saveDraft` · `clearDraft` · 여러 탭: `KEPT_KEY_PREFIX` · `isDraftKeyOf` · `TabDraft` · `TabDraftStep` · `TabDraftTake` · `DraftChoice` · `draftChoiceOf` · `openTabDraft` · `AskedDraft` · `askedDraftOf` · `syncTabDraft` · `keepTabDraft` · `takeStoredDraft` · `takeLeftover` · `dropLeftover` |
| `src/features/practice/lib/submissionFlow.ts` | `NotJudgedReason` · `SubmissionReading` · `SubmissionNotice` · `SubmissionState` · `SubmissionEffect` · `SubmissionEvent` · `SubmissionStep` · `startSubmission` · `readSubmissionResponse` · `submissionTransition` · `runSubmissionEffect` · `notJudgedText` |
| `src/features/practice/lib/practiceEnvelope.ts` | `successDataOf` · `errorCodeOf` — 응답의 봉투를 읽는다 |
| `src/features/practice/lib/practiceReview.ts` | `PracticeReview` · `ReviewLocation` · `readReview` · `readReviewLookup` · `readReviewReply` · `REVIEW_DISCONNECTED_NOTICE` |
| `src/features/practice/lib/practicePaths.ts` | `practiceHrefOf` · `topicPathOf` |
| `src/features/practice/ui/CodeEditor.tsx` | `default CodeEditor` · `CodeEditorProps { label; value; onChange; readOnly; language }` |
| `src/features/practice/ui/loadCodeMirror.ts` | `loadCodeMirror(): Promise<…>` — CodeMirror 를 동적 import 하는 한 곳(돌려주는 꼴은 구현이 정한다) |
| `src/features/practice/ui/PracticeList.tsx` | `default PracticeList` · `PracticeListProps { topic }` |
| `src/features/practice/ui/PracticeWorkspace.tsx` | `default PracticeWorkspace` · `PracticeWorkspaceProps { problemPath }` |
| `src/features/practice/ui/SubmissionReview.tsx` | `default SubmissionReview` — 제출 하나에 대한 Claude 의 의견(8절) |
| `src/app/practice/[...path]/page.tsx` | `default PracticePage({ params: Promise<{ path: string[] }> })` — 조각마다 `decodeURIComponent` 하고 `/` 로 이어 사이트의 머리띠(`<Header />`) 아래에 `<PracticeWorkspace problemPath>` |
| `src/app/api/practice/{problems,problem,solution}/route.ts` | `GET` |
| `src/app/api/practice/submissions/route.ts` | `GET`(공통 중계) · `POST`(제출) |
| `src/app/api/practice/submissions/[id]/route.ts` | `GET(request, { params: Promise<{ id }> })` |
| `src/app/api/practice/submissions/[id]/review/route.ts` | `GET` · `POST` — 둘째 인자는 위와 같다 |
| `src/features/quiz/ui/CsTopicView.tsx` | props 에 `practice?: ReactNode` 하나를 더한다(퀴즈 영역 뒤 · 질문 칸 앞에 그대로 그린다 — 영역은 `PracticeList` 가 스스로 만든다). 선택 칸이라 기존 테스트의 그리기는 그대로다 |
| `src/app/wiki/[...slug]/page.tsx` | cs 주제에서 `practice={<PracticeList topic={quizTopic} />}` |

테스트 전용: `src/features/practice/lib/practiceFixtures.testing.ts`(가짜 값 · 가짜 front 경로 `practiceRoutes`).

## 2. 중계 라우트

- 읽기(problems · problem · solution · submissions GET)는 `relayToBackend(request, "/api/practice/<길>")` — 질의를 글자 그대로 붙인다.
- 한 건: 번호가 `^[0-9A-Za-z-]{1,64}$` 가 아니면 backend 를 부르지 않고 `relayRejection(422, "invalid_submission_id")`. 맞으면 `/api/practice/submissions/<번호>` 로 공통 중계.
- 제출(POST): 몸 **4MiB(4,194,304바이트)** · 기한 **100초**. 넘는 몸은 backend 를 부르지 않고 413 `request_body_too_large`(Content-Length 로도, 밝히지 않은 몸은 읽은 바이트로도). 나머지(쿠키와 content-type 만 · `X-Request-Id` · `X-Caller-Service: front` · `cache-control: private, no-store` · 상태와 몸 그대로 · 닿지 못하면 503 `backend_unreachable`)는 공통 중계와 같다. 공통 중계에 상한 · 기한을 고르는 선택 인자를 더해 쓰는 것이 가장 작다(테스트는 라우트로만 본다).
- 의견(`submissions/<번호>/review`): 번호의 꼴은 한 건과 같다. `GET` 은 공통 중계(10초), `POST` 는 기한 **70초**(backend 가 Claude 를 기다리는 55초보다 길게)이고 `sec-fetch-site` 가 `cross-site` · `same-site` 면 backend 를 부르지 않고 403 `cross_site_request`.
- 기한의 테스트는 가짜 타이머로 보고, `AbortSignal.timeout` 도 가짜 시계 위에서 돌게 갈아 끼운다 — `AbortSignal.timeout` 이든 `setTimeout` + `AbortController` 든 된다.
- 추적의 ID · 호출자 머리글의 경로 목록(`requestIdRoutes.test.ts` · `callerServiceRoutes.test.ts`)에 problem(GET) · submissions(POST) 두 줄을 더했다.

## 3. api(`browserPracticeApi`)

| 메서드 | 부르는 곳 |
|---|---|
| `loadProblems(topic)` | `GET /api/practice/problems?topic=<encodeURIComponent>` |
| `loadProblem(path)` · `loadSolution(path)` · `loadSubmissions(path)` | `GET /api/practice/{problem,solution,submissions}?path=<encodeURIComponent>` |
| `loadSubmission(id)` | `GET /api/practice/submissions/<encodeURIComponent(id)>` |
| `loadReview(id)` · `requestReview(id)` | `GET` · `POST`(몸 없음) `/api/practice/submissions/<encodeURIComponent(id)>/review` |
| `submit(body)` | `POST /api/practice/submissions` · `content-type: application/json` · 몸 `JSON.stringify(body)` |
| `checkOwner()` | `GET /api/owner` — 200 · `success: true` · `data.owner === true` 일 때만 true. 그 밖(거절 · 깨진 몸 · fetch 의 거절)은 false, 던지지 않는다 |

`checkOwner` 말고는 `{ status, body }`(JSON 이 아니면 `body: null`)를 돌려주고 2xx 가 아니어도 던지지 않는다. fetch 의 거절은 던진다. `credentials` 를 `omit` 으로 두지 않는다.

## 4. 파일 묶음(`fileBundle`)

- 묶음 = `PracticeFile[]`(일하던 파일만 — 테스트 파일은 따로 `tests` 로 받는다). **폴더는 파일 경로로만 있다**(빈 폴더 없음 — `단순화:`). 폴더의 이름 바꾸기 · 지우기는 그 아래 파일 전부(`pkg` 는 `pkg/…` 만 — `pkg2/` · `pkg.py` 는 아니다).
- 경로: 조각 `[A-Za-z0-9._-]+` · `.` 으로 시작하지 않음 · 빈 조각 없음(절대 경로 · `//` · 끝의 `/`) · 32단까지 → 아니면 `invalid_path`.
- 겹침(대소문자를 가리지 않는다 — backend `PracticePath.collides`): 같은 경로 `path_taken` · 파일과 폴더(`a` 와 `a/b`) `file_folder_conflict` · 테스트와 어떻게든 겹치면 `test_path`(같은 경로 · 대소문자만 다름 · 파일/폴더). 자기 자신과는 겹치지 않는다(대소문자만 바꾸는 이름 바꾸기는 된다).
- 상한(테스트 파일과 합쳐 센다 — backend `SubmissionFiles` 와 같은 눈): 200개 `too_many_files` · 하나 262,144바이트 `file_too_large` · 합 2,097,152바이트 `bundle_too_large` — UTF-8 바이트.
- 없는 경로(테스트 파일 포함)를 바꾸거나 지우려 하면 `not_found`.
- 어긴 조작은 받은 배열을 바꾸지 않고 `{ ok: false, reason }`. 되면 `{ ok: true, files }`(새 배열 — 차례는 구현이 정한다).
- `bundleRejectionText(reason)` — 까닭마다 다른 문구 · 코드명 없음 · 상한은 값을 말한다(`200` · `256KB` · `2MB`). 화면은 이 문구를 `role="alert"` 로 보인다.

## 5. 임시 저장(`draftStorage`)

- 열쇠 `practice.draft:<문제 경로>` · 값 `{"version":1,"contentSha":"<읽은 판>","files":[{"path","content"}]}`.
- `openDraft(storage, problem)` → `{ files, restored, notice }`: 없음 → 시작 코드 · `null` / 같은 판 → 저장된 것 · `restored: true` / 다른 판 → 저장된 것 그대로 · `"problem_changed"`(값은 지우지 않는다) / 깨짐(JSON 아님 · 꼴 · version · 경로 규칙 위반) → 그 열쇠를 지우고 시작 코드 · `"draft_discarded"` / 저장소가 없거나 읽기가 던짐 → 시작 코드 · `null`.
- `saveDraft` → 성공 true · 실패(없음 · 던짐) false — 던지지 않는다. `clearDraft` 는 던지지 않는다.
- 화면: **주인으로 확인된 뒤에만** 연다(그 전과 방문자는 시작 코드) · 바뀔 때마다 저장(늦춰 묶더라도 300ms 안) · 방문자는 저장하지 않는다.
- **여러 탭 — 모르고 덮지 않는다**(`PracticeWorkspaceTwoTabs.test.tsx`): 저장하기 직전에 저장된 글을 다시 읽는다. 이 탭이 마지막으로 읽었거나 쓴 글과 다르고 파일들도 이 탭의 것과 다르면(경로와 글로 견준다 — 차례는 보지 않는다) 충돌이고, 제 열쇠에 쓰지 않는다. 없어졌거나 깨진 것은 충돌이 아니다. 다른 탭의 저장은 `storage` 사건으로 쓰는 중이 아니어도 바로 알고, 뒤로 가기로 되살아난 화면은 `pageshow` 에 다시 본다.
  - 충돌한 동안 이 탭의 글은 `practice.draft-kept:<문제 경로>#<탭마다 다른 값>` 에 같은 꼴로 간다 — 알게 된 그때 한 번, 그 뒤는 늦춰서. 연 그대로 편집하지 않은 탭은 두지 않는다. 다른 탭이 지우면 곧바로 다시 둔다.
  - 고르기: `다른 탭의 코드 가져오기`(그때 저장된 가장 새 글로 통째로 · 이력도 새로. 그것이 없어졌거나 깨졌으면 이 탭의 글을 저장한다) · `이 탭의 코드로 저장`. 둘 다 `window.confirm` 뒤에만. 창이 떠 있던 사이 다른 탭이 쓴 글은 창 직후에 읽히지 않으므로(옛 글이 나온다) 250ms 뒤에 저장소와 이 탭의 글을 다시 보고 한다 — 창을 띄우기 전과 다른 글이 저장돼 있으면 `이 탭의 코드로 저장`은 덮지 않고 충돌을 그대로 둔다. 그 사이 문제가 바뀌거나 화면이 사라지거나 주인 확인이 거둬지면 하지 않고, 또 눌러도 한 번만 한다. 남은 코드의 두 단추도 같다 — 그 사이 더 쓴 글이 있으면 `남은 코드 지우기`는 지우지 않고 알림을 그대로 둔다. 따로 둔 것은 새 글을 쓰는 데 성공한 뒤에만 지운다. 두 글이 같아지거나 저장된 것이 없어지거나 깨지면 충돌이 저절로 풀리고(충돌 전에 알던 글로 돌아온 것으로는 풀리지 않는다) 이 탭의 글은 제자리로 간다.
  - 남은 코드: 문제를 열 때 다른 탭이 고르지 않은 것(닫혔거나 아직 충돌 중)이 있으면 하나씩 묻는다 — `남은 코드 가져오기`(바꾸고 저장) · `남은 코드 지우기`. 열린 글과 같은 것과 깨진 것은 묻지 않고 지운다. 충돌과 겹치면 충돌이 먼저다.
  - 한계(`단순화:`): 두 탭의 읽기와 쓰기가 같은 순간(밀리초)에 겹치면 막지 못한다. 제출은 충돌 중에도 이 탭의 글로 한다.

## 6. 제출의 상태기계(`submissionFlow` — 퀴즈의 `state + effects` 꼴)

- 상태 `{ phase: "idle" | "submitting", result, notice, ownerRevoked }` · 처음 `{ idle, null, null, false }`.
- 사건 `submit_requested { body }` · `submission_response { response }` · `submission_unreachable` / 할 일 `{ type: "submit", body }`.
- 쉬는 중의 `submit_requested` → `submitting` + 할 일 하나(앞선 알림은 지우고 결과는 남긴다). 채점 중에 또 오면 아무 일 없음. 쉬는 중에 온 응답은 버린다.
- `readSubmissionResponse`: 2xx · `success: true` · `data` 가 **`SubmissionResultData` 의 칸을 다 갖추고**(`status` 가 여섯 판정 가운데 하나 · `tests` 가 `{ name: 글자, outcome: 글자, message: 글자|null, duration_seconds: 수 }` 의 배열 · `output` 글자 · `output_truncated` 참거짓 · `overwritten_paths` · `rejected_paths` 글자의 배열 · `duration_ms` 수 · `reason` · `submission_id` · `runtime` 글자|null · `recorded` 참거짓 · `problem_path` · `content_sha` · `submitted_at` 글자) → `verdict`. 칸이 하나라도 빠지거나 꼴이 틀리면 `unreadable_response`(화면이 그리다 죽지 않게 — 앞선 결과는 그대로). `success: false` 의 `owner_only` → `owner_only`. 코드 `runner_busy` · `runner_limit_reached` · `runner_unavailable` · `runner_timeout` · `problem_broken` · `invalid_submission` · `language_not_supported` · `backend_unreachable` → 같은 이름의 까닭(`error.detail` 이 글자면 `detail` 로). 그 밖의 코드 → `submit_failed`. JSON 아님 · 봉투 아님 · 판정이 아닌 성공 몸 · 2xx 가 아닌 성공 봉투 → `unreadable_response`. fetch 의 거절(`runSubmissionEffect` 가 `submission_unreachable` 로) → `network_error`.
- 판정 → `result` 를 바꾸고 알림 없음. 판정이 나지 않음 → `notice` 만, **`result` 는 그대로**. `owner_only` → `ownerRevoked: true`.

## 7. 화면의 글자

**판정이 나지 않은 알림**(`notJudgedText` — "실패" · "통과" · 코드명이 없다)

| 까닭 | 문구 |
|---|---|
| runner_busy | 다른 채점이 돌고 있습니다 — 잠시 뒤 다시 제출해 주세요. |
| runner_limit_reached | 오늘 돌릴 수 있는 채점의 수를 다 썼습니다 — 내일 다시 제출해 주세요. |
| runner_unavailable | 채점 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요. |
| runner_timeout | 채점을 기다리다 멈췄습니다 — 채점이 끝났는지 알 수 없습니다. 잠시 뒤 제출 기록에서 확인해 주세요. |
| problem_broken | 이 문제는 지금 채점할 수 없습니다 — 문제 자체에 탈이 있습니다(모범 답안이 테스트에 맞지 않음). |
| invalid_submission | 제출한 파일이 규칙에 맞지 않아 채점하지 않았습니다. (+ `detail` 을 글자로) |
| language_not_supported | 이 문제의 언어는 아직 채점할 수 없습니다. |
| backend_unreachable | 사이트의 서버에 닿지 못했습니다 — 채점되지 않았습니다. 잠시 뒤 다시 제출해 주세요. |
| network_error | 네트워크가 끊겼습니다 — 제출이 닿았는지 알 수 없습니다. 제출 기록에서 확인해 주세요. |
| unreadable_response | 응답을 읽을 수 없습니다 — 채점이 됐는지 알 수 없습니다. 제출 기록에서 확인해 주세요. |
| submit_failed | 제출을 처리하지 못했습니다 — 채점되지 않았습니다. |

**판정의 이름**(결과 영역의 제목 heading): passed `통과` · failed `실패` · incomplete `테스트가 끝까지 돌지 않았습니다` · timeout `시간 초과` · memory_exceeded `메모리 초과` · rejected `러너가 제출을 거절했습니다`.

**판정의 까닭**(P7 — 결과의 `reason`. 러너 README "응답" 표의 `reason` 낱말 전부 · backend 는 글자 그대로 싣는다): 줄의 글은 `까닭: <문구>` 이고 **러너의 낱말은 화면에 내지 않는다**. 표에 없는 낱말(러너가 뒤에 더한 까닭 · 자바스크립트 객체의 내장 이름 `constructor` · `toString` · `__proto__` · `hasOwnProperty` 와 같은 낱말도)은 **버리지 않고 `까닭: <받은 글자 그대로>`** — 조용히 숨기지 않는다. `reason` 이 `null` 이면 그 줄이 없다. 방금의 결과와 지난 제출(다시 열기)이 같은 글이다.

| 까닭 | 문구 |
|---|---|
| build_failed | 빌드 단계(컴파일 · 타입 검사)가 실패해 테스트를 돌리지 못했습니다 — 출력에서 컴파일러의 글을 확인해 주세요. |
| tool_failed | 테스트는 모두 통과했지만 테스트 도구가 오류로 끝나 통과로 치지 않았습니다 — 출력에서 오류를 확인해 주세요. |
| no_result | 테스트의 결과를 받지 못했습니다 — 테스트가 끝까지 돌지 않았거나 결과 파일이 깨졌습니다. |
| no_tests | 돈 테스트가 하나도 없습니다. |
| duplicate_tests | 같은 이름의 테스트 결과가 두 번 나왔습니다. |
| missing_tests | 돌아야 할 테스트 가운데 결과에 없는 것이 있습니다. |
| unexpected_tests | 문제에 없는 이름의 테스트가 결과에 있습니다. |
| skipped | 건너뛴 테스트가 있습니다 — 건너뛴 것은 통과로 치지 않습니다. |

`build_failed` 의 컴파일러의 글(TypeScript 의 `TS2322` · javac 의 `error: incompatible types` · kotlinc 의 `error: return type mismatch` 등)은 러너가 `output` 에 싣고(README) backend 가 그대로 넘긴다 — 화면은 따로 다루지 않고 지금의 출력 칸(글자로만)에 보인다(테스트 0개여도 · 방금의 결과와 지난 제출 모두).

**문구는 문제의 언어에 묶이지 않는다**(P7-2b): 결과를 그리는 곳은 문제의 언어를 모르므로, 표의 문구는 Python · Node(JS · TS) · JVM(Java · Kotlin) 어느 러너에서 와도 맞는 한 문장이다 — 언어마다 다른 문장을 두지 않는다. 한 언어 · 도구에만 맞는 말(`TypeScript` · `describe` · `after 훅` · `pytest` · `node` · `javac` · `kotlinc` · `JUnit` 등)을 문구에 넣지 않는다. 어느 도구의 무엇이 실패했는지는 출력 칸의 글이 말한다.

**그 밖의 글자**

| 때 | 글자 | 역할 |
|---|---|---|
| 문제를 부르는 중 | 문제를 불러오는 중… | `status` |
| 404 `problem_not_found` · 422 `invalid_path` | 문제를 찾을 수 없습니다. | 글 |
| 422 `problem_invalid`(주인) | 문제의 꼴이 틀렸습니다 + `detail`(글자로) | 글 |
| 그 밖의 실패(503 · fetch 의 거절 · 깨진 몸) | 문제를 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요. | `alert` |
| 채점 중 | 채점 중…(길면 1분 반) | 글(`status` 권함) |
| 깨진 임시 저장 | 임시 저장된 것이 깨져 시작 코드로 열었습니다. | `alert` |
| 판이 바뀜 | 문제가 바뀌었습니다 — 쓰던 것을 그대로 두었습니다. 시작 코드와 다를 수 있습니다. | `alert` |
| 저장 실패 | 임시 저장에 실패했습니다 — 쓰던 것은 이 화면에 남아 있지만 브라우저에 저장되지 않았습니다. | `alert` |
| 다른 탭과 충돌 | 다른 탭에서 이 문제의 코드를 저장했습니다. 고르기 전에는 두 코드를 모두 남겨 둡니다. | `alert` · 단추 `다른 탭의 코드 가져오기` · `이 탭의 코드로 저장` |
| 다른 탭과 충돌 — 이 탭에 편집이 없었음(따로 두지 않는다) | 다른 탭에서 이 문제의 코드를 저장했습니다. | 위와 같다 |
| 다른 탭이 고르지 않은 코드 | 다른 탭에서 고르지 않은 코드가 남아 있습니다. | `alert` · 단추 `남은 코드 가져오기` · `남은 코드 지우기` |
| 제출이 owner_only | 주인으로 확인되지 않아 읽기 전용으로 바꿨습니다. | `alert` |
| 모범 답안 409 `no_submission` | 먼저 제출해야 모범 답안을 볼 수 있습니다. | `alert` |
| 편집기를 못 불러옴 | 편집기를 불러오지 못했습니다 — 새로 고쳐 주세요. | `alert` |
| 편집 가능한 편집기 | Tab 은 들여쓰기입니다 — Esc 를 누른 뒤 Tab 으로 편집기에서 나갑니다. | 편집 칸의 `aria-describedby` |
| 결과: 잘림 · 기록 안 됨 | 출력이 길어 끝부분만 보입니다. · 기록에는 남지 않았습니다. | 글 |
| 결과: 수 · 경로 · 까닭 · 시간 | `통과 <통과 수> / <전체>` · `테스트가 덮어쓴 경로: a, b` · `러너가 받지 않은 경로: …` · `까닭: <위 "판정의 까닭"의 문구 — 표에 없으면 reason 그대로>` · `걸린 시간 <초, 소수 한 자리>초`(1234ms → `1.2초`) | 글 |
| 테스트마다 | 이름 · `통과`(outcome `passed`) / `건너뜀`(outcome `skipped`) / `실패`(그 밖) · 메시지(통과가 아닌 줄은 메시지가 이름보다 먼저) — 이름은 받은 글자 전체 그대로(묶음 안에서도 앞부분을 떼지 않는다). **메시지가 없거나(`null`) 빈 글자 · 공백뿐이면 메시지를 담는 요소를 그리지 않는다**(빈 칸이 줄마다 붙지 않게 — 묶인 줄 · 묶지 않은 줄 · 방금의 결과 · 지난 제출 모두). 글이 있으면 받은 그대로(앞뒤 공백도 떼지 않는다) | 묶음의 줄은 `list` 이름 `<파일>` 의 `listitem` · 묶지 않은 줄은 `list` 이름 `테스트마다` 의 `listitem`. 테스트는 "줄 안에 글이 비거나 공백뿐인 요소가 없다"로 본다(태그 · 클래스를 보지 않는다) |
| 나란히 보기의 단추(P5) | 나란히 보기 | `button` · `aria-pressed`(켜짐 `true` · 꺼짐 `false`) |
| 나란히 보기의 경로마다(P5) | `<경로> — <표시>` · 표시는 `내 것에만` · `모범 답안에만` · `같음` · `다름`(예 `pkg/util.py — 다름`) | `button` 의 접근성 이름 · 고른 것은 `aria-pressed="true"` |
| 나란히 보기의 없는 쪽(P5) | 없음 | 그 칸의 글 |
| 테스트 파일의 묶음(P5 — 명세 §25) | 머리 `<파일> — 통과 <그 묶음의 통과 수> / <그 묶음의 전체>`(예 `test_structure — 통과 2 / 3`) | 제목(heading) — 판정의 제목보다 한 단 아래(방금의 결과 `h3` · 지난 제출 `h4`). 그 안에 `button` 하나(접근성 이름 = 같은 글자 — heading 의 이름도 그대로) · `aria-expanded`(펼침 `true` · 접힘 `false`) |

## 8. 화면의 영역과 단추

**주제 화면 — `PracticeList`**: 문제가 하나 이상일 때만 `<section aria-label="실습">`(못 불러오면 · 없으면 아무것도 그리지 않는다). 문제마다 `listitem` 하나 — 링크(이름 = 제목 · `href` = `/practice/<문제 경로>`)와 언어 글자. 제목이 같은 문제(언어만 다른 것)는 한 묶음 — 제목은 한 번, 링크는 언어마다(이름 = "제목 언어"). 링크는 미리 받지 않는다(`prefetch={false}`). 주인이면 문제마다 `GET submissions?path=` 의 맨 앞으로 `통과`(passed) / `아직`(그 밖 — 통과한 수가 있으면 `9/14` 를 곁에) / `제출 없음`(빈 목록) — 못 불러온 문제는 표시 없음. 방문자는 제출 목록을 부르지 않는다.

**작업 화면 — `PracticeWorkspace`**

- **배치는 css 만 바꾼다 — 편집기는 문제 하나에 하나다.** 넓은 화면(≥1200)은 문제 | 코드, 결과 칸이 있으면(`data-results`) 문제 | 코드 | 결과. 좁은 화면은 한 번에 한 칸(`data-view` = `problem` · `code` · `results`)이고 아래 막대(`PracticeDock` — `navigation "이 화면 안에서 옮기기"`)로 바꾼다. 감춘 칸은 `visibility` 로만 감춘다(`display: none` 은 편집기의 크기와 스크롤을 잃게 한다). 제출 · 결과 · 의견 · 지난 제출 · 모범 답안 · 막대 · 폭 · 파일 바꾸기를 지나도 편집기는 같은 요소다(`PracticeWorkspaceLayout.test.tsx`).
- 사이트의 머리띠 아래 남은 높이를 채운다(`--header-h`). 낮은 창(높이 ≤44rem · 좁은 화면은 ≤47.5rem)은 머리띠를 붙이지 않고 이 화면이 창의 높이를 다 쓴다(넓은 화면 36rem · 좁은 화면 42rem 까지만 준다). 머리띠가 부르는 길은 다른 화면과 같은 셋뿐이다 — `learning/history` · `account/me` · `review/today`(`page.test.tsx`). 머리띠의 길로 떠나도 쓰던 코드는 떠날 때 저장된다.
- 결과 칸이 서는 때: 채점 중 · 결과가 있음 · 판정이 나지 않은 알림 · 지난 제출이나 모범 답안을 엶. 보는 칸은 사람이 할 때만 바뀐다 — 막대 · 제출 · 기록의 줄 · `모범 답안 보기`(결과로) · `이 제출을 편집기로`(코드로) · 칸을 만지거나 초점이 듦. 늦게 온 답은 바꾸지 않는다. 보던 결과 칸이 사라지면 코드로.
- 새로 채점하는 중이거나 그 판정이 나지 않았으면 남은 결과 위에 `앞선 결과 — <시각>`. 방문자로 확인되면 머리 줄에 `제출은 이 사이트의 주인만 할 수 있습니다`(묻는 동안에는 없다).
- 결과의 `group "테스트마다의 칸"`: 받은 차례의 번호 칸(`img` — `7번 실패`)과 범례(`통과 9` · `실패 5` · `건너뜀 1` — 있는 것만). 누르는 것이 아니다. 줄의 번호와 같다. 돌린 테스트가 없으면 없다.
- 알림은 편집기 뒤에 선다 — 쓰던 줄을 밀지 않게. "임시 저장에 실패했습니다"와 두 탭의 코드 가운데 고르는 알림은 칸 밖의 제 줄이라 좁은 화면에서 어느 칸을 보든 보인다. 낮은 창에서는 그 높이만큼 커서 아래를 비운다(css 의 `--covered` · `scroll-padding-bottom`).
- 폴더가 둘 이상이면 편집하는 파일의 경로를 제 줄에 적고(탭에는 파일 이름뿐), 조작 단추를 폴더 단추보다 앞에 둔다 — 스크롤하지 않아도 보이게.

- 부르는 것: 처음에 `/api/owner` 와 `problem?path=` · 주인으로 확인되면 `submissions?path=`(기록) · 판정이 날 때마다 기록을 다시 · **판정을 모르는 채로 끝나면(`runner_timeout` · `network_error` · `unreadable_response` — 글이 "제출 기록에서 확인해 주세요"인 것) 기록을 한 번 다시**(제출이 닿아 기록됐을 수 있다). 확실히 채점되지 않은 거절(`runner_busy` · `runner_limit_reached` · `runner_unavailable` · `problem_broken` · `invalid_submission` · `language_not_supported` · `backend_unreachable` · `submit_failed`)에서는 다시 부르지 않는다. **기록 요청이 겹치면 마지막에 보낸 요청의 답만 그린다**(먼저 보낸 요청의 옛 목록이 뒤늦게 와도 새 목록을 덮지 않는다). **권한이 거둬진 뒤**(`owner_only` 를 어느 길에서 받은 뒤)에는 이미 보낸 제출의 답이 와도 기록을 다시 부르지 않는다.
- **`owner_only` 는 어느 주인의 길에서 와도**(제출 · 기록 목록 · 지난 제출 한 건 · 모범 답안 · 의견) 방문자의 화면으로 돌아가고 "주인으로 확인되지 않아 읽기 전용으로 바꿨습니다." 를 `alert` 로. 돌아갈 때 주인 전용의 영역 **넷 — `모범 답안` · `지난 제출` · `제출 기록` · `채점 결과` — 을 함께 거둔다**(의견의 칸 · 테스트 파일 · 편집 단추도 사라진다). 쓰던 파일의 글은 그 브라우저의 것이라 읽기 전용으로 남는다.
- 기록 목록 · 지난 제출 한 건도 꼴을 다 갖춘 것만 그린다 — 목록은 항목마다 `SubmissionSummary` 의 칸(`status` 판정 · `passed_count` · `total_count` · `duration_ms` 수 · `submission_id` · `submitted_at` 글자)이 아니면 "제출 기록을 불러오지 못했습니다." · 한 건은 6절의 결과 칸 + `files` 가 `{ path, content }` 글자의 배열이 아니면 "지난 제출을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요."(`alert`).
- 늦춘 저장(250ms)은 **화면을 떠날 때(언마운트) · 제출할 때 · 문제 경로(prop)가 바뀔 때 마저 한다** — 바뀐 뒤 앞 문제의 글은 앞 문제의 열쇠에만, 새 문제의 열쇠는 건드리지 않는다. 앞 문제에서 보낸 제출의 늦은 답은 새 문제의 화면에 그리지 않는다.
- 링크 `주제로 돌아가기`(`/wiki/<topicPathOf(문제 경로)>`) · 제목 `h1` = `title` · `region "문제"` = `problem_md` 를 지금의 `Markdown` 으로.
- `region "파일"`: 파일마다 탭 꼴의 단추(보이는 글은 파일 이름 — 같은 이름이 둘이면 경로 전체 · 접근성 이름 = 전체 경로 · 보이는 글이 짧으면 `aria-label`) · 주인에게는 폴더마다 단추(이름 = `<폴더>/`, 예 `pkg/`) — 고르면 그 파일을 편집기에 연다 / 폴더를 고른다. 처음 연 파일 = 묶음의 첫 파일. 주인에게만 단추 `새 파일`(`window.prompt` 로 경로 — `null` 이면 그만. 물음의 글은 `새 파일의 경로(예: <예>)` 이고 예는 문제의 `language` 를 따른다(P7): python `pkg/helper.py` · javascript `lib/helper.mjs` · typescript `lib/helper.ts` · java `lru/Helper.java` · kotlin `lru/Helper.kt` · go `helper.go` · rust `src/helper.rs` · 그 밖의 언어 `lib/helper`(확장자 없음). JS · TS 의 예는 러너의 Node 거절 규칙(`*.test.*` · `test.*` · 폴더 `test` · `package.json` · `tsconfig.json` · `node_modules`)에, Java · Kotlin 의 예는 러너의 JVM 거절 규칙(`.java` · `.kt` 의 확장자를 뗀 이름이 `Test` 로 시작하거나 `Test` · `Tests` 로 끝남 · `module-info.java` · `junit-platform.properties` · 폴더 `META-INF`)에, Go 의 예는 러너의 Go 거절 규칙(`*_test.go` · `go.work` · `go.work.sum` · 폴더 `vendor` · 테스트 쪽에 없는 `go.mod`)에, Rust 의 예는 러너의 Rust 거절 규칙(폴더 `tests` 아래 · 루트의 `build.rs` · `rust-toolchain` · `rust-toolchain.toml` · 테스트 쪽에 없는 `Cargo.toml` · `Cargo.lock`)에 걸리지 않는 이름이다. 다른 언어의 문제로 옮기면 예도 따라 바뀐다) · `이름 바꾸기`(고른 파일 · 폴더 — `window.prompt` 의 기본값은 지금 경로) · `지우기`(`window.confirm` 뒤) · `시작 코드로 되돌리기`(`window.confirm` 뒤).
- `region "테스트 파일"`: 주인이고 테스트가 있을 때만 — 테스트마다 단추(이름 = 경로) · 열면 편집기가 읽기 전용. 주인이 아니면 문제 응답에 `tests` 가 실려 와도 그리지 않는다.
- `region "편집기"`: `CodeEditor`(`label` = 연 파일의 경로 · `readOnly` = 방문자이거나 테스트 파일 · `language` = 문제의 `language`). 어긴 조작(256KB 넘는 글 등)은 받지 않고 까닭을 `alert` 로 — 편집기의 글은 앞의 것 그대로.
- 단추 `제출`(주인에게만): 몸 = `{ path: 문제 경로, files: 일하던 파일 }`(테스트 파일 없음). 도는 동안 `disabled`. 화면을 떠난 뒤(언마운트) 온 답은 버린다(기록을 다시 부르지도 않는다).
- `region "채점 결과"`: 판정이 있을 때만 — 판정 이름의 heading 과 7절의 글자. 판정이 나지 않은 알림은 이 영역을 지우지 않는다.
- **테스트 파일별 묶음**(P5 — 명세 §25 · 방금의 결과와 지난 제출이 같은 규칙 · 문제의 `kind` 와 상관없이 같다): 테스트 이름의 **처음 나온 `::` 앞**(빈 글자가 아닐 때)이 파일이다(`test_structure::test_x[domain]` → `test_structure` · `test_api::TestOrder::test_x` → `test_api` — `.py` 를 붙이거나 떼지 않고 받은 글자 그대로. JVM(P7-2b — 러너의 이름 `<최상위 테스트 클래스의 온전한 이름>::<중첩 클래스들>::<테스트 이름>`)도 같은 규칙: `lru.LruCacheTest::Eviction::evictsOldest()` · `lru.LruCacheTest::valued(int)[1]` · Kotlin 의 공백 든 이름 `lru.LruCacheTest::GetIsNotARead::get moves the key to most recent()` → 묶음 `lru.LruCacheTest` — 패키지의 `.` · 괄호 · 공백으로 쪼개지 않고, 줄의 글은 이름 전체라 중첩 클래스와 메서드가 보인다. Go(러너의 이름 `<패키지의 import 경로>::<테스트>::<하위 테스트>` · 이름 안의 `:` 는 `\:`)도 같은 규칙: `lru::TestCacheEvicts::capacity_one` → 묶음 `lru` — `\:` 는 풀지 않고 받은 글자 그대로. Rust(러너의 이름 `<테스트 파일 이름>::<모듈>::<함수>`)도 같은 규칙: `cache::eviction::capacity_one` → 묶음 `cache`). 묶음마다 7절의 머리(heading)와 그 묶음의 `list`(이름 = 파일). 묶음의 차례는 처음 나온 차례 · 전부 통과한 묶음의 안은 받은 차례(통과가 아닌 것이 있으면 아래 "실패를 먼저"). `::` 이 없거나 `::` 앞이 빈 이름은 묶지 않고 지금처럼 `list "테스트마다"` 에 받은 차례로 — 섞여 있으면 묶음들 뒤에 그 목록이 온다(모두 묶이면 그 목록은 없고, 하나도 묶이지 않으면 지금과 같은 꼴). 전체의 `통과 N / M` · 실패 메시지 · 글자로만 그리기 · `owner_only` 때 거두기는 그대로다. 묶음의 머리(파일 이름)도 러너에서 온 글이라 글자로만.
  - **접고 펴기**(실패가 묻히지 않게): 묶음의 머리(heading — 단계 · 글자 그대로) 안의 단추 하나가 그 묶음을 접고 편다(`aria-expanded` — 7절). 처음 상태는 **그 묶음이 전부 통과면 접힘 · 하나라도 통과가 아니면 펼침** — 통과가 아닌 것은 outcome 이 `passed` 가 아닌 모든 값(`failed` · `error` · `skipped` 등 — 줄의 `실패` · `건너뜀`). 접힌 묶음은 머리만 있고 **그 묶음의 `list` 는 그리지 않는다**(숨기는 것이 아니라 문서에 없다 — 테스트는 숨은 요소까지 찾아도 없음을 본다). 누르면(마우스 · 키보드 — 단추 요소라 Enter · Space) 그 묶음만 바뀌고 다른 묶음은 그대로 · 다시 누르면 되돌아간다. 묶음의 차례는 접힘과 상관없이 처음 나온 차례 그대로. 전부 통과한 결과(판정 `passed`)는 묶음이 모두 접혀 머리들만 보인다 — 뜻한 모양이다.
  - **실패를 먼저**: 통과가 아닌 것이 있는 묶음을 펼치면 실패 → 건너뜀(저마다 받은 차례)의 `list`(이름 `<파일>`)가 먼저 서고, 그 아래 단추 `통과 N 펼치기`(접근성 이름 `<파일> — 통과 N 펼치기` · `aria-expanded` · 펴면 `접기`)가 통과한 줄을 접어 둔다 — 펴면 `list` 이름 `<파일> — 통과`. 번호는 받은 차례의 것 그대로라 `테스트마다의 칸`과 맞는다. 통과가 하나도 없는 묶음과 전부 통과한 묶음에는 이 단추가 없다. 묶지 않은 목록(`테스트마다`)은 받은 차례 그대로다.
  - **결과마다 새로**: 펼침은 그 결과(응답 하나)의 것이다. 새 결과가 오면(다시 제출 · 다른 지난 제출을 열기) 처음 상태의 규칙이 그 결과에 다시 적용된다 — 앞 결과에서 펴거나 접어 둔 것이 남지 않는다(파일 이름이 같아도 · `submission_id` 가 같거나 둘 다 `null` 이어도).
  - 묶지 않은 줄의 목록(`테스트마다`)은 접지 않는다 — 늘 보이고 단추가 없다.
  - **한 건도 조용히 빠지지 않는다**: 모든 묶음을 펼치면 받은 테스트의 수 = 그린 줄의 수(받은 테스트마다 꼭 한 줄 — 같은 이름이 둘이면 두 줄) · 접힌 채로는 머리의 `m` 을 다 더하고 묶지 않은 줄의 수를 더하면 받은 수와 같다. 이상한 꼴의 이름(`::` 만 · `::` 로 시작 · 빈 이름 · `a:::b` → 묶음 `a` · 줄바꿈 · 3,000자)에서도 같고, React 의 key 경고가 없다.
  - **묶음의 이름은 어떤 글자든 같은 규칙**: 자바스크립트 객체의 내장 이름과 겹쳐도(`__proto__` · `constructor` · `toString` · `hasOwnProperty` · `valueOf`) 처음 상태 · 누르기 · `aria-expanded`(`"true"` / `"false"` 만)가 다른 이름과 같다(P5 화면 리뷰 — 실제 브라우저의 재현).
- `region "제출 기록"`(주인): 받은 차례(최근 것부터)의 단추 — 글에 판정 이름 · `통과 n / m` · 걸린 시간. 누르면 `GET submissions/<번호>` → `region "지난 제출"`(같은 결과 그리기 + 단추 `이 제출을 편집기로` — `window.confirm` 뒤에 묶음 전체를 그 제출의 `files` 로).
- 단추 `모범 답안 보기`(주인) → `GET solution?path=` → `region "모범 답안"`: 파일마다 경로와 내용을 **글자로**(편집할 곳 없음 · 쓰던 묶음을 바꾸지 않는다).
- **모범 답안과 나란히**(P5 — 명세 §25 · 문제의 `kind` 와 상관없이 같다): `region "모범 답안"` 의 머리에 단추 `나란히 보기`(`aria-pressed`). 켜면 `region "모범 답안과 나란히"` 가 **모범 답안 영역 밖 — 작업 화면의 맨 아래(전체 폭)** 에 선다(모범 답안 영역 안의 좁은 칸에서는 두 칸이 234px 씩이라 코드가 줄마다 접혔다 — 사용자가 실제 화면을 보고 정함, 12-05). DOM 의 차례로 작업 화면의 다른 영역들(문제 · 파일 · 테스트 파일 · 제출 기록 · 편집기 · 채점 결과 · 지난 제출 · 모범 답안) **뒤**다(읽는 차례 = 보이는 차례) — 테스트는 "모범 답안 영역의 자손이 아니다"와 "다른 영역이 모두 문서 차례로 그 앞에 온다"(`compareDocumentPosition`)를 본다. 켜면 그 영역이 보이게 영역 자체에 `scrollIntoView` 를 부른다(그 함수가 없는 환경 — jsdom — 에서도 깨지지 않는다). 읽기 전용의 파일 목록은 모범 답안 영역에 그대로 남는다 · 다시 누르면 접힌다.
  - 영역이 밖에 서도 **모범 답안을 따른다**: 모범 답안의 `닫기` 를 누르면 함께 사라진다 · 모범 답안을 새로 불러오면(닫았다 다시 `모범 답안 보기` · 열린 채 다시 `모범 답안 보기`) 꺼진 상태로 시작한다 · 모범 답안이 서지 않는 때(방문자 · `no_submission` · 못 불러옴)에는 단추도 영역도 없다 · `owner_only` 로 거둘 때 `모범 답안` 과 함께 사라진다.
  - 왼쪽 = **지금 쓰던 묶음**(편집기의 파일 — 테스트 파일 · 지난 제출이 아니다) · 오른쪽 = 받은 모범 답안. 두 쪽의 **파일 경로**를 합친 목록(같은 경로는 한 줄 · 폴더 줄은 없다)을 파일 탭과 같은 차례(경로 글자의 `<` 비교 — 대문자가 소문자 앞)로, 경로마다 단추 하나(이름 `<경로> — <표시>` — 7절). 표시: 왼쪽에만 `내 것에만` · 오른쪽에만 `모범 답안에만` · 둘 다 있고 내용이 글자 그대로 같으면 `같음`(끝 줄바꿈 하나라도 다르면 `다름`).
  - 경로를 고르면 그 경로의 두 내용을 `region "내 파일"` · `region "모범 답안 파일"` 에 글자로 나란히 — 없는 쪽은 `없음`. **처음에는 첫 경로를 고른다.**
  - 읽기 전용: 편집할 곳이 없다 · 켜고 고르는 것이 쓰던 묶음 · 임시 저장 · 편집기에 연 파일을 바꾸지 않는다. 편집기에서 묶음을 고치면(타이핑 · 새 파일 · 지우기 · 이름 바꾸기) 왼쪽과 표시가 따라 바뀐다. 줄 단위 diff 는 없다.
- **`region "Claude 의 의견"`**(주인): 방금의 채점 결과 아래와 지난 제출의 결과 아래에 따로 선다. 판정의 제목 · 색은 바꾸지 않는다.
  - 서는 때: 제출의 화면이 서면 `GET …/review` 로 저장된 의견을 묻는다(Claude 를 부르지 않는다). 저장된 의견이 있거나 `available: true` 일 때만 칸이 선다. `available: false` 면 단추만 없다. 성공 봉투가 아니거나 닿지 못하면 칸도 알림도 없다(의견이 없던 때의 화면). `rejected` 와 기록되지 않은 제출은 묻지도 않는다. 지난 제출로 연 것이 방금 채점한 그 제출이면 칸은 채점 결과 아래의 하나뿐이다.
  - 단추 `의견 받기` 를 누를 때만 `POST` — 답이 올 때까지 또 눌러도 한 번만 나간다(`aria-disabled` · 초점을 잃지 않는다). 기다리는 글과 받지 못한 까닭은 `role="status"`, 까닭의 글은 `practiceReview.ts` 의 표. 받지 못하면 단추가 남는다. 받으면 단추가 사라지고, 단추에 있던 초점은 칸의 제목으로 간다. `saved: true` 가 아니면 저장하지 못했다고 알린다.
  - 떨어진 제출: `막힌 곳 <차례> — <파일> <줄>줄`(없으면 `위치 없음`) · 인용 · 볼 곳은 바로 보이고, `까닭 보기` · `방향 보기` 는 저마다 누를 때만 펼친다(`aria-expanded` — 접힌 글은 문서에 없다). 통과한 제출: `살펴볼 곳 …` 이고 세 단계를 모두 펴서 보인다.
  - 꼴이 틀린 항목은 빼고 수를 말한다. 위치만 틀리면 위치 없는 의견으로 보인다. 보일 글이 하나도 없으면 의견이 아니다. backend 가 뺀 글의 수(`dropped` — 확인되지 않은 위치 · 규칙에 어긋난 글 · 넷째부터의 항목)도 말한다.
  - 다른 제출 · 다른 문제로 옮기면 그 뒤에 온 답은 버린다(제출마다 새 칸). 서버는 끝까지 받아 저장하므로 그 제출을 다시 열면 보인다. `owner_only` 면 다른 주인 전용의 영역과 함께 사라진다.
  - 한계: 기다리는 사이 다시 제출하거나 다른 제출에 다녀오면 앞 제출의 칸은 기다리던 것을 잊고 `의견 받기` 로 돌아간다(상태를 칸이 들고 있어서다). 그때 또 누르면 `claude_busy` 의 글이 나올 수 있다.
- 방문자: 편집기 읽기 전용 · `새 파일` · `이름 바꾸기` · `지우기` · `시작 코드로 되돌리기` · `제출` · `모범 답안 보기` · `제출 기록` · `테스트 파일` 이 없다.
- 러너의 메시지 · 출력 · 테스트 이름 · 까닭 · 모범 답안 · 지난 제출의 파일은 React 의 글자로만(`dangerouslySetInnerHTML` · 마크다운 렌더러에 넣지 않는다). 문제 글만 마크다운.

**편집기 — `CodeEditor`**: 그려지면 `loadCodeMirror()` 를 부른다 · 거절되면 `alert`(7절) · 부르는 동안에는 그 알림이 없다. **파일을 바꿨다 돌아오면 그 파일을 떠날 때의 커서 · 선택 · 되돌리기 이력 · 스크롤 그대로다**(떠난 사이 글이 밖에서 바뀌었으면 받은 글로 새로 연다). **파일을 지우거나 이름을 바꾸거나 묶음을 통째로 바꾸면(시작 코드로 · 이 제출을 편집기로 · 다른 탭의 코드나 남은 코드를 가져옴) 떠난 파일의 것을 모두 버린다** — 경로와 글이 같아도 앞의 그 파일이 아닐 수 있다. 묶음을 통째로 바꾸면 열린 파일의 이력도 새로 시작하고, 하나를 지우거나 이름을 바꾼 것으로는 열린 파일의 이력이 남는다(`bundleVersion` · `wholeBundleVersion` · `PracticeWorkspaceHistory.test.tsx`). **밖에서 준 값(파일을 바꿈 · 임시 저장을 엶 · 시작 코드로 되돌리기 · 이 제출을 편집기로 · 묶음이 받지 않은 편집을 받은 글로 되돌림)으로 글이 바뀌면 되돌리기 이력은 거기서 끊긴다** — 그 뒤의 되돌리기는 밖의 값까지만 가고, 밖의 값 앞에 사람이 했던 편집은 어떤 꼴로도(전체든 조각이든) 돌아오지 않는다. 밖의 값 뒤에 사람이 한 편집은 평소처럼 되돌려지고 다시 해진다. 밖의 값으로 바꾸는 것은 `onChange` 를 부르지 않고, 바뀐 뒤 커서 · 선택은 새 글의 길이 안에 있으며, 읽기 전용 · 나가는 법의 글 · 사람의 편집의 알림은 그대로 돈다. **밖의 값이 지금 글과 같으면 아무것도 하지 않는다(이력도 끊지 않는다)** — 부모는 사람이 칠 때마다 받은 글을 같은 값으로 다시 내려 주므로, 이것이 깨지면 되돌리기가 아예 안 된다. **편집 가능한 편집기(`readOnly` 가 거짓)에만** 편집 칸(`role="textbox"`)에 `aria-describedby` 로 이어진 글 "Tab 은 들여쓰기입니다 — Esc 를 누른 뒤 Tab 으로 편집기에서 나갑니다." 이 있고 화면에도 작게 보인다(읽기 전용에는 없다). **문법 강조와 들여쓰기는 문제의 `language` 를 따른다**(P7): `python` → Python 강조 · 네 칸 / `javascript` → JS 강조(`@codemirror/lang-javascript` 의 `javascript()`) · 두 칸 / `typescript` → TS 강조(`javascript({ typescript: true })`) · 두 칸 / `java` → Java 강조(`@codemirror/lang-java` 의 `java()`) · 네 칸 / `kotlin` → **Kotlin 문법** — CodeMirror 의 공식 패키지 `@codemirror/legacy-modes` 의 `mode/clike` 에 든 `kotlin`(CodeMirror 5 에서 옮겨 온 **스트림 방식**의 문법 — 줄을 앞에서부터 낱말 단위로 읽고 구문 나무를 짓지 않는다)을 `@codemirror/language` 의 `StreamLanguage.define` 으로 · 언어 이름 `kotlin` · 네 칸 / `go` → **Go 문법** — 같은 패키지의 `mode/go` 에 든 `go` 를 같은 방법으로 · 언어 이름 `go` · 탭(`"\t"`) / `rust` → **Rust 문법** — 같은 패키지의 `mode/rust` 에 든 `rust` 를 같은 방법으로 · 언어 이름 `rust` · 네 칸 / 그 밖의 언어 → 강조 없이 연다(오류 · 알림 없음 · 편집은 그대로).
  - **Kotlin 에서 지키는 것**(P7-2b — 실제 브라우저 리뷰에서 Java 문법으로 칠하던 때의 결함에서): ① Kotlin 만의 낱말 `fun` · `val` · `var` · `when` · `object` · `is` · `in`(과 `class` · `if` · `else` · `return` 같은 겹치는 낱말)이 keyword 의 색 ② **raw string(`"""`)이 번지지 않는다** — 줄 끝에서 닫히는 한 줄 raw string(`val s = """{"a": 1}"""` · `"""He said "hi"""""`) 다음 줄의 코드 · `//` 주석이 제 색이고, 여러 줄 raw string 은 닫는 `"""` 뒤(`.trimIndent()`)에서 코드의 색으로 돌아온다 ③ 글자열 템플릿(`"other $x ${x.hashCode() + 1}"`)은 한 덩이의 글자열 · 주석 · 수가 칠해진다 ④ **백틱 이름은 한 덩이로 읽는다** — 백틱으로 연 이름(``fun `it's empty when new`()``)은 같은 줄의 닫는 백틱까지가 한 토큰이라 그 안의 `'` · `"` · 낱말(`when` · `for`)이 글자열 · 키워드를 열지 않는다(다음 줄의 코드 · 주석이 제 색). 닫는 백틱이 없는 줄(타이핑 중)은 그 줄 끝에서 끝난다(다음 줄로 번지지 않는다). 글자열 · 주석 안의 백틱은 이름이 아니다(여러 줄 raw string · 블록 주석의 줄이 백틱으로 시작해도 그 줄은 글자열 · 주석의 색) ⑤ Enter 의 들여쓰기는 네 칸 단위(`{` 뒤 네 칸 · 안쪽의 `{` 뒤 여덟 칸).
  - **백틱 이름의 색**: 같은 자리의 보통 이름과 같다(`fun` 뒤면 정의하는 이름 — 이 사이트의 강조 규칙은 정의하는 이름을 따로 칠하지 않아 글의 기본 색). 까닭: 백틱 이름은 Kotlin 에서 공백 · 기호가 든 **이름**일 뿐이라(주로 테스트 메서드의 이름) 이름처럼 보여야 하고, 글자열 · 주석의 색이면 코드가 아닌 것으로 읽힌다.
  - **④ 는 이 사이트가 더한 규칙이다**: legacy-modes 의 `kotlin` 은 백틱을 따로 읽지 않아, 이름 안의 `'` 가 문자 리터럴을 열고 여러 줄 글자열 규칙(`multiLineStrings`) 때문에 다음 `'` 까지 — 흔히 파일 끝까지 — 글자열의 색으로 번진다(실측 legacy-modes 6.5.5 — 리뷰 표본 `kt-tricky.kt` 의 18줄부터 끝까지). 그래서 그 문법을 감싸 기본 상태(글자열 · 주석의 안이 아닐 때)에서 백틱을 만나면 같은 줄의 닫는 백틱(없으면 줄 끝)까지를 이름 한 덩이로 읽는다.
  - `단순화:`(스트림 방식이라 줄 안에서 어긋나는 곳 — 실측 legacy-modes 6.5.5): 범위 `1..10` 이 `1` 과 `.10` 으로 갈라진다(둘 다 수의 색) · `get` 은 함수 이름일 때도(`fun get(…)` · `cache.get(…)`) keyword 의 색 · 문법의 내장 목록에 없는 타입 이름(`Iterable` · `LinkedHashMap` · 직접 만든 클래스)은 변수의 색(`Int` · `String` · `Pair` 는 타입의 색) · 중위 함수 `until` · `downTo` · `step` · `to` 는 변수의 색. 번지지는 않는다(그 줄 안에서만). 읽기를 해치면 다시 본다.
  - **Go 에서 지키는 것**: ① `package` · `func` · `if` · `return` 이 keyword 의 색 · 글자열 · 주석 · 수가 칠해진다 ② 글자열이 번지지 않는다 — 여러 줄 백틱 글자열은 닫는 백틱 뒤에서, 따옴표가 든 rune(`'"'` · `'\''`)은 그 뒤에서 코드의 색으로 돌아온다(문법 그대로 — 감싸서 막을 것이 없다) ③ **점 하나는 수의 색이 아니다** — `cache.Get` 의 `.` 은 칠하지 않고 `1.5` · `.5` 는 수의 색이다. legacy-modes 의 `go` 는 점 하나도 수로 읽으므로(실측 6.5.5) 그 문법을 감싸 수로 읽은 글이 `.` 하나면 갈래를 없앤다 ④ Enter 의 들여쓰기는 탭 단위(`{` 뒤 탭 하나 · 안쪽의 `{` 뒤 탭 둘).
  - `단순화:`(Go 의 어긋나는 자리): 내장 타입(`string` · `int` · `error`)은 keyword 의 색이고 직접 만든 타입은 글의 기본 색 · 내장 함수(`len` · `append` · `panic`)는 `true` · `nil` 과 같은 수의 색 · 밑줄 든 수(`50_000`)는 밑줄 앞(`50`)만 수의 색. 읽기를 해치면 다시 본다.
  - **Rust 에서 지키는 것**: ① `use` · `impl` · `pub` · `fn` · `let` · `for` · `in` 이 keyword 의 색 · 글자열 · 주석 · 수(`50_000.5` 는 한 덩이)가 칠해진다 ② 글자열이 번지지 않는다 — 수명(`'a`)은 문자를 열지 않고, 문자(`'"'` · `'\''`)와 여러 줄 날 문자열(`r#"…"#` — `#` 하나)은 닫힌 뒤에서 코드의 색으로 돌아온다 ③ 범위 `1..10` 의 점은 수의 색이 아니다 ④ Enter 의 들여쓰기는 네 칸 단위. 문법 그대로라 감싸지 않는다(실측 6.5.5).
  - `단순화:`(Rust 의 어긋나는 자리): `mut` 와 직접 만든 타입 · 매크로 이름은 글의 기본 색 · 겹친 묶음 주석은 안쪽이 닫힐 때 끝난 것으로 읽는다 · 문자 `'\\'` 바로 뒤에 빈칸 없이 `,'"'` 가 오면 글자열이 열려 다음 줄로 번진다(rustfmt 는 쉼표 뒤를 띄운다) · `#` 를 둘 이상 쓴 날 문자열은 첫 `"#` 에서 끝난 것으로 읽어, 안에 `"#` 가 있으면(`r##"a"# b"##`) 글자열이 다시 열려 다음 줄로 번진다 · 속성은 그 줄의 마지막 `]` 까지 속성으로 읽어, 한 줄에 이어 쓴 코드(`#[inline] fn f(x: &[u8])`)는 `u8]` 까지 색이 없다(그 줄 안에서만). 읽기를 해치면 다시 본다.

언어가 바뀌면(다른 문제로 옮김 — 파일 이름이 같아도) 강조와 들여쓰기도 바뀐다. 이 셋은 실제 CodeMirror 를 jsdom 에서 돌려 본다(`CodeEditor.codemirror.test.tsx` — 뷰에 `undo` 를 직접 부른다 · 강조는 편집기 상태의 언어 이름(`language` facet 의 `name`) · 들여쓰기 단위(`indentUnit` facet)와, 그 갈래의 낱말(`def` · `const` · `function` · `return` · TS 에만 있는 `interface` · Java 의 `public` · `class` · `if` · Kotlin 의 `fun` · `val` · `var` · `when` · `object` · `is` · `in` · Go 의 `package` · `func` · `if` · `return` · Rust 의 `use` · `impl` · `pub` · `fn` · `let` 은 keyword · 타입 표기 `number` · Java 의 `int` 는 typeName · 글자열은 string · Java · Kotlin 의 `//` 주석은 comment · 수는 number. Kotlin 의 번지지 않음은 **줄마다** 그 갈래의 색이 붙은 낱말의 목록으로 본다 — 예: raw string 다음 줄의 string 은 없고 keyword 는 `val` · 백틱 이름의 줄의 keyword 는 `fun` 하나 · string 은 없다. Go 의 번지지 않음과 점의 색도 줄마다 본다 — `cache.Ratio() < 1.5` 의 줄의 수는 `1.5` 하나) · Enter 의 들여쓰기(`insertNewlineAndIndent` 를 뷰에 직접 부른다)의 요소에 편집기의 강조 규칙이 그 갈래에 주는 class(`highlightingFor`)가 붙었는지로 본다 — 색 자체는 재지 않는다). CodeMirror 는 이 경계 안에서만 부른다(주제 화면의 묶음에 들지 않게). 화면 테스트는 이 경계를 `<textarea aria-label={label} readOnly={readOnly}>` 로 갈아 끼운다.

## 9. 테스트하지 못한 것(실제 브라우저에서 — 메인의 Playwright)

CodeMirror 의 실제 타이핑 · 문법 강조(JS · TS · Java 의 색이 실제 화면의 밝은/어두운 테마에서 읽히는지 · Kotlin(legacy-modes 의 스트림 문법 + 백틱 이름 규칙)의 색이 표본 `kt-raw.kt` · `kt-strings.kt` · `kt-syntax.kt` · `kt-tricky.kt` 에서 번지지 않고 읽히는지 · 줄 안의 어긋남(`1..10` · `get` · 목록 밖 타입 이름 · `until` 류)이 읽기를 해치지 않는지 포함 — P7) · 덩이(P7-2b — 구현 워커가 `next build` 로): Kotlin · Go · Rust 문법이 `@codemirror/legacy-modes` 의 `mode/clike` · `mode/go` · `mode/rust` 만 가져오는지(legacy-modes 의 다른 언어 문법이 함께 들지 않는지) · `@codemirror/lang-java` 와 함께 편집기의 덩이에서만 동적으로 받는지(주제 화면 · 다른 화면의 묶음에 없는지) · 읽기 전용 모드 · 커서 · 붙여 넣기 · 실제 키(Ctrl+Z · Esc → Tab)의 되돌리기와 나가기(jsdom 은 `undo` 명령을 직접 부를 뿐이다 — 주인 판정이 늦은 열기의 Ctrl+Z 는 `undo-after-open` 재현으로) / CodeMirror 가 작업 화면의 묶음에만 들고 주제 화면 묶음에 없는지(빌드의 덩이) / 넓은 화면의 두 칸 · 세 칸 배치 · 좁은 화면(≤1199px · ≤719px)의 아래 막대 · 폭을 넘나들 때와 칸을 오갈 때 편집기의 커서 · 스크롤 / 실제 `window.prompt` · `confirm` 의 흐름 / 실제 backend · 러너와 끝에서 끝(90초 가까운 채점 · 엣지의 60초 · 1MB 상한과의 어긋남은 P9) / 여러 탭의 임시 저장(진짜 `storage` 사건 · 뒤로 가기로 되살아난 화면) / 키보드만으로 탭 · 단추에 닿기 / 나란히 보기(P5)의 배치 — 작업 화면 맨 아래의 전체 폭 · 넓은 화면에서 왼쪽 좁은 경로 목록 + 오른쪽 같은 폭의 두 칸(칸 하나가 500px 을 넘는다) · 1199px 이하에서 경로 목록이 위 · 800px 미만에서 두 칸이 위아래 · 켰을 때 실제로 그 영역까지 스크롤되는지 · 긴 파일 내용의 넘침(CSS) · 표시의 색이 글자와 함께 읽히는지 / 결과 묶음의 머리가 누를 수 있는 것으로 보이는지(펼침 표시) · 빈 메시지 칸이 사라진 뒤 줄 사이의 간격(CSS).

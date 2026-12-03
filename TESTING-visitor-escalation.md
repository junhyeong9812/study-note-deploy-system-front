# 방문자의 질문도 Claude 로 — front 의 테스트

정본: 명세 `docs/cross-cutting/plans/2026-12-03/chat-visitor-escalation/requirement-spec.md`(study-note) §2 불변식 8 · 9 · 10 · §4.

## 지키는 계약

### 중계 (불변식 8 · 9)
- `POST /api/chat` 이 backend 로 보내는 요청에 머리글 `X-Visitor-Address` 하나. 값은 방문 기록과 같은 규칙으로 뽑은 주소: `X-Forwarded-For` 를 오른쪽부터 읽어 믿는 프록시(`VISITS_TRUSTED_PROXIES`)를 건너뛴 첫 칸, 받은 글자 그대로(정규화하지 않는다). 고른 칸이 주소 꼴이 아니면 뽑지 못한 것이다.
- 브라우저가 보낸 `X-Visitor-Address` 는 버린다. 뽑은 주소가 있으면 그 주소로 바뀌고, 없으면 머리글이 없다.
- 뽑지 못하면(머리글 없음 · 꼴 틀림 · 전부 믿는 프록시 · 믿는 프록시 설정이 비거나 틀린 항목뿐) 머리글 없이 채팅은 그대로 중계한다.
- 방문 기록의 켬/끔(`VISITS_REDIS_URL`)과 무관하다. 믿는 프록시 설정만 있으면 주소를 뽑는다.
- `/api/chat/escalate` · `/api/chat/history` · `relayToBackend` 를 쓰는 경로에는 싣지 않는다. `FORWARDED_HEADER_NAMES` 는 그대로 둔다.
- 주소를 `log` · console 에 남기지 않는다.

### 화면 (불변식 10)
- 주인이 아닌 쪽(`streamReducer(false)` · `applyStreamEvent`)도 `escalated` 를 받으면 주인과 **같은 글 · 출처**가 된다. 안내 "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요" 와 `source: "claude"`(꼬리표)이고, 그 뒤 token · truncated · done 도 주인과 같다.
- 다른 것 하나(리뷰 1차): `escalated` 를 받은 순간 주인이 아니면(판정 전 · 실패 · 방문자) `escalationClosed: true` 를 함께 단다. 판정이 뒤에 참으로 와도 그 말풍선에는 단추를 내지 않는다 — 그 뒤 `claude_*` 거절(`claude_busy` · `claude_timeout` · `claude_unavailable` 포함)이 와도, 답(done)으로 끝나도. 방문자의 화면(안내 · 꼬리표 · 단추 없음)은 그대로다(front README "판정 전의 물음" · "거절 뒤의 단추").
- `llm_unreachable` 일 때는 지금의 방문자 글을 그대로 보인다.
- 넘긴 뒤 `claude_*` 거절이 오면 방문자에게는 일반 실패 글을 보이고 출처는 없다(`errorNotice(code, false)` 그대로).
- 방문자에게는 단추가 어느 경우에도 없다(지금의 `owner &&` 조건 그대로).
- 넘긴 뒤 끊기면 방문자도 주인과 같다. 꼬리표가 남고, 끝에 "(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)" 한 줄이 붙는다. (명세에 물을 것 1)
- 채팅 칸의 안내문 "답변은 문서를 근거로 로컬 모델이 만듭니다" 는 고치지 않는다.

## 구현 워커가 따를 자리와 이름
| 것 | 자리 · 이름 |
|---|---|
| 주소 뽑기 | `src/features/visit/lib/visitRecordingSettings.ts` 에 `export function visitorAddress(forwardedFor: string \| null): string \| null` — `TRUSTED_PROXIES` 옆으로 옮긴다. **`TRUSTED_PROXIES.accepted === 0` 이면 null**(지금의 지역 함수에는 없는 줄 — 방문 기록은 `recordingEnabled()` 가 먼저 막아 동작이 같다) |
| 방문 기록 | `src/app/api/visit/route.ts` 의 지역 `visitorAddress` 를 지우고 위 함수를 가져다 쓴다. `visitRoute.test.ts` 는 고치지 않고 초록이어야 한다 |
| 머리글 이름 | `src/shared/api/visitorAddressHeader.ts` 에 `export const VISITOR_ADDRESS_HEADER = "X-Visitor-Address"`(`callerService.ts` 의 꼴) |
| 채팅 중계 | `src/app/api/chat/route.ts` — 위 둘을 써서 뽑은 주소가 있을 때만 싣는다. 브라우저의 같은 이름 머리글은 지금도 옮기지 않는다(머리글을 하나하나 골라 싣는 꼴 그대로) |
| 화면 | `src/features/chat/lib/chatStream.ts` 의 `escalated` 분기에서 주인 여부 갈래를 없앤다. `errorNotice` · `ChatPanel.tsx` 는 바꿀 필요가 없다(참조 구현에서 확인) |

테스트는 새 이름을 가져다 쓰지 않는다. 머리글은 글자 `x-visitor-address` 로, 동작은 route · reducer · 화면으로 본다. 그래서 자리를 바꿔도 테스트는 깨지지 않는다. 다만 위 표와 다르게 두면 리뷰에서 까닭을 적는다.

## 테스트
| 파일 | 내용 | 지금 구현 |
|---|---|---|
| `src/app/api/chat/chatVisitorAddress.test.ts` (새) | 주소 뽑기의 경우 12 · 다른 머리글 무시 · 나머지 그대로 | **빨강** 13 · 초록 1(나머지 그대로) |
| 〃 | 브라우저의 머리글 버림 5 | 빨강 1 · 초록 4(지금은 아무것도 싣지 않으므로) |
| 〃 | 뽑지 못하면 머리글 없음 15 | 초록(지금도 없음) |
| 〃 | 방문 기록이 꺼져도 뽑음 2 | **빨강** 2 |
| 〃 | 다른 중계 넷에는 없음 · 채팅에는 이 하나만 | 초록 4 · **빨강** 1 |
| 〃 | 로그에 주소 없음 | 초록 |
| `src/features/chat/lib/chatStreamVisitor.test.ts` (새) | escalated 의 상태가 주인과 같음 7 — 그 가운데 4 는 리뷰 1차로 "글 · 출처 · 진행은 주인과 같고 `escalationClosed` 는 참" 으로 바뀜 | **빨강** 7 (68aabfe 에서는 escalationClosed 의 4 가 빨강) |
| 〃 | llm_unreachable 글 · claude_* 거절 글 16 | 초록(지금도 그렇다 — 구현 뒤에도 지켜야 하는 것) |
| `src/features/chat/ui/ChatPanelVisitorEscalation.test.tsx` (새) | 안내 · 꼬리표 2 | **빨강** 2 |
| 〃 | 꺼짐 글 · 거절 글 · 단추 없음 · 이력 · 빈 칸 안내문 15 | 초록 |
| `chatStreamEscalate.test.ts` (고침) | "주인이 아님 — escalated 는 무시" → "주인과 같은 안내 · 출처" | **빨강** |
| `ChatPanelEscalate.test.tsx` (고침) | 방문자 "escalated 뒤 답 → claude 글자 없음" → "꼬리표 Claude · 단추 없음" | **빨강** |
| `ChatPanelEscalateTiming.test.tsx` (고침) | "판정 전 escalated → 안내 · 꼬리표 없이" ×3 → "주인과 같은 안내 · 꼬리표" · "넘김 뒤 끊김 — 주인이 아님" → "주인과 같다" | **빨강** 4 |
| `ChatPanelEscalateTiming.test.tsx` (리뷰 1차 — 새) | 판정 보류 → escalated → error{claude_limit · claude_disabled · claude_busy · claude_timeout · claude_unavailable} → 판정 참 → 그 말풍선에 단추 없음 5 (답 done 으로 끝나는 경우는 원래의 "판정이 뒤에 참으로 옴" 이 지킨다) | 68aabfe 에서 **빨강** 5 |

## 돌리는 법
`export PATH=$HOME/.nvm/versions/node/v20.19.6/bin:$PATH && npx vitest run` (또는 `docker build --target test`).

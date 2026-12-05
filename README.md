# study-note-deploy-system-front

study-note 위키의 화면(Next.js BFF). backend의 콘텐츠·검색 API를 SSR로 소비한다.

- 구동(무중단 배포 구성 — 앱은 두 자리 `front-blue`·`front-green` 중 하나만 뜨고 nginx 가 11000 을 받는다): `.env`에 `BACKEND_URL`(`LOG_REDIS_URL` 선택) 지정 후
  `mkdir -p deploy/active && cp deploy/nginx/nginx.conf deploy/active/ && cp deploy/nginx/upstream-blue.conf deploy/active/upstream.conf && docker compose up -d --build front-blue nginx`
  - 이름 없이 `docker compose up -d` 를 하면 nginx 만 뜬다(자리는 이름을 지정해야 뜬다). `deploy/active/` 는 서버에만 있고 git 에 없다.
  - 배포·전환·수동 조작은 ci-cd 저장소 README 의 "무중단 배포" 절을 따른다.
  - 한계: 배포 직전에 열린 화면은 구 버전의 스크립트 파일을 요청하므로, 전환 뒤 일부 동작에서 새로 고침이 필요할 수 있다.
- 접속 기록(nginx — 루트 프로젝트 `docs/cross-cutting/plans/2026-11-25/traffic-map/communication-protocol.md` 3절): 요청마다 표준 출력에 JSON 한 줄(14칸, `service` 는 `front`). 접속 주소 · 쿼리 문자열 · 리퍼러 · User-Agent · 쿠키 · 인증 머리글은 싣지 않고, 경로는 첫 `?` 앞 1024자까지다. 오류 기록은 표준 오류(주소가 든다 — 수집하지 않는다). 도커 로그는 10MB × 3 으로 묶는다.
  - 요청 ID(`X-Request-Id`): 사설 대역 · 루프백에서 온 꼴(`^[A-Za-z0-9_-]{1,64}$`) 맞는 값만 믿고(엣지에서 온 연결도 아직 밖으로 본다 — 엣지 판정은 뒤의 작업에서 더한다), 아니면 nginx 가 새로 만들어 앱에 넘기고 응답 머리글로 돌려준다. 호출자(`X-Caller-Service`)도 사설 대역의 아는 이름만 그대로, 나머지는 `outside` 로 덮어써 넘긴다 — 지도 표시용이지 인증이 아니다.
  - 배포: 이 변경을 병합 · 배포한 뒤 서버에서 한 번 `docker compose up -d --force-recreate nginx` 로 nginx 컨테이너를 다시 만든다(설정이 이미 반영된 서버에서는 그냥 `up -d` 가 다시 만들지 않는다). 다시 만드는 수 초 동안 연결이 끊기고, 열려 있던 긴 연결(채팅 스트림 · SSE)도 끊긴다 — 쓰는 사람이 없는 때에 한다. 다시 만들면 (가) 로그 크기 제한(10MB × 3)이 그때 걸린다(설정 복사 · reload 로는 걸리지 않는다) (나) 이전 형식으로 쌓인 접속 기록(방문자 주소 · 쿼리가 든 줄)이 컨테이너의 로그와 함께 지워진다 (다) reload 뒤 옛 워커가 끝날 때까지(`worker_shutdown_timeout`) 쓰던 옛 형식의 줄도 로그와 함께 지워진다 (라) 포트의 IPv4 묶기도 이때 반영된다 — **엣지가 IPv6 로 붙고 있으면 끊기므로 먼저 확인한다**.
- 라우트: `/`(버킷) · `/wiki/<경로>`(폴더·주제 3탭) · `/search?q=` · `/api/search`(BFF) · `/api/sync`(Actions 중계) · `/api/visit`(방문 기록 — 아래) · `/recent`(최근 바뀐 글) · `/api/history/doc`(글의 변경 이력 중계) · `/api/doc`(분할 리더의 문서 중계 — 없는 `<경로>.md` 이고 `<경로>` 가 주제 · 폴더면 트리에서 대표 글을 찾아 답한다(답의 `data.path` 가 요청과 다를 수 있다 · 정답 글은 내지 않는다))
- 요청 ID(추적의 ID — 통신 규약 v1 §1.2): front 의 앱은 들어온 요청의 `X-Request-Id` 를 읽어 그 요청이 부르는 backend · alert · master 의 모든 호출에 같은 값을 싣는다(새로 만들지 않는다).
  - 읽는 한 곳: `shared/api/requestId.ts`(서버 전용) — `incomingRequestId(headers)` 는 머리글이 `^[A-Za-z0-9_-]{1,64}$` 이면 그 값, 없거나 꼴이 틀리면 새 값(`req-<16진 12자>`). 서버 컴포넌트는 `serverRequestId()`(`next/headers` — 요청 밖이면 새 값).
  - 나가는 호출: 쪽 `/` · `/wiki/…`(옛 판 `?at=` 의 트리 · 이력 · 그 판의 글 포함) · `/tree` · `/search` · `/recent` 는 한 번 읽어 그 쪽의 모든 `backendGet` 에 · route `doc` · `suggest` · `owner` · `history/doc`(트리 + 이력) · 퀴즈(공용 중계 `backendRelay`) · 채팅 셋(`chat` · `chat/history` · `chat/escalate` — `cookie` 옆에) · 배포 접수와 상태 조회(master) · sync(backend) · 알림 사건 접수와 헬스(alert).
  - 중계의 두 ID: 배포 · sync 의 본문 `request_id` 는 **일의 ID**(멱등 열쇠)다 — 본문은 받은 글자 그대로 넘기고 머리글로 올리지 않는다. 대신 추적의 ID 로 잇는 줄을 남긴다: `<추적 ID>:front:deploy relay job=<본문 request_id> -> <상태>`(sync 는 `sync relay job=…`, 실패는 `… job=<…> failed: …`). 본문의 값이 꼴에 맞지 않으면(글자가 아님 · 칸 없음 · JSON 아님 포함) `job=invalid`. 배포 상태 조회의 실패는 `deploy status relay job=<id> failed: …`.
  - 싣지 않는 것: 응답 머리글(front 의 nginx 가 낸다) · 방문 기록의 실패 줄(요청과 무관한 묶음 — 새 ID).
  - 방문자 주소(`X-Visitor-Address` — `shared/api/visitorAddressHeader.ts`): `/api/chat` 의 backend 호출만 싣는다(`chat/history` · `chat/escalate` · 공용 중계에는 없다). 값은 방문 기록과 같은 규칙(`VISITS_TRUSTED_PROXIES` — 아래 "방문 기록")으로 뽑은 주소이고, 뽑지 못하면 머리글 없이 그대로 중계한다. 브라우저가 보낸 같은 이름의 머리글은 버린다. 주소는 로그에 남기지 않는다.
  - 호출자 머리글(통신 규약 §2.2): 위의 나가는 호출(서버 쪽 — 브라우저의 호출 · Redis 는 아니다)마다 `X-Caller-Service: front` 를 하나 싣는다. 값은 코드의 상수(`shared/api/callerService.ts`)이고 설정이나 들어온 요청의 `X-Caller-Service` 에서 읽지 않는다 — 받는 쪽 nginx 가 접속 기록의 부른 쪽으로만 쓴다(인증이 아니다).
  - **전제**: 바깥에서 온 `X-Request-Id` 는 front 의 nginx 가 버리고 새로 만든다(T4 의 nginx 설정 — 통신 규약 §1.3). 앱은 nginx 가 넘긴 값을 믿으므로 **T4 의 nginx 설정이 함께 나가야 한다**(그 전에는 브라우저가 고른 꼴 맞는 값이 그대로 이어진다). 앱의 포트(11001 · 11002)는 루프백에만 게시돼 바깥에서 직접 닿지 않는다.
- 공부 기록(퀴즈): 방문자에 매인 호출은 브라우저 → front `/api/quiz/…` → backend 로 가고 방문자는 쿠키로만 정해진다.
  - 저장하는 것: 이 브라우저의 퀴즈 기록(쓴 답과 채점)과 문서 질문 대화(서버) · 브라우저를 구분하는 값(쿠키). 퀴즈 기록은 마지막 방문부터 1년, 대화는 마지막 대화부터 7일 뒤에 지워진다 — 모든 화면의 푸터에 같은 고지가 있다.
  - 지우기: 푸터의 "내 기록 지우기" → `GET /api/quiz/my-records`(지워질 수)를 보이고 확인 → `DELETE /api/quiz/my-records`(퀴즈 기록과 대화 이력 · 두 쿠키 만료). 반만 지워지면 남은 쪽을 알린다. 다른 사이트의 화면이 보낸 DELETE(`Sec-Fetch-Site: cross-site`·`same-site`)는 403 으로 거절한다.
  - 첫 화면의 "오늘 복습할 것"은 브라우저가 `GET /api/quiz/review` 로 부른다(서버 렌더는 부르지도 기다리지도 않는다).
  - 중계(`shared/api/backendRelay.ts`)의 모든 응답은 `Cache-Control: private, no-store`(backend 가 준 값은 버린다). 요청 본문은 64KB 까지 — 넘으면 backend 를 부르지 않고 413, 본문 읽기와 backend 호출을 합쳐 10초 기한(본문이 늦으면 408, backend 가 늦으면 503).
  - 채점이 404 `visitor_unknown`·`attempt_not_found` 로 거절되면 화면은 "이 브라우저는 기록을 이어 갈 수 없습니다 — 쿠키가 꺼져 있거나 기록을 지웠습니다"를 알리고 그 질문의 채점 단추를 막는다(다음 질문으로는 간다).
- 방문 기록: 화면 경로(`/` · `/search` · `/tree` · `/wiki/…`)가 바뀔 때마다 브라우저(`features/visit/ui/VisitBeacon` — 뿌리 레이아웃에 하나)가 `POST /api/visit` 를 한 번 보내고, front 가 Redis 스트림(`VISITS_STREAM`, 기본 `visits`)에 한 줄을 넣는다. 관측 서버가 모아 90일 보관한다.
  - 고지: 기록이 켜진 배포(`features/visit/lib/visitRecordingSettings.ts` 의 `visitRecordingOn` — `/api/visit` 와 같은 판정)에서만 모든 쪽의 푸터에 방문 기록의 고지 한 줄(`SiteFooter` 의 `VISIT_NOTICE` — 문장은 그 한 곳)을 서버가 그린다. 꺼진 배포에서는 없다.
  - 환경 변수: `VISITS_REDIS_URL`(방문 스트림의 Redis) · `VISITS_STREAM` · `VISITS_TRUSTED_PROXIES`(엣지의 주소 또는 대역 `주소/자릿수`, 쉼표로 가름 — 값은 배포 `.env` 에만). 믿는 프록시는 글자가 아니라 주소로 비교한다(IPv6 의 다른 표기 · `::ffff:` 로 싼 IPv4 도 같은 주소). front 의 nginx 가 보는 연결 주소가 엣지가 아니라 도커의 게이트웨이인 배포라면 방문 기록에는 그 대역(예: 도커 네트워크의 `/16`)도 넣어야 하지만, 그러면 아래 경고의 우회가 열린다 — 그런 배포에서는 backend 의 방문자 한도(`CLAUDE_VISITOR_DAILY_*`)를 0 으로 꺼 둔다. **믿는 프록시에는 엣지 · 도커 게이트웨이처럼 좁은 주소 · 대역만 적는다 — 방문자의 주소가 그 대역에 들면 그 방문자는 `X-Forwarded-For` 의 왼쪽 칸을 꾸밀 수 있다(사설 대역 전체 · 모든 주소를 넣지 않는다 — 자릿수 `/0` 과 앞에 0 이 붙은 자릿수는 틀린 항목으로 버린다).** **`VISITS_REDIS_URL` 이 없거나, `VISITS_TRUSTED_PROXIES` 가 비면(꼴이 틀린 항목뿐인 것 포함) 기록하지 않는다.**
  - `VISITS_TRUSTED_PROXIES` 는 채팅의 방문자 주소(`X-Visitor-Address` — 위 "요청 ID")에도 쓰인다(`VISITS_REDIS_URL` 과 무관). 비면 방문자의 질문은 Claude 로 넘어가지 않는다. **경고**: 엣지가 아닌 대역(도커 게이트웨이 · 사설 대역)을 넣으면 그 대역으로 들어온 연결이 `X-Forwarded-For` 를 꾸며 방문자별 한도(backend 의 한 주소 하루 한도)를 우회할 수 있다 — 엣지의 주소만 넣는다.
  - 설정의 알림(뜬 뒤 첫 요청에서 각각 한 번, 해당하는 것만 이 차례로): `visit recording off: VISITS_REDIS_URL is empty` → `visit trusted proxies ignored: <수> invalid`(꼴이 틀려 버린 항목의 수 — 값은 싣지 않는다) → `visit recording off: VISITS_TRUSTED_PROXIES is empty`(엣지의 주소 하나로 모든 방문자가 조용히 세어지지 않게 끈다).
  - 전제: 엣지가 방문자의 주소를 `X-Forwarded-For` 에 넣어 넘긴다. front 의 nginx 가 연결 주소(엣지)를 맨 끝에 덧붙이고, front 는 오른쪽부터 읽어 믿는 프록시를 건너뛴 첫 칸을 방문자 주소로 쓴다(그 앞 칸은 방문자가 꾸밀 수 있어 보지 않는다). 그 칸이 주소 꼴이 아니면 그 방문은 버린다.
  - 남기는 것: 시각(스트림 ID) · 경로(`?` · `#` · `;` 뒤를 자르고 한 번 풀어 빈칸은 `%20`, `%` 는 `%25` 로 — 풀어도 `%3F` · `%23` · `%3B` 가 남은 경로는 버린다) · 화면 종류 · 들어온 곳의 호스트 · 기기 갈래(`desktop`/`mobile`/`bot`) · 그날의 구분값(`sha256(그날의 소금|주소|기기)` — 소금은 Redis `visits:salt:<서울 날짜>`, 다음 서울 자정에 만료) · **주소 원문**. 남기지 않는 것: User-Agent 원문 · 쿼리 문자열(검색어) · 쿠키(읽지 않는다).
  - 응답은 어떤 경우든 같은 204 · 빈 본문 · `no-store` 이고 Redis 를 기다리지 않는다. 받는 것: 매체 종류 `text/plain` · `application/json`, 본문 4096바이트 · 1초까지, `Sec-Fetch-Site` 가 `same-origin` 이거나 없을 때, 주소마다 60초에 30번까지. 실패는 `visit record failed: <salt_unavailable|stream_write_failed> n=<수>` 만(주소 · 경로 · 오류 글 없음) — `salt_unavailable` 은 그날의 소금을 읽지도 만들지도 못해 버린 방문, `stream_write_failed` 는 스트림에 넣지 못한 방문이다. 종류마다 따로, 창이 닫혀 있을 때의 첫 실패는 곧바로 `n=1`, 그 뒤 60초 창 안의 실패는 모아 창이 끝날 때 `n=<모인 수>` 한 줄(모인 것이 없으면 줄 없이 창을 닫는다). 정상 기록에는 로그가 없다. 소금은 먼저 읽고 없을 때만 만든다(Redis 의 쓰기가 막혀도 이미 있는 소금은 얻는다).
- 주인 판정(Claude 단추): 채팅 패널의 "더 정확한 답변 (Claude)" 단추와 "아래 Claude 버튼으로" 안내는 **사이트의 주인에게만** 보인다. 판정은 backend 가 서명한 쿠키(`study_owner` — HttpOnly)로 하고, front 는 묻기만 한다.
  - 패널이 그려질 때(문서를 옮길 때마다) 브라우저가 front 의 `GET /api/owner` 를 부르고, 그 경로가 브라우저의 `Cookie` 만(그 밖의 머리글은 넘기지 않는다) backend 의 `GET /api/owner` 로 옮긴다. 응답은 언제나 200 `{success:true, data:{owner}}` · `no-store` 이고 Set-Cookie 를 옮기지 않는다.
  - 닫힌 쪽: backend 가 200 으로 `owner:true` 를 줄 때만 주인이다 — 답을 기다리는 동안 · 실패 · 꼴이 틀린 답 · 2초 초과는 주인이 아니다. 주인이 아니면 단추는 DOM 에 없고(숨김이 아니라 없음) 꺼졌을 때의 문구는 "로컬 모델 서버가 꺼져 있어요. 잠시 후 다시 시도해주세요."다. 주인 여부는 서버 렌더 · 저장소 · URL 에 남기지 않는다.
  - 단추를 거짓으로 띄워도 `POST /api/chat/escalate` 는 backend 가 403 `owner_only` 로 막는다 — 그러면 패널은 "이 브라우저는 주인으로 표시되어 있지 않아요."를 보이고 단추를 거둔다.
  - 켜는 법: 어드민의 "이 브라우저를 주인으로 표시"(어드민과 사이트가 함께 속한 상위 도메인에 쿠키를 심는다 — 수명 30일).
- Claude 로 넘김: 로컬 모델에 연결되지 못하면 backend 가 주인의 질문과 한도 안의 방문자의 질문(방문자 주소 — 위 "요청 ID")을 Claude 로 자동으로 넘기고, 채팅 스트림에 이벤트 둘을 더한다 — `escalated{}`(넘김) · `truncated{}`(답이 잘림). front 의 `/api/chat` · `/api/chat/history` · `/api/chat/escalate` 는 바꾸지 않고 그대로 옮긴다.
  - 화면(`features/chat/lib/chatStream.ts` · `ChatPanel`): `escalated` 가 오면 말풍선이 "로컬 모델이 꺼져 있어 Claude 가 답합니다 · 수십 초 걸릴 수 있어요"와 꼬리표 "Claude" 로 바뀌고, 답 글자가 그 문구를 대신한다. `truncated` 면 답 끝에 "(답이 길어 뒷부분이 잘렸어요)" 한 줄. 주인이 아닌 화면(방문자)도 같은 안내 · 꼬리표 · 답을 본다. "더 정확한 답변 (Claude)" 단추는 주인에게만 있다. 넘긴 뒤 `claude_*` 거절이 오면 주인이 아닌 화면은 일반 실패 문구를 보인다(꼬리표 없음 · Claude 를 말하지 않는다).
  - 넘기지 못한 까닭(자동 넘김의 `error{code}` · 단추의 응답 — 꼬리표 없음): `claude_limit` "오늘 Claude 답변을 다 썼어요." · `claude_disabled` "지금은 Claude 답변을 꺼 두었어요." · `claude_busy` "Claude 가 다른 질문에 답하는 중이에요. 잠시 후 다시 시도해주세요." · `claude_timeout` · `claude_unavailable` · 단추의 `escalate_failed` "Claude 도 응답하지 못했어요." `escalate_unavailable` · `owner_only` · 그 밖은 앞의 문구 그대로, 단추의 응답이 JSON 이 아니거나 닿지 못하면 "Claude 응답에 실패했습니다."로 끝나고 입력이 다시 열린다.
  - 거절 뒤의 단추: `claude_limit` · `claude_disabled` 뒤에는 "더 정확한 답변 (Claude)" 단추가 없다(다시 눌러도 같은 거절) · `claude_busy` · `claude_timeout` · `claude_unavailable` · `escalate_failed` 뒤에는 다시 있다. Claude 의 답 뒤에는 단추가 없다.
  - 이력: 항목의 `source` 가 정확히 `"claude"` 일 때만 꼬리표를 그린다(새로 고친 뒤에도) — 다른 값은 꼬리표 없음.
  - 판정 전의 물음: 이벤트는 **받는 순간**의 주인 여부로 읽는다(스트림을 시작할 때 잡아 두지 않는다 — 주인 판정이 스트림 도중 오면 그 뒤의 `escalated` 를 받아들인다). `escalated` 를 받은 순간 주인이 아니면(판정 전 · 실패 · 방문자) 안내 · 꼬리표는 주인과 같되 **그 말풍선에는 단추를 내지 않는다** — 판정이 뒤늦게 참이 되어도, 그 뒤 `claude_*` 거절로 끝나도, 답으로 끝나도. 꺼짐 문구(`llm_unreachable`)도 받는 순간의 주인 여부로 고른다.
  - 넘김 뒤의 끊김: `escalated` 뒤 끝 표시 없이 닫히거나 `claude_*` 가 아닌 오류로 끝나면 — 답 글자가 왔으면 꼬리표를 남기고, 없었으면 일반 실패 문구로 — 글 끝에 "(연결이 끊겼어요 — 새로 고치면 Claude 의 답이 보일 수 있어요)" 한 줄을 붙이고 그 말풍선에는 단추를 내지 않는다(backend 는 답을 이력에 먼저 쓰고 보낸다 — 한도를 쓴 답이 이미 있을 수 있다). 주인이 아니어도 같다. `claude_*` 의 거절은 위의 규칙 그대로.
- 분할 리더의 질문 · 채팅(`PaneReader`): 글 안의 링크로 B 글을 열면 오른쪽 창이 세로 두 단이 된다 — 위는 B 글(안에서 스크롤), 아래는 `질문 | 채팅` 탭(창의 약 45%). 창은 머리띠 아래 화면 높이에 붙고, 왼쪽 A 글은 지금처럼 쪽 스크롤. 좁은 화면(<720)은 맨 위 창 하나에 같은 두 단. 글을 불러오는 동안 · 오류면 탭이 없다.
  - 질문: 퀴즈가 되는 글(`cs/` · `playground/` 아래의 `1-question.md` · `2-summary.md` — 주제 값은 부모 폴더)마다 단추(A → B), 처음은 B(안 되면 A). 둘 다 안 되면 탭은 채팅 하나.
  - 채팅: 기록은 B 글에 붙고, `POST /api/chat` · `/api/chat/escalate` 의 본문에 함께 보는 글 `companion_doc_path` = A 를 싣는다(함께 보는 글이 없는 채팅은 그 칸을 싣지 않는다 — 지금과 같다). 분할 중에는 오른쪽 채팅 열을 그리지 않고 Ctrl+/ 도 열지 않는다 — 창을 닫으면 돌아온다.
- 최근 바뀐 글 `/recent`(머리의 링크): 서버가 backend `GET /api/history/recent` 와 트리를 받아 날짜(서울)마다 커밋의 시각 · 제목 · 바뀐 글의 링크를 보인다. **지금 트리에 있고 정답이 아닌 글만**(숨김 폴더 · 지운 글 · 정답 글은 빠진다 — `features/wiki/lib/tree.ts` 의 `openableDoc`) 싣고, 보이는 글이 없는 커밋은 통째로 뺀다. 커밋 30개 · 커밋당 글 50개까지. 제목은 글로만 그리고 메일 주소는 `[메일 가림]` · 제어 문자는 빼고 200자에서 자른다. 글쓴이 · 본문은 보이지 않는다. 불러오지 못하면 쪽은 서고 안내만, 이력을 다 갖지 않았으면(`complete:false`) 그렇다고 알린다. 쪽은 요청마다 그린다(최근 변경은 backend 가 동기화 때 한 번 계산해 쥔다).
- 글의 변경 이력(cs 주제 화면의 끝, "변경 이력"): 정리 글의 이력만 — 정답 글의 이력은 열지 않는다. 접힌 채로 시작하고 펼 때 한 번 front 의 중계 `GET /api/history/doc?path=` 를 부른다.
  - 중계: 경로의 꼴이 틀리면 422(backend 를 부르지 않는다) · 트리에 없는 글 · 정답 글은 404 · 판은 100개 · 칸은 sha · at · title · path 넷만(backend 의 상태 문구는 싣지 않는다). backend 의 404 · 422 는 그대로, 그 밖은 503 `content_unavailable`. 응답은 성공 · 오류 모두 `cache-control: no-store`(브라우저 · 공유 캐시에 맡기지 않는다 — backend 는 아래의 서버 쥠이 지킨다).
  - 쥠(`features/history/lib/historyCache.ts` — 중계와 옛 판 보기가 같이 쓴다): 성공하고 `complete:true` 인 이력만 글마다 60초(동시 요청은 하나로 모은다 · 실패와 `complete:false` 는 쥐지 않는다). 옛 판의 글은 (판, 경로)로 쥔다. 둘 다 수에 상한이 있어 넘으면 비운다.
  - 옛 판 `/wiki/<지금 글>?at=<커밋 40자>`: `at` 은 소문자 16진 40자 하나이고 **그 글의 이력에 있는 판**이어야 한다(트리 · 블롭의 ID · 다른 글의 커밋은 404). 그 판의 경로(이름이 바뀌었으면 옛 이름)로 backend `/api/doc?path=&at=` 를 읽는다. 그 판이 정답 글이면 404 — 판정은 읽은 답의 `doc_kind`(쥔 답도 매번 본다)이고, 판의 파일 이름이 정답의 이름(`3-answer.md` · 옛 규약의 `analyze.md`)이면 backend 를 부르기 전에 404. 띠 "옛 판을 보고 있습니다" · "지금 판으로", 퀴즈 · 채팅은 없다. `noindex, nofollow` 이고 canonical 은 지금 판. 분할 리더의 문서 중계 `/api/doc` 은 `at` 을 backend 로 옮기지 않는다.
  - 알려진 한계: 쥠은 자리(프로세스)마다 따로다 — blue/green 두 자리가 함께 뜨는 동안은 backend 를 자리마다 한 번씩 부른다. 이력 중계와 옛 판 보기는 요청마다 트리를 부른다. 문서 중계 `/api/doc` 도 없는 `<경로>.md` 를 대표 글로 다시 찾을 때 트리를 한 번 부른다.

## 임포트 정책 (2026-08-29 확정)

**절대경로(`@/...`)만 사용한다** — 같은 폴더 안이라도 상대 임포트 금지.
파일 이동 리팩토링이 임포트를 깨뜨리지 못하게 하기 위한 정책(실측: features 재편 때
상대 임포트만 3회에 걸쳐 빌드를 깨뜨림).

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
- 라우트: `/`(버킷) · `/wiki/<경로>`(폴더·주제 3탭) · `/search?q=` · `/api/search`(BFF) · `/api/sync`(Actions 중계)
- requestId: **진입 서버(front)가 발행**해 X-Request-Id로 backend에 전달 (로그 규약 v2)
- 공부 기록(퀴즈): 방문자에 매인 호출은 브라우저 → front `/api/quiz/…` → backend 로 가고 방문자는 쿠키로만 정해진다.
  - 저장하는 것: 이 브라우저의 퀴즈 기록(쓴 답과 채점)과 문서 질문 대화(서버) · 브라우저를 구분하는 값(쿠키). 퀴즈 기록은 마지막 방문부터 1년, 대화는 마지막 대화부터 7일 뒤에 지워진다 — 모든 화면의 푸터에 같은 고지가 있다.
  - 지우기: 푸터의 "내 기록 지우기" → `GET /api/quiz/my-records`(지워질 수)를 보이고 확인 → `DELETE /api/quiz/my-records`(퀴즈 기록과 대화 이력 · 두 쿠키 만료). 반만 지워지면 남은 쪽을 알린다. 다른 사이트의 화면이 보낸 DELETE(`Sec-Fetch-Site: cross-site`·`same-site`)는 403 으로 거절한다.
  - 첫 화면의 "오늘 복습할 것"은 브라우저가 `GET /api/quiz/review` 로 부른다(서버 렌더는 부르지도 기다리지도 않는다).
  - 중계(`shared/api/backendRelay.ts`)의 모든 응답은 `Cache-Control: private, no-store`(backend 가 준 값은 버린다). 요청 본문은 64KB 까지 — 넘으면 backend 를 부르지 않고 413, 본문 읽기와 backend 호출을 합쳐 10초 기한(본문이 늦으면 408, backend 가 늦으면 503).
  - 채점이 404 `visitor_unknown`·`attempt_not_found` 로 거절되면 화면은 "이 브라우저는 기록을 이어 갈 수 없습니다 — 쿠키가 꺼져 있거나 기록을 지웠습니다"를 알리고 그 질문의 채점 단추를 막는다(다음 질문으로는 간다).

## 임포트 정책 (2026-08-29 확정)

**절대경로(`@/...`)만 사용한다** — 같은 폴더 안이라도 상대 임포트 금지.
파일 이동 리팩토링이 임포트를 깨뜨리지 못하게 하기 위한 정책(실측: features 재편 때
상대 임포트만 3회에 걸쳐 빌드를 깨뜨림).

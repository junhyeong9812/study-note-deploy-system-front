# study-note-deploy-system-front

study-note 위키의 화면(Next.js BFF). backend의 콘텐츠·검색 API를 SSR로 소비한다.

- 구동(무중단 배포 구성 — 앱은 두 자리 `front-blue`·`front-green` 중 하나만 뜨고 nginx 가 11000 을 받는다): `.env`에 `BACKEND_URL`(`LOG_REDIS_URL` 선택) 지정 후
  `mkdir -p deploy/active && cp deploy/nginx/nginx.conf deploy/active/ && cp deploy/nginx/upstream-blue.conf deploy/active/upstream.conf && docker compose up -d --build front-blue nginx`
  - 이름 없이 `docker compose up -d` 를 하면 nginx 만 뜬다(자리는 이름을 지정해야 뜬다). `deploy/active/` 는 서버에만 있고 git 에 없다.
  - 배포·전환·수동 조작은 ci-cd 저장소 README 의 "무중단 배포" 절을 따른다.
  - 한계: 배포 직전에 열린 화면은 구 버전의 스크립트 파일을 요청하므로, 전환 뒤 일부 동작에서 새로 고침이 필요할 수 있다.
- 라우트: `/`(버킷) · `/wiki/<경로>`(폴더·주제 3탭) · `/search?q=` · `/api/search`(BFF) · `/api/sync`(Actions 중계) · `/recent`(최근 바뀐 글) · `/api/history/doc`(글의 변경 이력 중계)
- requestId: **진입 서버(front)가 발행**해 X-Request-Id로 backend에 전달 (로그 규약 v2)
- 공부 기록(퀴즈): 방문자에 매인 호출은 브라우저 → front `/api/quiz/…` → backend 로 가고 방문자는 쿠키로만 정해진다.
  - 저장하는 것: 이 브라우저의 퀴즈 기록(쓴 답과 채점)과 문서 질문 대화(서버) · 브라우저를 구분하는 값(쿠키). 퀴즈 기록은 마지막 방문부터 1년, 대화는 마지막 대화부터 7일 뒤에 지워진다 — 모든 화면의 푸터에 같은 고지가 있다.
  - 지우기: 푸터의 "내 기록 지우기" → `GET /api/quiz/my-records`(지워질 수)를 보이고 확인 → `DELETE /api/quiz/my-records`(퀴즈 기록과 대화 이력 · 두 쿠키 만료). 반만 지워지면 남은 쪽을 알린다. 다른 사이트의 화면이 보낸 DELETE(`Sec-Fetch-Site: cross-site`·`same-site`)는 403 으로 거절한다.
  - 첫 화면의 "오늘 복습할 것"은 브라우저가 `GET /api/quiz/review` 로 부른다(서버 렌더는 부르지도 기다리지도 않는다).
  - 중계(`shared/api/backendRelay.ts`)의 모든 응답은 `Cache-Control: private, no-store`(backend 가 준 값은 버린다). 요청 본문은 64KB 까지 — 넘으면 backend 를 부르지 않고 413, 본문 읽기와 backend 호출을 합쳐 10초 기한(본문이 늦으면 408, backend 가 늦으면 503).
  - 채점이 404 `visitor_unknown`·`attempt_not_found` 로 거절되면 화면은 "이 브라우저는 기록을 이어 갈 수 없습니다 — 쿠키가 꺼져 있거나 기록을 지웠습니다"를 알리고 그 질문의 채점 단추를 막는다(다음 질문으로는 간다).
- 최근 바뀐 글 `/recent`(머리의 링크): 서버가 backend `GET /api/history/recent` 와 트리를 받아 날짜(서울)마다 커밋의 시각 · 제목 · 바뀐 글의 링크를 보인다. **지금 트리에 있고 정답이 아닌 글만**(숨김 폴더 · 지운 글 · 정답 글은 빠진다 — `features/wiki/lib/tree.ts` 의 `openableDoc`) 싣고, 보이는 글이 없는 커밋은 통째로 뺀다. 커밋 30개 · 커밋당 글 50개까지. 제목은 글로만 그리고 메일 주소는 `[메일 가림]` · 제어 문자는 빼고 200자에서 자른다. 글쓴이 · 본문은 보이지 않는다. 불러오지 못하면 쪽은 서고 안내만, 이력을 다 갖지 않았으면(`complete:false`) 그렇다고 알린다. 쪽은 요청마다 그린다(최근 변경은 backend 가 동기화 때 한 번 계산해 쥔다).
- 글의 변경 이력(cs 주제 화면의 끝, "변경 이력"): 정리 글의 이력만 — 정답 글의 이력은 열지 않는다. 접힌 채로 시작하고 펼 때 한 번 front 의 중계 `GET /api/history/doc?path=` 를 부른다.
  - 중계: 경로의 꼴이 틀리면 422(backend 를 부르지 않는다) · 트리에 없는 글 · 정답 글은 404 · 판은 100개 · 칸은 sha · at · title · path 넷만(backend 의 상태 문구는 싣지 않는다). backend 의 404 · 422 는 그대로, 그 밖은 503 `content_unavailable`. 응답은 성공 · 오류 모두 `cache-control: no-store`(브라우저 · 공유 캐시에 맡기지 않는다 — backend 는 아래의 서버 쥠이 지킨다).
  - 쥠(`features/history/lib/historyCache.ts` — 중계와 옛 판 보기가 같이 쓴다): 성공하고 `complete:true` 인 이력만 글마다 60초(동시 요청은 하나로 모은다 · 실패와 `complete:false` 는 쥐지 않는다). 옛 판의 글은 (판, 경로)로 쥔다. 둘 다 수에 상한이 있어 넘으면 비운다.
  - 옛 판 `/wiki/<지금 글>?at=<커밋 40자>`: `at` 은 소문자 16진 40자 하나이고 **그 글의 이력에 있는 판**이어야 한다(트리 · 블롭의 ID · 다른 글의 커밋은 404). 그 판의 경로(이름이 바뀌었으면 옛 이름)로 backend `/api/doc?path=&at=` 를 읽는다. 그 판이 정답 글이면 404 — 판정은 읽은 답의 `doc_kind`(쥔 답도 매번 본다)이고, 판의 파일 이름이 정답의 이름(`3-answer.md` · 옛 규약의 `analyze.md`)이면 backend 를 부르기 전에 404. 띠 "옛 판을 보고 있습니다" · "지금 판으로", 퀴즈 · 채팅은 없다. `noindex, nofollow` 이고 canonical 은 지금 판. 분할 리더의 문서 중계 `/api/doc` 은 `at` 을 backend 로 옮기지 않는다.
  - 알려진 한계: 쥠은 자리(프로세스)마다 따로다 — blue/green 두 자리가 함께 뜨는 동안은 backend 를 자리마다 한 번씩 부른다. 이력 중계와 옛 판 보기는 요청마다 트리를 부른다.

## 임포트 정책 (2026-08-29 확정)

**절대경로(`@/...`)만 사용한다** — 같은 폴더 안이라도 상대 임포트 금지.
파일 이동 리팩토링이 임포트를 깨뜨리지 못하게 하기 위한 정책(실측: features 재편 때
상대 임포트만 3회에 걸쳐 빌드를 깨뜨림).

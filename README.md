# study-note-deploy-system-front

study-note 위키의 화면(Next.js BFF). backend의 콘텐츠·검색 API를 SSR로 소비한다.

- 구동(무중단 배포 구성 — 앱은 두 자리 `front-blue`·`front-green` 중 하나만 뜨고 nginx 가 11000 을 받는다): `.env`에 `BACKEND_URL`(`LOG_REDIS_URL` 선택) 지정 후
  `mkdir -p deploy/active && cp deploy/nginx/nginx.conf deploy/active/ && cp deploy/nginx/upstream-blue.conf deploy/active/upstream.conf && docker compose up -d --build front-blue nginx`
  - 이름 없이 `docker compose up -d` 를 하면 nginx 만 뜬다(자리는 이름을 지정해야 뜬다). `deploy/active/` 는 서버에만 있고 git 에 없다.
  - 배포·전환·수동 조작은 ci-cd 저장소 README 의 "무중단 배포" 절을 따른다.
  - 한계: 배포 직전에 열린 화면은 구 버전의 스크립트 파일을 요청하므로, 전환 뒤 일부 동작에서 새로 고침이 필요할 수 있다.
- 라우트: `/`(버킷) · `/wiki/<경로>`(폴더·주제 3탭) · `/search?q=` · `/api/search`(BFF) · `/api/sync`(Actions 중계)
- requestId: **진입 서버(front)가 발행**해 X-Request-Id로 backend에 전달 (로그 규약 v2)
- 공부 기록(퀴즈): 방문자에 매인 호출은 브라우저 → front `/api/quiz/…` → backend 로 가고 방문자는 쿠키로만 정해진다.
  - 저장하는 것: 이 브라우저의 퀴즈 기록(쓴 답과 채점)과 문서 질문 대화(서버) · 브라우저를 구분하는 값(쿠키). 퀴즈 기록은 마지막 방문부터 1년, 대화는 마지막 대화부터 7일 뒤에 지워진다 — 모든 화면의 푸터에 같은 고지가 있다.
  - 지우기: 푸터의 "내 기록 지우기" → `GET /api/quiz/my-records`(지워질 수)를 보이고 확인 → `DELETE /api/quiz/my-records`(퀴즈 기록과 대화 이력 · 두 쿠키 만료). 반만 지워지면 남은 쪽을 알린다. 다른 사이트의 화면이 보낸 DELETE(`Sec-Fetch-Site: cross-site`·`same-site`)는 403 으로 거절한다.
  - 첫 화면의 "오늘 복습할 것"은 브라우저가 `GET /api/quiz/review` 로 부른다(서버 렌더는 부르지도 기다리지도 않는다).

## 임포트 정책 (2026-08-29 확정)

**절대경로(`@/...`)만 사용한다** — 같은 폴더 안이라도 상대 임포트 금지.
파일 이동 리팩토링이 임포트를 깨뜨리지 못하게 하기 위한 정책(실측: features 재편 때
상대 임포트만 3회에 걸쳐 빌드를 깨뜨림).

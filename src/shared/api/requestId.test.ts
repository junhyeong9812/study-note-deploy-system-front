import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * ⑬ T2 — 추적의 ID 를 읽는 한 곳(통신 규약 §1.2 · §1.3). nginx 가 앱으로 넘기는 `X-Request-Id` 는 이미 nginx 가 정한 값이다
 * (바깥의 값은 nginx 가 버린다 — T4 의 `proxy_set_header X-Request-Id $protocol_request_id`). 앱은 그 값을 믿되 꼴은 다시 본다.
 * 고정하는 계약(`@/shared/api/requestId`):
 * - `incomingRequestId(headers: Headers): string` — 머리글 `X-Request-Id`(대소문자 무관)가 `^[A-Za-z0-9_-]{1,64}$` 이면 그 값,
 *   없거나 꼴이 틀리면(빈 값 · 65자 · `:` · 빈칸 · 점 · 쉼표로 이은 두 값 · CR/LF 를 흉내 낸 글자) 새 값 = 지금의 `newRequestId()` 꼴 `req-<16진 12자>`
 *   (규약의 꼴 안이다 — 하이픈 · 소문자 16진).
 * - `serverRequestId(): Promise<string>` — 서버 컴포넌트용. `next/headers` 의 `headers()` 로 같은 규칙. 요청 밖이라 `headers()` 가 던지면 새 값.
 */

const nextHeaders = vi.hoisted(() => ({ current: null as Headers | null, throws: false }));
vi.mock("next/headers", () => ({
  headers: async () => {
    if (nextHeaders.throws) throw new Error("`headers` was called outside a request scope");
    return nextHeaders.current ?? new Headers();
  },
}));

import { incomingRequestId, serverRequestId } from "./requestId";

const NEW_ID = /^req-[0-9a-f]{12}$/;
const PROTOCOL = /^[A-Za-z0-9_-]{1,64}$/;

afterEach(() => { nextHeaders.current = null; nextHeaders.throws = false; });

describe("incomingRequestId — 들어온 추적의 ID", () => {
  it.each([
    ["nginx 의 16진 32자", "0123456789abcdef0123456789abcdef"],
    ["한 글자", "a"],
    ["64자", "A".repeat(64)],
    ["밑줄 · 하이픈 · 대문자", "Trace_ID-01"],
    ["지금 front 의 꼴", "req-0123456789ab"],
  ])("꼴에 맞으면(%s) 그 값", (_label, value) => {
    expect(incomingRequestId(new Headers({ "x-request-id": value }))).toBe(value);
  });

  it("머리글 이름은 대소문자 무관", () => {
    expect(incomingRequestId(new Headers({ "X-REQUEST-ID": "trace01" }))).toBe("trace01");
    expect(incomingRequestId(new Headers({ "X-Request-Id": "trace02" }))).toBe("trace02");
  });

  it.each([
    ["없음", null],
    ["빈 값", ""],
    ["65자", "A".repeat(65)],
    ["쌍점(로그의 구분자)", "abc:def"],
    ["빈칸", "abc def"],
    ["점", "abc.def"],
    ["두 값(쉼표)", "abc, def"],
    ["CR/LF 를 흉내 낸 글자", "abc\\r\\nX-Injected: 1"],
    ["퍼센트로 쓴 줄바꿈", "abc%0d%0aX-Injected"],
    ["한글", "추적"],
  ])("꼴이 틀리면(%s) 새 값 — 규약의 꼴 안", (_label, value) => {
    const headers = new Headers();
    if (value !== null) {
      try { headers.set("x-request-id", value); } catch { /* 머리글에 실을 수 없는 글자 — 없는 것과 같다 */ }
    }
    const id = incomingRequestId(headers);
    expect(id).toMatch(NEW_ID);
    expect(id).toMatch(PROTOCOL);
    expect(id).not.toBe(value);
  });

  it("새 값은 부를 때마다 다르다", () => {
    expect(incomingRequestId(new Headers())).not.toBe(incomingRequestId(new Headers()));
  });
});

describe("serverRequestId — 서버 컴포넌트", () => {
  it("next/headers 의 X-Request-Id 가 꼴에 맞으면 그 값", async () => {
    nextHeaders.current = new Headers({ "x-request-id": "trace-from-nginx_01" });
    expect(await serverRequestId()).toBe("trace-from-nginx_01");
  });

  it("꼴이 틀리면 새 값", async () => {
    nextHeaders.current = new Headers({ "x-request-id": "bad:value" });
    expect(await serverRequestId()).toMatch(NEW_ID);
  });

  it("요청 밖이라 headers() 가 던지면 새 값(던지지 않는다)", async () => {
    nextHeaders.throws = true;
    expect(await serverRequestId()).toMatch(NEW_ID);
  });
});

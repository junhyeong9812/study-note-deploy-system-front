// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error — @types/react-dom 을 두지 않는다
import { renderToStaticMarkup } from "react-dom/server";
import { backendRejection, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";

/* 저장하는 정보의 안내 — 로그인하지 않아도, 스크립트가 없어도 읽히는 글에 있어야 하는 사실들 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/data-notice",
  useSearchParams: () => new URLSearchParams(),
}));

const PAGE = join(dirname(fileURLToPath(import.meta.url)), "page.tsx");
const ISSUES_ADDRESS = "https://github.com/junhyeong9812/study-note/issues";

let calls: BackendCall[];
beforeEach(() => {
  ({ calls } = fakeFrontRoutes(() => backendRejection(503, "backend_unreachable")));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** 서버가 그린 HTML 의 본문 — 브라우저의 스크립트가 채우는 글은 들지 않는다 */
async function openNotice(): Promise<HTMLElement> {
  expect(existsSync(PAGE), "안내 쪽이 없다").toBe(true);
  const { default: DataNoticePage } = await import(/* @vite-ignore */ PAGE);
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(await DataNoticePage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  return container.querySelector("main") ?? container;
}
const textOf = (element: HTMLElement) => (element.textContent ?? "").replace(/\s+/g, " ");

describe("저장하는 정보의 안내", () => {
  it("저장하는 것 — GitHub 번호 · 이름 · 신청과 로그인 시각 · 학습 기록", async () => {
    const text = textOf(await openNotice());
    expect(text).toMatch(/GitHub[^.]{0,40}번호/);
    expect(text).toMatch(/번호[^.]{0,20}이름/);
    expect(text).toMatch(/신청[^.]{0,40}시각/);
    expect(text).toMatch(/로그인[^.]{0,20}시각/);
    expect(text).toContain("학습 기록");
  });

  it("신청만 해도 번호와 이름이 남는다", async () => {
    expect(textOf(await openNotice())).toMatch(/신청만.{0,80}(번호.{0,20}이름).{0,40}(남|저장)/);
  });

  it("답이 채점이나 의견을 청할 때 Claude 또는 사이트의 로컬 모델에 보내진다", async () => {
    const text = textOf(await openNotice());
    for (const word of ["채점", "의견", "Claude", "로컬 모델"]) expect(text).toContain(word);
    expect(text).toMatch(/(보내|보냅|전달|전송)/);
  });

  it("지우는 법 — '내 기록 지우기'와 '탈퇴'", async () => {
    const text = textOf(await openNotice());
    expect(text).toContain("내 기록 지우기");
    expect(text).toContain("탈퇴");
  });

  it("로그인할 수 없는 사람이 지움을 청할 길 — 저장소의 이슈로 가는 링크와, 이슈는 누구나 볼 수 있다는 말", async () => {
    const notice = await openNotice();
    expect(notice.querySelectorAll(`a[href="${ISSUES_ADDRESS}"]`)).toHaveLength(1);
    expect(textOf(notice)).toMatch(/이슈.{0,60}누구나|누구나.{0,60}이슈/);
  });

  it("깃 저장 — 켜지 않은 때에도 맞는 말로, 공개될 수 있는 것과 지워지지 않는 것을 말한다", async () => {
    const notice = await openNotice();
    const text = textOf(notice);
    expect(text).toMatch(/연결했을 때만 해당합니다/);
    expect(text).toContain("쓴 답과 채점, 예측과 대조의 설명, 연결해 쓴 글, 읽음 표시가 내 저장소의");
    expect(text).toMatch(/연결했을 때: 그 저장소의 이름/);
    expect(text).toMatch(/공개 저장소[^.]{0,20}누구나/);
    expect(text).toMatch(/비공개 저장소를 공개로 바꾸면[^.]{0,30}이력도 함께 공개/);
    expect(text).toMatch(/탈퇴해도 이미 올라간 파일과 이력은 저장소에 남습니다/);
    expect(text).toMatch(/Contents[^.]{0,60}Metadata/);
    expect(notice.querySelectorAll('a[href="https://github.com/settings/installations"]')).toHaveLength(1);
  });

  it("로그인 상태를 묻지 않고 그려진다 — 신청이 거절된 사람과 익명 방문자도 같은 글을 읽는다", async () => {
    await openNotice();
    expect(calls).toEqual([]);
  });
});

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

  it("아직 없는 깃 저장은 말하지 않는다", async () => {
    expect(textOf(await openNotice())).not.toMatch(/깃|커밋|study-record/);
  });

  it("로그인 상태를 묻지 않고 그려진다 — 신청이 거절된 사람과 익명 방문자도 같은 글을 읽는다", async () => {
    await openNotice();
    expect(calls).toEqual([]);
  });
});

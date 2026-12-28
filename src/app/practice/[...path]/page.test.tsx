// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CodeEditorProps } from "@/features/practice/ui/CodeEditor";
import {
  PROBLEM_PATH, TOPIC, fail, ok, ownerNo, ownerYes, practiceRoutes, problemData, type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";
import { accountReply, type BackendCall } from "@/shared/api/fakeBackend.testing";

/*
 * 작업 화면의 라우트 `/practice/<문제 경로>`(명세 ⑭ §24 "자리" · TESTING-practice.md "작업 화면의 라우트") — 지키는 줄:
 * - 주소의 조각을 이은 문제 경로로 그 문제를 부르고 작업 화면을 그린다(문제 글은 마크다운).
 * - 없는 문제(404) · 방문자에게 꼴이 틀린 문제(backend 가 404 로 답한다) → "문제를 찾을 수 없습니다." · 주제로 돌아가는 링크.
 * - 사이트의 머리띠가 작업 화면 앞에 선다. 머리띠가 부르는 길은 셋뿐이다(그 밖의 길을 부르면 빨강).
 */

vi.mock("@/features/practice/ui/CodeEditor", () => ({
  default: (props: CodeEditorProps) => <textarea aria-label={props.label} value={props.value} readOnly={props.readOnly} onChange={(event) => props.onChange(event.target.value)} />,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => `/practice/${PROBLEM_PATH}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

import PracticePage from "./page";

let unexpectedCalls: string[] = [];
beforeEach(() => {
  unexpectedCalls = [];
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

/** 머리띠가 부르는 길 — 다른 화면의 머리띠와 같은 셋 */
const HEADER_ROUTES: Record<string, () => Response> = {
  "GET /api/learning/history": () => ok({ progress: "none", today: "2026-12-28", visitor_label: null, current_path: null, days: [] }),
  "GET /api/account/me": () => accountReply({ available: true, logged_in: false, login: null }),
  "GET /api/review/today": () => fail(503, "unavailable"),
};
const headerRouteOf = (call: BackendCall) => `${call.method} ${call.url.pathname}`;

async function renderPage(segments: string[], script: PracticeRouteScript) {
  const routes = practiceRoutes(script, unexpectedCalls, (call) => HEADER_ROUTES[headerRouteOf(call)]?.() ?? null);
  const page = await PracticePage({ params: Promise.resolve({ path: segments }) });
  render(page);
  return routes;
}

describe("작업 화면의 라우트", () => {
  it("주소의 조각을 이은 문제 경로로 그 문제를 부르고, 제목과 마크다운으로 그린 문제 글을 보인다", async () => {
    const { callsOf } = await renderPage(PROBLEM_PATH.split("/"), { owner: [ownerNo()], problem: [ok(problemData({}, false))] });
    expect(await screen.findByRole("heading", { level: 1, name: "fork 의 수 세기" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "설명" })).toBeVisible();
    expect(screen.getByText("n 번").tagName).toBe("STRONG");
    expect(callsOf("problem").map((call) => call.url.searchParams.get("path"))).toEqual([PROBLEM_PATH]);
  });

  it("없는 문제(404)면 '문제를 찾을 수 없습니다.'와 주제로 돌아가는 링크", async () => {
    await renderPage(PROBLEM_PATH.split("/"), { owner: [ownerNo()], problem: [fail(404, "problem_not_found")] });
    expect(await screen.findByText("문제를 찾을 수 없습니다.")).toBeVisible();
    expect(screen.getByRole("link", { name: "주제로 돌아가기" })).toHaveAttribute("href", `/wiki/${TOPIC}`);
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "study-note" })).toBeVisible();
    expect(document.querySelector("[data-view]")?.contains(screen.getByRole("textbox")), "편집할 곳은 없다 — 머리띠의 검색 칸뿐").toBeFalsy();
  });

  it("다른 화면과 같은 머리띠가 작업 화면 앞에 서고, 머리띠의 길을 한 번씩만 부른다", async () => {
    const { calls } = await renderPage(PROBLEM_PATH.split("/"), { owner: [ownerNo()], problem: [ok(problemData({}, false))] });
    const title = await screen.findByRole("heading", { level: 1 });
    const banner = screen.getByRole("banner");
    expect(banner.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(banner).getByPlaceholderText("노트 검색")).toBeVisible();
    expect(await within(banner).findByRole("link", { name: "공부 시작하기" })).toBeVisible();
    expect(within(banner).getByRole("link", { name: "로그인" })).toBeVisible();
    const practiceCalls = ["GET /api/owner", "GET /api/practice/problem"];
    await waitFor(() => expect(calls.map(headerRouteOf).sort()).toEqual([...Object.keys(HEADER_ROUTES), ...practiceCalls].sort()));
  });

  it("친 직후 머리띠가 늦게 채워져도, 바로 떠나도 쓰던 코드가 남는다", async () => {
    await renderPage(PROBLEM_PATH.split("/"), { owner: [ownerYes()], problem: [ok(problemData())], submissions: [ok({ problem_path: PROBLEM_PATH, submissions: [] })] });
    await screen.findByRole("button", { name: "제출" });
    const editor = screen.getAllByRole<HTMLTextAreaElement>("textbox").find((box) => box.tagName === "TEXTAREA")!;
    fireEvent.change(editor, { target: { value: "막 친 글" } });
    await within(screen.getByRole("banner")).findByRole("link", { name: "공부 시작하기" });
    expect(screen.getAllByRole("textbox")).toContain(editor);
    expect(editor.value).toBe("막 친 글");
    cleanup();   // 머리띠의 링크로 떠남 = 언마운트
    expect(JSON.stringify({ ...window.localStorage })).toContain("막 친 글");
  });
});

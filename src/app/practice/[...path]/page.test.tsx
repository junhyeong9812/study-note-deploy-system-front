// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { CodeEditorProps } from "@/features/practice/ui/CodeEditor";
import {
  PROBLEM_PATH, TOPIC, fail, ok, ownerNo, practiceRoutes, problemData, type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";

/*
 * 작업 화면의 라우트 `/practice/<문제 경로>`(명세 ⑭ §24 "자리" · TESTING-practice.md "작업 화면의 라우트") — 지키는 줄:
 * - 주소의 조각을 이은 문제 경로로 그 문제를 부르고 작업 화면을 그린다(문제 글은 마크다운).
 * - 없는 문제(404) · 방문자에게 꼴이 틀린 문제(backend 가 404 로 답한다) → "문제를 찾을 수 없습니다." · 주제로 돌아가는 링크.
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

async function renderPage(segments: string[], script: PracticeRouteScript) {
  const routes = practiceRoutes(script, unexpectedCalls);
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
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

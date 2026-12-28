// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnchorHTMLAttributes } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { BackendCall } from "@/shared/api/fakeBackend.testing";
import {
  PROBLEM_PATH, SECOND_PROBLEM_PATH, TOPIC, fail, ok, ownerNo, ownerYes, practiceRoutes, problemSummary, submissionSummary,
  type PracticeRouteScript,
} from "@/features/practice/lib/practiceFixtures.testing";
import PracticeList from "./PracticeList";
import { PracticeCountContext } from "./PracticeCountContext";

// 미리 받기는 빌드된 사이트에서만 돈다 — Link 가 받은 값을 본다
vi.mock("next/link", () => ({
  default: ({ prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => <a {...rest} data-prefetch={String(prefetch)} />,
}));

/*
 * 주제 화면의 "실습" 영역(명세 ⑭ §24 "자리" · TESTING-practice.md "주제 화면") — 지키는 줄:
 * - 문제가 있으면 aria-label="실습" 영역 · 문제마다 작업 화면으로 가는 링크(이름 = 제목 · 주소 = /practice/<문제 경로>)와 언어.
 * - 문제가 없거나 목록을 못 불러오면(거절 · 닿지 못함 · 깨진 몸) 영역이 없다.
 * - 주인에게만 문제마다 마지막 제출의 결과(통과 / 아직 / 제출 없음) — 방문자는 제출 목록을 부르지 않는다.
 */

const FIRST_TITLE = "fork 의 수 세기";
const SECOND_TITLE = "파이프 잇기";
const problemsReply = () => ok({ topic: TOPIC, content_sha: "a".repeat(40), problems: [problemSummary(PROBLEM_PATH, FIRST_TITLE), problemSummary(SECOND_PROBLEM_PATH, SECOND_TITLE)] });

let unexpectedCalls: string[] = [];
beforeEach(() => { unexpectedCalls = []; });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

function renderList(script: PracticeRouteScript) {
  const routes = practiceRoutes(script, unexpectedCalls);
  render(<PracticeList topic={TOPIC} />);
  return routes;
}

const practiceRegion = () => screen.findByRole("region", { name: "실습" });

describe("PracticeList — 문제 목록", () => {
  it("그 주제의 문제 목록을 부른다 — 주제 값이 질의 topic 에 글자 그대로", async () => {
    const { callsOf } = renderList({ problems: [problemsReply()], owner: [ownerNo()] });
    await practiceRegion();
    expect(callsOf("problems").map((call) => call.url.searchParams.get("topic"))).toEqual([TOPIC]);
  });

  it("문제가 있으면 '실습' 영역에 문제마다 작업 화면으로 가는 링크와 언어가 있다", async () => {
    renderList({ problems: [problemsReply()], owner: [ownerNo()] });
    const region = await practiceRegion();
    const first = within(region).getByRole("link", { name: FIRST_TITLE });
    const second = within(region).getByRole("link", { name: SECOND_TITLE });
    expect(first).toHaveAttribute("href", `/practice/${PROBLEM_PATH}`);
    expect(second).toHaveAttribute("href", `/practice/${SECOND_PROBLEM_PATH}`);
    const items = within(region).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("python");
    expect(items[0].compareDocumentPosition(items[1]) & Node.DOCUMENT_POSITION_FOLLOWING, "backend 의 차례 그대로").toBeTruthy();
  });

  it.each([
    ["빈 목록", () => ok({ topic: TOPIC, content_sha: "a".repeat(40), problems: [] })],
    ["422 invalid_path", () => fail(422, "invalid_path")],
    ["503 content_unavailable", () => fail(503, "content_unavailable")],
    ["503 backend_unreachable", () => fail(503, "backend_unreachable")],
    ["JSON 이 아닌 몸", () => new Response("<html>", { status: 502 })],
    ["problems 칸이 없는 성공 몸", () => ok({ topic: TOPIC })],
    ["fetch 의 거절", () => new TypeError("Failed to fetch")],
  ] as const)("%s 이면 '실습' 영역을 그리지 않는다", async (_label, reply) => {
    const routes = renderList({ problems: [reply()], owner: [ownerNo()] });
    await settle();
    expect(routes.callsOf("problems")).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "실습" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("PracticeList — 주인에게만 마지막 제출의 결과", () => {
  it("방문자에게는 결과 표시가 없고 제출 목록을 부르지 않는다", async () => {
    const { callsOf } = renderList({ problems: [problemsReply()], owner: [ownerNo()] });
    const region = await practiceRegion();
    await settle();
    expect(callsOf("submissions")).toHaveLength(0);
    for (const word of ["통과", "아직", "제출 없음"]) expect(within(region).queryByText(word)).toBeNull();
  });

  it("주인이면 문제마다 마지막 제출(맨 앞)의 결과 — 통과 / 아직 / 제출 없음", async () => {
    const latestFailed = ok({ problem_path: SECOND_PROBLEM_PATH, submissions: [submissionSummary("s-2", "failed", 1, 3), submissionSummary("s-1", "passed", 3, 3)] });
    const latestPassed = ok({ problem_path: PROBLEM_PATH, submissions: [submissionSummary("s-4", "passed", 3, 3), submissionSummary("s-3", "failed", 0, 3)] });
    const { callsOf } = renderList({
      problems: [problemsReply()], owner: [ownerYes()],
      submissions: Array(2).fill((call: BackendCall) => (call.url.searchParams.get("path") === PROBLEM_PATH ? latestPassed : latestFailed)),
    });
    const region = await practiceRegion();
    const [firstItem, secondItem] = within(region).getAllByRole("listitem");
    expect(await within(firstItem).findByText("통과")).toBeVisible();
    expect(await within(secondItem).findByText("아직")).toBeVisible();
    expect(within(secondItem).queryByText("통과")).toBeNull();
    expect(callsOf("submissions").map((call) => call.url.searchParams.get("path")).sort()).toEqual([PROBLEM_PATH, SECOND_PROBLEM_PATH].sort());
  });

  it("제출이 없는 문제는 '제출 없음' · 제출 목록을 못 불러온 문제는 표시가 없다(다른 문제는 그대로)", async () => {
    renderList({
      problems: [problemsReply()], owner: [ownerYes()],
      submissions: Array(2).fill((call: BackendCall) =>
        (call.url.searchParams.get("path") === PROBLEM_PATH ? ok({ problem_path: PROBLEM_PATH, submissions: [] }) : fail(503, "storage_unavailable"))),
    });
    const region = await practiceRegion();
    const [firstItem, secondItem] = within(region).getAllByRole("listitem");
    expect(await within(firstItem).findByText("제출 없음")).toBeVisible();
    await settle();
    for (const word of ["통과", "아직", "제출 없음"]) expect(within(secondItem).queryByText(word)).toBeNull();
    expect(within(secondItem).getByRole("link", { name: SECOND_TITLE })).toBeVisible();
  });
});

describe("PracticeList — 언어만 다른 같은 문제", () => {
  const inLanguage = (language: string, title = FIRST_TITLE) => ({ ...problemSummary(`${TOPIC}/practice/${language}`, title), language });
  const listOf = (...problems: ReturnType<typeof inLanguage>[]) => () => ok({ topic: TOPIC, content_sha: "a".repeat(40), problems });

  it("제목은 한 번, 링크는 언어마다 하나 — 접근 이름에는 제목도 있다", async () => {
    renderList({ problems: [listOf(inLanguage("java"), inLanguage("kotlin"))()], owner: [ownerNo()] });
    const region = await practiceRegion();
    expect(within(region).getAllByText(FIRST_TITLE, { exact: false, selector: "h2 *" })).toHaveLength(1);
    for (const language of ["java", "kotlin"]) {
      const link = within(region).getByRole("link", { name: `${FIRST_TITLE} ${language}` });
      expect(link).toHaveTextContent(new RegExp(`^${language}$`));
      expect(link).toHaveAttribute("href", `/practice/${TOPIC}/practice/${language}`);
    }
  });

  it("다른 문제가 섞이면 묶음마다 제목을 적는다", async () => {
    renderList({ problems: [listOf(inLanguage("java"), inLanguage("go", SECOND_TITLE), inLanguage("kotlin"))()], owner: [ownerNo()] });
    const region = await practiceRegion();
    expect(within(region).getAllByText(FIRST_TITLE)).toHaveLength(1);
    expect(within(region).getAllByRole("link").map((link) => link.getAttribute("href")?.split("/").at(-1))).toEqual(["java", "kotlin", "go"]);
  });

  it("링크는 미리 받지 않는다", async () => {
    renderList({ problems: [listOf(inLanguage("java"), inLanguage("kotlin"), inLanguage("go", SECOND_TITLE))()], owner: [ownerNo()] });
    const links = within(await practiceRegion()).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("data-prefetch"))).toEqual(["false", "false", "false"]);
  });

  it("통과하지 못한 마지막 제출은 통과한 수를 함께 적고, 돌지 못한 제출(0/0)은 적지 않는다", async () => {
    renderList({
      problems: [listOf(inLanguage("java"), inLanguage("kotlin"))()], owner: [ownerYes()],
      submissions: Array(2).fill((call: BackendCall) => ok({ problem_path: "", submissions: [
        call.url.searchParams.get("path")?.endsWith("java") ? submissionSummary("s-1", "failed", 9, 14) : submissionSummary("s-2", "timeout", 0, 0)] })),
    });
    const region = await practiceRegion();
    expect(await within(region).findByText("9/14")).toBeVisible();
    await settle();
    expect(within(region).getAllByText("아직")).toHaveLength(2);
    expect(within(region).queryByText("0/0")).toBeNull();
  });

  it("그린 문제의 수를 주제 화면에 알린다", async () => {
    practiceRoutes({ problems: [listOf(inLanguage("java"), inLanguage("kotlin"))()], owner: [ownerNo()] }, unexpectedCalls);
    const report = vi.fn();
    render(<PracticeCountContext.Provider value={report}><PracticeList topic={TOPIC} /></PracticeCountContext.Provider>);
    await practiceRegion();
    // 영역이 선 뒤에 도는 effect 가 알린다
    await waitFor(() => expect(report).toHaveBeenLastCalledWith(2));
  });
});

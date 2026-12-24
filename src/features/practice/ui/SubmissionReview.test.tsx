// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Verdict } from "@/features/practice/lib/practiceContract";
import {
  PROBLEM_PATH, SECOND_PROBLEM_PATH, STARTER, deferred, fail, ok, ownerYes, practiceRoutes, problemData, submissionDetail, submissionSummary, verdictResult,
  type PracticeRouteScript, type Reply,
} from "@/features/practice/lib/practiceFixtures.testing";
import type { CodeEditorProps } from "./CodeEditor";

/* 제출에 대한 Claude 의 의견(TESTING-practice.md "Claude 의 의견") — 작업 화면에서 본다: 언제 부르나 · 무엇을 보이나 · 언제 버리나. */

vi.mock("@/features/practice/ui/CodeEditor", () => ({
  default: (props: CodeEditorProps) => <textarea aria-label={props.label} value={props.value} readOnly={props.readOnly} onChange={(event) => props.onChange(event.target.value)} />,
}));

import PracticeWorkspace from "./PracticeWorkspace";

const OPINION = "Claude 의 의견";
const REQUEST = "의견 받기";
const WAITING = "Claude 가 의견을 쓰는 중입니다(길면 1분).";
const RESULT_ID = "11111111-2222-4333-8444-555555555555";
const FIRST_PAST_ID = "aaaaaaaa-2222-4333-8444-555555555555";
const SECOND_PAST_ID = "bbbbbbbb-2222-4333-8444-555555555555";

const LOCATION = { file: "lru/cache.py", line: 30, quote: "self.map[key] = node" };
const reviewData = (overrides: Record<string, unknown> = {}) => ({
  summary: "요약의 글", next: "다음의 글", dropped: 0, created_at: "2026-12-24T10:00:00Z",
  good: [{ text: "좋은 점의 글", file: null, line: null, quote: null }],
  issues: [
    { look: "볼 곳의 글", why: "까닭의 글", direction: "방향의 글", ...LOCATION },
    { look: "둘째 볼 곳", why: "둘째 까닭", direction: "둘째 방향", file: null, line: null, quote: null },
  ],
  ...overrides,
});
const canRequest = () => ok({ available: true, review: null });
const stored = (review: unknown = reviewData(), available = true) => ok({ available, review });

// PC 가 바쁘면 첫 화면이 서는 데만 1초(기본값)를 넘긴다 — 기다림의 상한만 늘린다(조건이 차면 곧바로 나아간다)
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

let unexpectedCalls: string[] = [];
beforeEach(() => { unexpectedCalls = []; window.localStorage.clear(); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(unexpectedCalls, "준비하지 않은 길을 불렀다").toEqual([]);
});

function renderOwner(script: PracticeRouteScript) {
  const history = () => ok({
    problem_path: PROBLEM_PATH, submissions: [submissionSummary(FIRST_PAST_ID, "failed", 1, 2), submissionSummary(SECOND_PAST_ID, "passed", 2, 2)],
  });
  const routes = practiceRoutes({ owner: [ownerYes()], problem: [ok(problemData())], submissions: [history(), history(), history()], ...script }, unexpectedCalls);
  const view = render(<PracticeWorkspace problemPath={PROBLEM_PATH} />);
  return { ...routes, view, user: userEvent.setup() };
}

/** 제출해 `status` 의 결과를 받은 화면 */
async function submitted(script: PracticeRouteScript, status: Verdict = "failed", overrides = {}) {
  const screenOf = renderOwner({ submit: [ok(verdictResult(status, overrides))], ...script });
  await screenOf.user.click(await screen.findByRole("button", { name: "제출" }));
  await screen.findByRole("region", { name: "채점 결과" });
  return screenOf;
}
const opinion = () => screen.findByRole("region", { name: OPINION });
const queryOpinion = () => screen.queryByRole("region", { name: OPINION });
const requestButton = () => screen.findByRole("button", { name: REQUEST });
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const openPast = async (user: ReturnType<typeof userEvent.setup>, index: number) =>
  user.click((await within(await screen.findByRole("region", { name: "제출 기록" })).findAllByRole("button"))[index]);

describe("언제 부르나", () => {
  it("채점이 끝나면 조회만 하고, 단추를 누를 때에만 의견을 부른다", async () => {
    const { user, callsOf } = await submitted({ review: [canRequest()], requestReview: [ok({ review: reviewData(), saved: true })] });
    const button = await requestButton();
    expect(callsOf("review").map((call) => call.url.pathname)).toEqual([`/api/practice/submissions/${RESULT_ID}/review`]);
    expect(callsOf("requestReview")).toHaveLength(0);
    await user.click(button);
    expect(await screen.findByText("요약의 글")).toBeVisible();
    expect(callsOf("requestReview").map((call) => call.url.pathname)).toEqual([`/api/practice/submissions/${RESULT_ID}/review`]);
    expect(screen.queryByRole("button", { name: REQUEST })).toBeNull();
  });

  it("다시 그리기 전에 또 눌러도 한 번만 나간다", async () => {
    const { callsOf } = await submitted({ review: [canRequest()], requestReview: [ok({ review: reviewData(), saved: true })] });
    const button = await requestButton();
    // 한 번의 act 안 — 첫 누름의 상태가 그려지기 전에 둘째 누름이 온다
    act(() => { button.click(); button.click(); });
    await screen.findByText("요약의 글");
    expect(callsOf("requestReview")).toHaveLength(1);
  });

  it("기다리는 동안 또 눌러도 한 번만 나가고, 기다리는 글이 status 에 있다", async () => {
    const answer = deferred<Response>();
    const { callsOf } = await submitted({ review: [canRequest()], requestReview: [() => answer.promise] });
    const button = await requestButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(within(await opinion()).getByRole("status")).toHaveTextContent(WAITING);
    fireEvent.click(button);
    expect(callsOf("requestReview")).toHaveLength(1);
    answer.resolve(ok({ review: reviewData(), saved: true }));
    await screen.findByText("요약의 글");
  });

  it.each([
    ["러너가 거절한 제출", "rejected", {}],
    ["기록되지 않은 제출", "failed", { submission_id: null, recorded: false }],
  ] as const)("%s 에는 칸이 없고 조회도 하지 않는다", async (_label, status, overrides) => {
    const { callsOf } = await submitted({}, status, overrides);
    await settle();
    expect(queryOpinion()).toBeNull();
    expect(callsOf("review")).toHaveLength(0);
  });

  it.each<[string, Reply]>([
    ["옛 backend 의 500", fail(500, "internal")], ["404", fail(404, "not_found")], ["연결 실패", new TypeError("Failed to fetch")],
    ["성공 봉투가 아닌 200", new Response("<html>", { status: 200 })], ["꺼져 있고 저장된 것도 없음", ok({ available: false, review: null })],
  ])("조회가 %s 이면 칸이 없고 채점 결과는 그대로다", async (_label, reply) => {
    const { callsOf } = await submitted({ review: [reply] });
    await waitFor(() => expect(callsOf("review")).toHaveLength(1));
    await settle();
    expect(queryOpinion()).toBeNull();
    expect(within(screen.getByRole("region", { name: "채점 결과" })).getByRole("heading", { name: "실패" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("available 이 false 여도 저장된 의견은 보인다", async () => {
    await submitted({ review: [stored(reviewData(), false)] });
    expect(await screen.findByText("요약의 글")).toBeVisible();
  });
});

describe("무엇을 보이나", () => {
  it("떨어진 제출 — 볼 곳은 바로, 까닭과 방향은 누른 것만 펼친다", async () => {
    const { user } = await submitted({ review: [stored()] });
    const region = within(await opinion());
    expect(region.getByRole("heading", { name: "막힌 곳 1 — lru/cache.py 30줄" })).toBeVisible();
    expect(region.getByRole("heading", { name: "막힌 곳 2 — 위치 없음" })).toBeVisible();
    expect(region.getByText("self.map[key] = node")).toBeVisible();
    expect(region.getByText(/볼 곳의 글/)).toBeVisible();
    for (const hidden of ["까닭의 글", "방향의 글", "둘째 까닭", "둘째 방향"]) expect(region.queryByText(hidden)).toBeNull();

    const why = region.getByRole("button", { name: "막힌 곳 1의 까닭 보기" });
    expect(why).toHaveAttribute("aria-expanded", "false");
    why.focus();
    await user.keyboard("{Enter}");
    expect(why).toHaveAttribute("aria-expanded", "true");
    expect(region.getByText("까닭의 글")).toBeVisible();
    for (const hidden of ["방향의 글", "둘째 까닭"]) expect(region.queryByText(hidden)).toBeNull();
    await user.click(region.getByRole("button", { name: "막힌 곳 1의 방향 보기" }));
    expect(region.getByText("방향의 글")).toBeVisible();
    await user.click(why);
    expect(region.queryByText("까닭의 글")).toBeNull();
  });

  it("통과한 제출 — 세 단계를 모두 펴서 보이고 접는 단추가 없다", async () => {
    await submitted({ review: [stored()] }, "passed");
    const region = within(await opinion());
    for (const shown of [/볼 곳의 글/, /까닭의 글/, /방향의 글/]) expect(region.getByText(shown)).toBeVisible();
    expect(region.queryByRole("button")).toBeNull();
    expect(region.getByRole("heading", { name: "살펴볼 곳 1 — lru/cache.py 30줄" })).toBeVisible();
  });

  it("채점 결과의 밖에 서고, 틀릴 수 있다는 글과 보내는 것 · 보내지 않는 것 · 그대로 나가는 값을 말한다", async () => {
    await submitted({ review: [canRequest()] });
    const region = await opinion();
    expect(screen.getByRole("region", { name: "채점 결과" })).not.toContainElement(region);
    expect(region).toHaveTextContent("Claude 의 의견은 틀릴 수 있습니다. 통과 여부는 테스트가 정합니다.");
    expect(region).toHaveTextContent(/보내는 것: 문제 글.*제출 파일 전체/);
    expect(region).toHaveTextContent(/보내지 않는 것: 테스트 코드 파일, 모범 답안의 내용.*메시지에 테스트 코드의 일부가 들어 있을 수 있습니다/);
    expect(region).toHaveTextContent(/비밀번호 같은 값은 가려지지 않고 그대로 나갑니다/);
  });

  it("뺀 의견의 수는 있을 때만 말한다", async () => {
    await submitted({ review: [stored(reviewData({ dropped: 2, issues: [{ look: "까닭이 없는 것" }] }))] });
    const region = await opinion();
    expect(region).toHaveTextContent("확인되지 않았거나 규칙에 맞지 않은 글 2개를 뺐습니다.");
    expect(region).toHaveTextContent("꼴이 틀려 읽지 못한 의견 1개를 뺐습니다.");
    cleanup();
    await submitted({ review: [stored()] });
    expect(await opinion()).not.toHaveTextContent("뺐습니다");
  });

  it("모든 글은 글자로만 — HTML · 마크다운 · 주소가 요소가 되지 않는다", async () => {
    const markup = "<img src=x onerror=alert(1)> **굵게** [링크](https://evil.example) https://evil.example";
    const texts = { look: markup, why: markup, direction: markup, file: markup, line: 1, quote: markup };
    await submitted({ review: [stored(reviewData({ summary: markup, next: markup, good: [{ text: markup, ...LOCATION }], issues: [texts] }))] }, "passed");
    const region = await opinion();
    expect(region.querySelectorAll("img, a, strong")).toHaveLength(0);
    expect(region.textContent!.split(markup)).toHaveLength(9);
  });
});

describe("받지 못했을 때", () => {
  it("까닭을 글로 보이고 단추가 남아 다시 누를 수 있다 — 채점 결과는 그대로", async () => {
    const { user, callsOf } = await submitted({ review: [canRequest()], requestReview: [fail(429, "claude_busy"), ok({ review: reviewData(), saved: true })] });
    await user.click(await requestButton());
    const region = within(await opinion());
    await waitFor(() => expect(region.getByRole("status")).toHaveTextContent("Claude 가 다른 일을 하는 중입니다."));
    expect(screen.getByRole("heading", { name: "실패" })).toBeVisible();
    await user.click(await requestButton());
    await screen.findByText("요약의 글");
    expect(callsOf("requestReview")).toHaveLength(2);
  });

  it("연결이 끊겨도 단추가 남는다", async () => {
    const { user } = await submitted({ review: [canRequest()], requestReview: [new TypeError("Failed to fetch")] });
    await user.click(await requestButton());
    await waitFor(() => expect(screen.getByText(/연결이 끊겨 의견을 받지 못했습니다/)).toBeVisible());
    expect(await requestButton()).toHaveAttribute("aria-disabled", "false");
  });

  it("저장되지 않은 의견은 그렇다고 알린다", async () => {
    const { user } = await submitted({ review: [canRequest()], requestReview: [ok({ review: reviewData(), saved: false })] });
    await user.click(await requestButton());
    await screen.findByText("요약의 글");
    expect(within(await opinion()).getByRole("status")).toHaveTextContent("저장하지 못했습니다");
  });

  it("의견이 오면 사라진 단추의 초점은 칸의 제목으로 간다", async () => {
    const { user } = await submitted({ review: [canRequest()], requestReview: [ok({ review: reviewData(), saved: true })] });
    await user.click(await requestButton());
    await screen.findByText("요약의 글");
    await waitFor(() => expect(screen.getByRole("heading", { name: OPINION })).toHaveFocus());
  });

  it("기다리는 동안 초점은 단추에 남는다", async () => {
    const answer = deferred<Response>();
    const { user } = await submitted({ review: [canRequest()], requestReview: [() => answer.promise] });
    await user.click(await requestButton());
    expect(within(await opinion()).getByRole("status")).toHaveTextContent(WAITING);
    const button = await requestButton();
    expect(button).toHaveFocus();
    // 브라우저는 disabled 가 된 단추에서 초점을 거둔다(jsdom 은 남겨 둔다) — 그래서 disabled 가 아닌 것도 본다
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    answer.resolve(ok({ review: reviewData(), saved: true }));
    await screen.findByText("요약의 글");
  });

  it("기다리는 사이 다른 곳으로 옮긴 초점은 의견이 와도 그대로다", async () => {
    const answer = deferred<Response>();
    const { user } = await submitted({ review: [canRequest()], requestReview: [() => answer.promise] });
    await user.click(await requestButton());
    const editor = screen.getByRole("textbox", { name: STARTER[0].path });
    await user.click(editor);
    answer.resolve(ok({ review: reviewData(), saved: true }));
    await screen.findByText("요약의 글");
    await settle();
    expect(editor).toHaveFocus();
  });
});

describe("다른 제출 · 다른 문제 · 주인이 아님", () => {
  const pastDetail = (submissionId: string, status: Verdict) => ok(submissionDetail(submissionId, status, STARTER));

  it("다른 지난 제출로 옮긴 뒤 온 답은 버린다", async () => {
    const answer = deferred<Response>();
    const { user, callsOf } = renderOwner({
      submission: [pastDetail(FIRST_PAST_ID, "failed"), pastDetail(SECOND_PAST_ID, "passed")], review: [canRequest(), canRequest()], requestReview: [() => answer.promise],
    });
    await openPast(user, 0);
    await user.click(await requestButton());
    await openPast(user, 1);
    await waitFor(() => expect(callsOf("review")).toHaveLength(2));
    expect(await requestButton()).toHaveAttribute("aria-disabled", "false");
    answer.resolve(ok({ review: reviewData(), saved: true }));
    await settle();
    expect(screen.queryByText("요약의 글")).toBeNull();
    expect(await requestButton()).toBeVisible();
  });

  it("다른 지난 제출로 옮긴 뒤 늦게 온 조회의 답도 버린다", async () => {
    const lateLookup = deferred<Response>();
    const { user, callsOf } = renderOwner({
      submission: [pastDetail(FIRST_PAST_ID, "failed"), pastDetail(SECOND_PAST_ID, "passed")], review: [() => lateLookup.promise, canRequest()],
    });
    await openPast(user, 0);
    await waitFor(() => expect(callsOf("review")).toHaveLength(1));
    await openPast(user, 1);
    await requestButton();
    lateLookup.resolve(stored());
    await settle();
    expect(screen.queryByText("요약의 글")).toBeNull();
  });

  it("다시 제출해 새 결과가 오면 새 제출의 칸이 처음부터 서고, 앞 제출에서 늦게 온 답은 붙지 않는다", async () => {
    const answer = deferred<Response>();
    const { user, callsOf } = await submitted({
      submit: [ok(verdictResult("failed")), ok(verdictResult("failed", { submission_id: FIRST_PAST_ID }))],
      review: [canRequest(), canRequest()], requestReview: [() => answer.promise],
    });
    await user.click(await requestButton());
    await user.click(screen.getByRole("button", { name: "제출" }));
    await waitFor(() => expect(callsOf("review").map((call) => call.url.pathname)).toEqual(
      [RESULT_ID, FIRST_PAST_ID].map((submissionId) => `/api/practice/submissions/${submissionId}/review`)));
    expect(await requestButton()).toHaveAttribute("aria-disabled", "false");
    answer.resolve(ok({ review: reviewData(), saved: true }));
    await settle();
    expect(screen.queryByText("요약의 글")).toBeNull();
  });

  it("다른 문제로 옮긴 뒤 온 조회의 owner_only 도 새 문제의 화면을 거두지 않는다", async () => {
    const lateLookup = deferred<Response>();
    const { view, callsOf } = await submitted({
      owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(problemData({ path: SECOND_PROBLEM_PATH }))], review: [() => lateLookup.promise],
    });
    await waitFor(() => expect(callsOf("review")).toHaveLength(1));
    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await waitFor(() => expect(screen.queryByRole("region", { name: "채점 결과" })).toBeNull());
    await screen.findByRole("button", { name: "제출" });
    lateLookup.resolve(fail(403, "owner_only"));
    await settle();
    expect(screen.getByRole("button", { name: "제출" })).toBeVisible();
  });

  it("다른 문제로 옮긴 뒤 온 owner_only 는 새 문제의 화면을 거두지 않는다", async () => {
    const answer = deferred<Response>();
    const { user, view } = await submitted({
      owner: [ownerYes(), ownerYes()], problem: [ok(problemData()), ok(problemData({ path: SECOND_PROBLEM_PATH }))], review: [canRequest()], requestReview: [() => answer.promise],
    });
    await user.click(await requestButton());
    view.rerender(<PracticeWorkspace problemPath={SECOND_PROBLEM_PATH} />);
    await waitFor(() => expect(queryOpinion()).toBeNull());
    await screen.findByRole("button", { name: "제출" });
    answer.resolve(fail(403, "owner_only"));
    await settle();
    expect(screen.getByRole("button", { name: "제출" })).toBeVisible();
  });

  it("방금 채점한 제출을 지난 제출로 열어도 의견의 칸은 하나다", async () => {
    const { user, callsOf } = await submitted({ review: [canRequest()], submission: [pastDetail(RESULT_ID, "failed")] });
    await opinion();
    await openPast(user, 0);
    await screen.findByRole("heading", { name: "낸 파일" });
    expect(screen.getAllByRole("region", { name: OPINION })).toHaveLength(1);
    expect(callsOf("review")).toHaveLength(1);
  });

  it("조회가 owner_only 면 주인 전용의 것을 모두 거둔다", async () => {
    const lookup = deferred<Response>();   // 채점 결과가 보인 뒤에 답한다
    await submitted({ review: [() => lookup.promise] });
    lookup.resolve(fail(403, "owner_only"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("주인으로 확인되지 않아"));
    expect(screen.queryByRole("region", { name: "채점 결과" })).toBeNull();
  });

  it("의견 받기가 owner_only 면 앞서 보이던 의견도 사라진다", async () => {
    const { user } = await submitted({
      review: [stored(), canRequest()], submission: [pastDetail(FIRST_PAST_ID, "failed")], requestReview: [fail(403, "owner_only")],
    });
    await screen.findByText("요약의 글");
    await openPast(user, 0);
    await user.click(await requestButton());
    await waitFor(() => expect(queryOpinion()).toBeNull());
    expect(screen.queryByText("요약의 글")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("주인으로 확인되지 않아");
  });
});

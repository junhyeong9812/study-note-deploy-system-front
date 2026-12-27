// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import {
  PREDICTION_OF_2, STUDY_SUMMARY_PATH, STUDY_TOPIC, THINKING_PROMPTS, closedMarksAt, predictionTargetOf, studyTopicAt, submittedStudyTopic, truthOf,
  type StudyStep,
} from "@/features/study/lib/studyFixtures.testing";
import { HISTORY_CACHE_KEY } from "@/features/learning/lib/learningHistoryCache";
import StudyTopicView from "./StudyTopicView";

/*
 * 절 단위 학습 — 조각 3a(S3a)의 단계 학습 화면(클라이언트): 절마다 예측 → 대조. 정본: 명세(study-note) "조각 3a 의 계약"의 front · "고침 1".
 * 화면은 서버가 준 주제 상태(`initialData`)로 서고, 예측 · 대조를 낸 뒤에는 **응답의 주제 상태**(갱신된 topic)로 다시 그린다 — 스스로 다음 상태를 짐작하지 않는다.
 * 가짜는 브라우저가 부르는 front 의 `/api/…` 다(`fakeFrontRoutes`). 역할 · 이름 · 글자 · 보낸 요청만 본다. DOM 의 약속은 `TESTING-study-predict.md`.
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_ANSWER = "열린 절을 보고 한 답";
const CLAUDE_ANSWER = "Claude 가 열린 절을 보고 한 답";
/** 열 글자가 넘는 예측 */
const MY_PREDICTION = "권한을 둘로 나눠 장치는 운영체제만 만지게 한다";

// ---- 가짜 front 경로 ----

type Reply = (call: BackendCall) => Response | Promise<Response>;
let predictionReply: Reply;
let contrastReply: Reply;
let topicReply: Reply;
let owner: boolean;
let calls: BackendCall[];

const ok = (data: StudyTopicData) => backendResponse(200, { success: true, data });
/** 예측 · 대조 POST 의 응답 — 갱신된 주제 상태 + `already`(backend 는 늘 싣는다) */
const submitted = (data: StudyTopicData, already = false) => ok(submittedStudyTopic(data, already));

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

beforeEach(() => {
  predictionReply = () => submitted(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }));
  contrastReply = () => submitted(studyTopicAt("contrasted2", { prediction2: MY_PREDICTION }));
  topicReply = () => ok(studyTopicAt("start"));
  owner = false;
  ({ calls } = fakeFrontRoutes(async (call) => {
    switch (call.url.pathname) {
      case "/api/study/predictions": return predictionReply(call);
      case "/api/study/contrasts": return contrastReply(call);
      case "/api/study/topic": return topicReply(call);
      case "/api/owner": return backendResponse(200, { success: true, data: { owner } });
      case "/api/chat/history": return backendResponse(200, { success: true, data: { messages: [] } });
      case "/api/chat": return sse([["token", { text: LOCAL_ANSWER }], ["done", {}]]);
      case "/api/chat/escalate": return backendResponse(200, { success: true, data: { answer: CLAUDE_ANSWER, truncated: false } });
      default: return backendRejection(404, "unexpected_path");
    }
  }));
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

// ---- 화면을 읽는 도우미 ----

function renderStudyView(data: StudyTopicData = studyTopicAt("start")) {
  return render(<StudyTopicView topic={STUDY_TOPIC} initialData={data} />);
}
const renderAt = (step: StudyStep) => renderStudyView(studyTopicAt(step));

/** 절 N 의 영역 — 이름이 "절 N"(닫힌 절) 또는 "절 N: <제목>"(열린 절) */
const sectionRegion = (order: number) => screen.getByRole("region", { name: new RegExp(`^절 ${order}(: |$)`) });
const predictionBox = () => screen.getByRole("textbox", { name: "내 예측" });
const predictButton = () => screen.getByRole("button", { name: "예측 내기" });
const contrastSubmitButton = () => screen.getByRole("button", { name: "대조 내기" });
const explanationBox = () => screen.getByRole("textbox", { name: "어디서 왜 달랐나 (한 줄)" });
const chatRegion = () => screen.getByRole("region", { name: "문서에게 질문" });
const tableOfContents = () => screen.getByRole("navigation", { name: "목차" });
/** 목차의 접는 단추 — 목차(nav) 안의 button, 이름에 "목차" */
const contentsToggle = () => within(tableOfContents()).getByRole("button", { name: /목차/ });
/** 목차를 펼쳐 둔다(처음은 접힘 — 고침 2 의 8) */
async function openTableOfContents(user: ReturnType<typeof userEvent.setup>) {
  if (contentsToggle().getAttribute("aria-expanded") !== "true") await user.click(contentsToggle());
  expect(contentsToggle()).toHaveAttribute("aria-expanded", "true");
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

const postsTo = (pathname: string) =>
  calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map((call) => JSON.parse(call.body) as Record<string, unknown>);
const getsTo = (pathname: string) => calls.filter((call) => call.url.pathname === pathname && call.method === "GET");

/** 상태 알림(role="status")들의 글 — 어느 하나에 그 글이 들 때까지 */
async function expectNotice(pattern: RegExp) {
  await waitFor(() => expect(screen.getAllByRole("status").map((element) => element.textContent ?? "").join(" | ")).toMatch(pattern), WAIT);
}

async function writePrediction(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(predictionBox());
  await user.paste(text);
}

/** 예측을 내고 응답의 상태가 그려질 때까지(절 2 의 대조 차례) */
async function predictSection2(user: ReturnType<typeof userEvent.setup>, text = MY_PREDICTION) {
  await writePrediction(user, text);
  await user.click(predictButton());
  await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(1), WAIT);
}

/** 화면 전체의 글(숨긴 것 포함) */
const wholeText = () => document.body.textContent ?? "";

function expectNoClosedMarks(step: StudyStep) {
  for (const mark of closedMarksAt(step)) expect(wholeText(), mark).not.toContain(mark);
}

// ---- 3. 화면 ----

describe("단계 학습 화면 — 닫힌 절은 번호만", () => {
  it("잠긴 절(LOCKED)은 이름이 '절 N'인 영역이고 그 안에 '절 N' 글자만 — 제목 · 글이 없다", async () => {
    renderAt("start");
    for (const order of [3, 4]) {
      const region = sectionRegion(order);
      expect(region).toHaveAccessibleName(`절 ${order}`);
      expect(region.textContent).toContain(`절 ${order}`);
    }
    expectNoClosedMarks("start");
  });

  it("지금 예측할 절(PREDICT)도 이름이 '절 N'이고 제목 · 글이 화면 어디에도 없다", async () => {
    renderAt("start");
    expect(sectionRegion(2)).toHaveAccessibleName("절 2");
    // PREDICT 절의 id 는 응답에 있지만(예측을 보낼 때 쓴다) 화면의 자리 · 목차의 링크로는 쓰지 않는다 — 열린 절만 s-<id>
    expect(document.getElementById(`s-${truthOf(2).id}`)).toBeNull();
    expect(document.querySelector(`a[href="#s-${truthOf(2).id}"]`)).toBeNull();
    expect(wholeText()).not.toContain(truthOf(2).titleMark);
    expect(wholeText()).not.toContain(truthOf(2).bodyMark);
  });

  it("처음부터 열린 읽기만 절(머리말 · 해결하는 문제)은 글 그대로 보인다", async () => {
    renderAt("start");
    expect(sectionRegion(1)).toHaveAccessibleName("절 1: 해결하는 문제");
    expect(within(sectionRegion(1)).getByRole("heading", { name: "해결하는 문제" })).toBeVisible();
    expect(sectionRegion(1).textContent).toContain(truthOf(1).bodyMark);
    expect(wholeText()).toContain(truthOf(0).bodyMark);
  });

  it("절의 영역은 정리 글의 차례대로 놓인다", async () => {
    renderAt("start");
    const regions = [1, 2, 3, 4].map(sectionRegion);
    for (let index = 1; index < regions.length; index += 1) {
      expect(regions[index - 1].compareDocumentPosition(regions[index]) & Node.DOCUMENT_POSITION_FOLLOWING, `절 ${index + 1}`).toBeTruthy();
    }
  });
});

describe("단계 학습 화면 — 예측(지금 절)", () => {
  it("지금 절에는 '예측' 단계의 제목 · 읽기 전 질문 · 빈 쓰기 칸 '내 예측' · '예측 내기' 단추가 있다", async () => {
    renderAt("start");
    const region = sectionRegion(2);
    expect(within(region).getByRole("heading", { name: /^예측/ })).toBeVisible();
    expect(region.textContent).toContain(truthOf(2).preReadingQuestion!);
    expect(within(region).getByRole("textbox", { name: "내 예측" })).toHaveValue("");
    expect(within(region).getByRole("button", { name: "예측 내기" })).toBeInTheDocument();
  });

  it("'생각의 실마리'는 접힌 칸(details)이고 그 안에 공통 질문 셋이 있다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    const region = sectionRegion(2);
    const summary = within(region).getByText("생각의 실마리");
    const details = summary.closest("details");
    expect(details, "생각의 실마리가 details 안의 summary 가 아니다").not.toBeNull();
    expect(details!.open).toBe(false);
    for (const prompt of THINKING_PROMPTS) expect(details!.textContent).toContain(prompt);
    await user.click(summary);
    expect(details!.open).toBe(true);
  });

  it("쓰기 칸이 비었으면 '예측 내기'가 잠겨 있다", async () => {
    renderAt("start");
    expect(predictButton()).toBeDisabled();
  });

  it.each([
    ["공백을 뺀 9자(사이에 공백)", "가 나 다 라 마 바 사 아 자", true],
    ["공백을 뺀 10자(사이에 공백)", "가 나 다 라 마 바 사 아 자 차", false],
    ["공백을 뺀 9자(전각 공백 · NBSP · 탭 · 줄바꿈)", "가　나 다\t라\n마 바 사 아 자", true],
    ["그림 글자 9개(코드 포인트 9 · UTF-16 18)", "😀".repeat(9), true],
    ["그림 글자 10개(코드 포인트 10)", "😀".repeat(10), false],
  ])("쓴 글이 %s 이면(글: %j) '예측 내기'의 잠김 = %s", async (_label, text, locked) => {
    const user = userEvent.setup();
    renderAt("start");
    await writePrediction(user, text);
    if (locked) expect(predictButton()).toBeDisabled();
    else expect(predictButton()).toBeEnabled();
  });

  it.each<StudyStep>(["start", "predicted2"])("'모르겠다' · '건너뛰기' 류의 단추가 없다(%s)", async (step) => {
    renderAt(step);
    // 빈 화면에서 거저 통과하지 않게 — 그 걸음의 내기 단추가 먼저 있어야 한다
    expect(screen.getByRole("button", { name: step === "start" ? "예측 내기" : "대조 내기" })).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: /모르겠|건너뛰|건너 뛰|넘어가|넘기기|생략|포기|skip|pass/i })).toEqual([]);
  });

  it("내면 POST /api/study/predictions 의 본문 = { prediction_id(UUID), topic, 지금 절, prediction }", async () => {
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    const [body] = postsTo("/api/study/predictions");
    expect(body).toEqual({ prediction_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, ...predictionTargetOf(2), prediction: MY_PREDICTION });
  });

  it("내면 응답의 상태로 그 절의 제목과 글이 펼쳐지고 그 아래 대조(세 단추)가 나온다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(sectionRegion(2)).toHaveAccessibleName(`절 2: ${truthOf(2).title}`), WAIT);
    const region = sectionRegion(2);
    expect(within(region).getByRole("heading", { name: truthOf(2).title })).toBeVisible();
    expect(region.textContent).toContain(truthOf(2).bodyMark);
    expect(within(region).getByRole("heading", { name: /^대조/ })).toBeVisible();
    for (const name of ["같았다", "방향은 같았다", "달랐다"]) expect(within(region).getByRole("button", { name })).toBeVisible();
    expect(region.textContent).toContain(MY_PREDICTION);
    expect(screen.queryByRole("textbox", { name: "내 예측" })).toBeNull();
    expectNoClosedMarks("predicted2");
  });

  it("저장 중에는 '예측 내기'가 잠기고 다시 눌러도 요청은 하나다", async () => {
    let release: (response: Response) => void = () => {};
    predictionReply = () => new Promise<Response>((resolve) => { release = resolve; });
    const user = userEvent.setup();
    renderAt("start");
    await writePrediction(user, MY_PREDICTION);
    await user.click(predictButton());
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(1), WAIT);
    expect(predictButton()).toBeDisabled();
    await user.click(predictButton());
    await settle();
    expect(postsTo("/api/study/predictions")).toHaveLength(1);
    await act(async () => release(submitted(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }))));
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(truthOf(2).bodyMark), WAIT);
  });

  it("응답이 already: true 면 '이미 낸' 알림과 함께 서버가 돌려준 처음 예측을 보인다(쓴 글이 아니라)", async () => {
    const firstPrediction = "처음예측표지: 처음에 낸 예측이다";
    predictionReply = () => submitted(studyTopicAt("predicted2", { prediction2: firstPrediction }), true);
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await expectNotice(/이미 낸/);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(firstPrediction), WAIT);
    expect(sectionRegion(2).textContent).not.toContain(MY_PREDICTION);
  });

  it("409 not_current 면 주제 상태를 다시 받아(GET /api/study/topic?topic=) 그것으로 그리고 '다시 불러왔다'고 알린다", async () => {
    const otherTabPrediction = "다른탭예측표지: 다른 탭에서 낸 예측";
    predictionReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("predicted2", { prediction2: otherTabPrediction }));
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(getsTo("/api/study/topic").length).toBeGreaterThanOrEqual(1), WAIT);
    expect(getsTo("/api/study/topic")[0].url.searchParams.get("topic")).toBe(STUDY_TOPIC);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(otherTabPrediction), WAIT);
    expect(within(sectionRegion(2)).getByRole("button", { name: "같았다" })).toBeVisible();
    await expectNotice(/다시 불러왔/);
  });

  it("429 daily_limit 면 '오늘' 한도의 알림 · 쓴 글은 칸에 남고 절은 열리지 않는다", async () => {
    predictionReply = () => backendRejection(429, "daily_limit");
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await expectNotice(/오늘/);
    expect(predictionBox()).toHaveValue(MY_PREDICTION);
    expectNoClosedMarks("start");
  });

  it.each([[429, "new_visitor_rate_limited"], [503, "backend_unreachable"], [503, "storage_unavailable"], [503, "content_unavailable"]])(
    "%i %s 면 '잠시 뒤' 다시 내라는 알림 · 쓴 글은 칸에 남고 단추가 다시 눌린다",
    async (status, code) => {
      predictionReply = () => backendRejection(status, code);
      const user = userEvent.setup();
      renderAt("start");
      await predictSection2(user);
      await expectNotice(/잠시 뒤/);
      expect(predictionBox()).toHaveValue(MY_PREDICTION);
      expect(predictButton()).toBeEnabled();
      expectNoClosedMarks("start");
    },
  );

  it("닿지 못한 뒤 같은 글로 다시 내면 같은 prediction_id 를 보낸다(한 번 낸 것으로 — 멱등)", async () => {
    let attempts = 0;
    predictionReply = () => {
      attempts += 1;
      return attempts === 1 ? backendRejection(503, "backend_unreachable") : submitted(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }));
    };
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await expectNotice(/잠시 뒤/);
    await user.click(predictButton());
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(2), WAIT);
    const [first, second] = postsTo("/api/study/predictions");
    expect(second.prediction_id).toBe(first.prediction_id);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(truthOf(2).bodyMark), WAIT);
  });

  it("응답이 닫힌 절에 제목 · 글을 잘못 실어 와도 화면은 상태로 걸러 그리지 않는다", async () => {
    const leaky = studyTopicAt("predicted2", { prediction2: MY_PREDICTION });
    leaky.sections = leaky.sections.map((section) =>
      section.state === "LOCKED" ? { ...section, id: truthOf(section.order).id, title: truthOf(section.order).title, markdown: truthOf(section.order).markdown } : section);
    predictionReply = () => submitted(leaky);
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(truthOf(2).bodyMark), WAIT);
    expectNoClosedMarks("predicted2");
  });
});

describe("단계 학습 화면 — 대조", () => {
  it("고르기 전에는 '대조 내기'가 잠겨 있고, '같았다' · '방향은 같았다'에는 한 줄 칸이 없다", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    expect(contrastSubmitButton()).toBeDisabled();
    for (const name of ["같았다", "방향은 같았다"]) {
      await user.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByRole("textbox", { name: "어디서 왜 달랐나 (한 줄)" })).toBeNull();
      expect(contrastSubmitButton()).toBeEnabled();
    }
  });

  it.each([["같았다", "SAME"], ["방향은 같았다", "SAME_DIRECTION"]])(
    "'%s'를 골라 내면 본문 = { contrast_id(UUID), topic, section_id, verdict: %s } — 설명은 싣지 않는다",
    async (name, verdict) => {
      const user = userEvent.setup();
      renderAt("predicted2");
      await user.click(screen.getByRole("button", { name }));
      await user.click(contrastSubmitButton());
      await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(1), WAIT);
      const [body] = postsTo("/api/study/contrasts");
      expect(body.explanation ?? null).toBeNull();
      expect({ ...body, explanation: undefined }).toEqual({
        contrast_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, section_id: truthOf(2).id, verdict, explanation: undefined,
      });
    },
  );

  it("'달랐다'를 고르면 한 줄 칸이 생기고 — 비었거나 공백뿐이면 낼 수 없고 — 쓰면 본문에 DIFFERENT 와 그 설명", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    expect(explanationBox()).toHaveValue("");
    expect(contrastSubmitButton()).toBeDisabled();
    await user.type(explanationBox(), "   ");
    expect(contrastSubmitButton()).toBeDisabled();
    await user.clear(explanationBox());
    await user.type(explanationBox(), "권한만으로는 장치를 막지 못했다");
    expect(contrastSubmitButton()).toBeEnabled();
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(1), WAIT);
    expect(postsTo("/api/study/contrasts")[0]).toEqual({
      contrast_id: expect.stringMatching(UUID), topic: STUDY_TOPIC, section_id: truthOf(2).id,
      verdict: "DIFFERENT", explanation: "권한만으로는 장치를 막지 못했다",
    });
  });

  it("'달랐다'의 한 줄 칸은 줄바꿈을 받지 않는 한 줄 입력이다", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    expect(explanationBox().tagName).toBe("INPUT");
  });

  it("내면 응답의 상태로 다음 절의 읽기 전 질문이 나오고 '대조를 저장' 알림 — 앞 절의 글과 내 예측은 그대로", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!), WAIT);
    expect(within(sectionRegion(3)).getByRole("textbox", { name: "내 예측" })).toHaveValue("");
    expect(sectionRegion(2).textContent).toContain(truthOf(2).bodyMark);
    expect(sectionRegion(2).textContent).toContain(MY_PREDICTION);
    await expectNotice(/대조를 저장/);
    expectNoClosedMarks("contrasted2");
  });

  it("저장 중에는 '대조 내기'가 잠긴다", async () => {
    let release: (response: Response) => void = () => {};
    contrastReply = () => new Promise<Response>((resolve) => { release = resolve; });
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(1), WAIT);
    expect(contrastSubmitButton()).toBeDisabled();
    await user.click(contrastSubmitButton());
    await settle();
    expect(postsTo("/api/study/contrasts")).toHaveLength(1);
    await act(async () => release(submitted(studyTopicAt("contrasted2"))));
    await waitFor(() => expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!), WAIT);
  });

  it("409 not_current 면 상태를 다시 받아 그린다", async () => {
    contrastReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("contrasted2"));
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(getsTo("/api/study/topic").length).toBeGreaterThanOrEqual(1), WAIT);
    await waitFor(() => expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!), WAIT);
    await expectNotice(/다시 불러왔/);
  });

  it("읽기만 절은 앞의 네 단계 절이 대조까지 끝난 응답에서 열리면 글 그대로 보인다(예측 칸 없이)", async () => {
    contrastReply = () => submitted(studyTopicAt("contrasted3"));
    const user = userEvent.setup();
    renderAt("predicted3");
    expect(sectionRegion(4)).toHaveAccessibleName("절 4");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(sectionRegion(4)).toHaveAccessibleName(`절 4: ${truthOf(4).title}`), WAIT);
    expect(sectionRegion(4).textContent).toContain(truthOf(4).bodyMark);
    expect(within(sectionRegion(4)).queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "내 예측" })).toBeNull();
  });
});

describe("단계 학습 화면 — 다시 오면 서버의 상태대로", () => {
  it("대조 차례(CONTRAST)로 오면 그 절의 글 · 내 예측과 대조의 세 단추", async () => {
    renderAt("predicted2");
    const region = sectionRegion(2);
    expect(region.textContent).toContain(truthOf(2).bodyMark);
    expect(region.textContent).toContain(PREDICTION_OF_2);
    expect(within(region).getByRole("button", { name: "달랐다" })).toBeVisible();
    expectNoClosedMarks("predicted2");
  });

  it("대조를 낸 절(CONTRASTED)은 글 · 내 예측 · 고른 대조가 보이고 대조 단추는 없다 — 다음 절은 예측 차례", async () => {
    renderAt("contrasted2");
    const region = sectionRegion(2);
    expect(region.textContent).toContain(truthOf(2).bodyMark);
    expect(region.textContent).toContain(PREDICTION_OF_2);
    expect(region.textContent).toContain("방향은 같았다");
    expect(within(region).queryByRole("button", { name: /^(같았다|방향은 같았다|달랐다)$/ })).toBeNull();
    expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!);
    expectNoClosedMarks("contrasted2");
  });

  it("'달랐다'로 낸 절은 그 한 줄 설명도 보인다", async () => {
    renderStudyView(studyTopicAt("contrasted2", { contrast2: { verdict: "DIFFERENT", explanation: "설명표지: 권한만으로는 부족했다" } }));
    expect(sectionRegion(2).textContent).toContain("달랐다");
    expect(sectionRegion(2).textContent).toContain("설명표지: 권한만으로는 부족했다");
  });
});

describe("단계 학습 화면 — 목차는 열린 절의 제목만", () => {
  it("처음 — 열린 절(머리말 제외)은 제목의 링크(#s-<id>), 닫힌 절은 '절 N' 글자(링크 아님)로 차례대로", async () => {
    const user = userEvent.setup();
    renderAt("start");
    await openTableOfContents(user);
    const toc = tableOfContents();
    const links = within(toc).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["해결하는 문제"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([`#s-${truthOf(1).id}`]);
    expect(within(toc).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["해결하는 문제", "절 2", "절 3", "절 4"]);
    for (const mark of closedMarksAt("start")) expect(toc.textContent, mark).not.toContain(mark);
  });

  it("열린 절의 영역은 id 가 s-<절의 id> 다 — 목차의 링크가 닿는다", async () => {
    renderAt("contrasted2");
    expect(document.getElementById(`s-${truthOf(2).id}`)).toBe(sectionRegion(2));
    expect(document.getElementById(`s-${truthOf(1).id}`)).toBe(sectionRegion(1));
  });

  it("예측을 내 절이 열리면 목차에 그 제목의 링크가 더해진다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    await openTableOfContents(user);
    await predictSection2(user);
    await waitFor(() => expect(within(tableOfContents()).getAllByRole("link").map((link) => link.textContent))
      .toEqual(["해결하는 문제", truthOf(2).title]), WAIT);
    expect(within(tableOfContents()).getAllByRole("listitem").map((item) => item.textContent))
      .toEqual(["해결하는 문제", truthOf(2).title, "절 3", "절 4"]);
  });
});

// ---- 4. 채팅 ----

describe("단계 학습 화면 — 채팅은 study_topic 을 싣는다", () => {
  async function askInChat(user: ReturnType<typeof userEvent.setup>, question: string) {
    const before = postsTo("/api/chat").length;
    await user.type(within(chatRegion()).getByRole("textbox"), question);
    await user.click(within(chatRegion()).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(postsTo("/api/chat")).toHaveLength(before + 1), WAIT);
    await within(chatRegion()).findAllByText(LOCAL_ANSWER, undefined, WAIT);
    return postsTo("/api/chat")[before];
  }

  it("대화 기록은 GET /api/chat/history?study_topic=<주제> 로 받는다(doc_path 없이 — 위키 채팅의 기록이 아니다)", async () => {
    renderAt("start");
    await waitFor(() => expect(getsTo("/api/chat/history").length).toBeGreaterThanOrEqual(1), WAIT);
    for (const call of getsTo("/api/chat/history")) {
      expect(call.url.searchParams.has("doc_path"), "학습 채팅의 기록 조회에 doc_path 가 실렸다").toBe(false);
      expect(call.url.searchParams.get("study_topic")).toBe(STUDY_TOPIC);
    }
  });

  it("질문의 본문 = { doc_path: <정리 글>, question, study_topic } — companion_doc_path · section_id 가 없다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    const body = await askInChat(user, "커널 모드란?");
    expect(body).toEqual({ doc_path: STUDY_SUMMARY_PATH, question: "커널 모드란?", study_topic: STUDY_TOPIC });
  });

  it("Claude 로 넘기는 본문에도 study_topic 이 있고 companion_doc_path 가 없다", async () => {
    owner = true;
    const user = userEvent.setup();
    renderAt("start");
    await askInChat(user, "커널 모드란?");
    await user.click(await within(chatRegion()).findByRole("button", { name: "더 정확한 답변 (Claude)" }, WAIT));
    await within(chatRegion()).findByText(CLAUDE_ANSWER, undefined, WAIT);
    expect(postsTo("/api/chat/escalate")).toEqual([{ doc_path: STUDY_SUMMARY_PATH, question: "커널 모드란?", study_topic: STUDY_TOPIC }]);
  });

  it("'이 절에 질문' 단추는 열린 절(머리말 제외)에만 — 닫힌 절에는 없다", async () => {
    renderAt("predicted2");
    const expected = [`이 절에 질문: 해결하는 문제`, `이 절에 질문: ${truthOf(2).title}`];
    for (const name of expected) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^이 절에 질문/ })).toHaveLength(expected.length);
    for (const order of [3, 4]) expect(within(sectionRegion(order)).queryByRole("button", { name: /이 절에 질문/ })).toBeNull();
  });

  it("처음 화면에서는 지금 예측할 절에도 '이 절에 질문' 단추가 없다", async () => {
    renderAt("start");
    expect(within(sectionRegion(2)).queryByRole("button", { name: /이 절에 질문/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: /^이 절에 질문/ })).toHaveLength(1);
  });

  it("열린 절의 '이 절에 질문'을 누르면 그 뒤 본문에 section_id 가 그 절의 id 다(study_topic 과 함께)", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    await waitFor(() => expect(chatRegion().textContent).toContain(`대상: ${truthOf(2).title}`), WAIT);
    const body = await askInChat(user, "두 모드는 왜 필요한가?");
    expect(body).toEqual({ doc_path: STUDY_SUMMARY_PATH, question: "두 모드는 왜 필요한가?", study_topic: STUDY_TOPIC, section_id: truthOf(2).id });
  });
});

// ---- 6. 접근성 ----

describe("단계 학습 화면 — 접근성", () => {
  it("상태 알림(role=status)이 있고 예측을 내면 '예측을 저장' 알림이 든다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(1);
    await predictSection2(user);
    await expectNotice(/예측을 저장/);
  });

  it("대조의 세 단추는 고른 것만 aria-pressed=true 다", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    const names = ["같았다", "방향은 같았다", "달랐다"];
    for (const name of names) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    expect(names.map((name) => screen.getByRole("button", { name }).getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
  });

  it("키보드만으로 예측 → 대조 → 다음 절의 예측 칸까지 간다", async () => {
    const user = userEvent.setup();
    renderAt("start");
    /** Tab 을 눌러 그 요소에 초점이 갈 때까지(최대 60번) */
    async function tabTo(target: () => HTMLElement) {
      for (let count = 0; count < 60; count += 1) {
        if (document.activeElement === target()) return;
        await user.tab();
      }
      expect(document.activeElement, "Tab 으로 닿지 못했다").toBe(target());
    }
    await tabTo(predictionBox);
    await user.keyboard(MY_PREDICTION);
    await tabTo(predictButton);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(1), WAIT);
    await waitFor(() => expect(screen.getByRole("button", { name: "같았다" })).toBeVisible(), WAIT);
    await tabTo(() => screen.getByRole("button", { name: "같았다" }));
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: "같았다" })).toHaveAttribute("aria-pressed", "true");
    await tabTo(contrastSubmitButton);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(1), WAIT);
    await waitFor(() => expect(within(sectionRegion(3)).getByRole("textbox", { name: "내 예측" })).toBeInTheDocument(), WAIT);
    await tabTo(() => within(sectionRegion(3)).getByRole("textbox", { name: "내 예측" }));
  });
});

// ---- 리뷰 루프 1회차 뒤(명세 "조각 3a 의 계약 — 고침 2" 의 3 · 8 과 고장 내도 통과하던 것) ----

/** 그 차례의 절을 바꾼 상태 — 판이 바뀌어 같은 차례에 다른 절(다른 id)이 온 것 등 */
function withSection(data: StudyTopicData, order: number, change: Partial<StudyTopicData["sections"][number]>): StudyTopicData {
  return { ...data, sections: data.sections.map((section) => (section.order === order ? { ...section, ...change } : section)) };
}
const NEW_EDITION_ID = "e5e5e5e5";
const NEW_EDITION_QUESTION = "새판질문표지: 판이 바뀐 뒤의 읽기 전 질문";

describe("고침 2 — 목차는 처음에 접힌다", () => {
  it("목차의 접는 단추는 처음 aria-expanded=false 이고 링크가 접근성 트리에 없다 — 누르면 펼쳐져 열린 절의 링크만 보인다", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    expect(contentsToggle()).toHaveAttribute("aria-expanded", "false");
    expect(within(tableOfContents()).queryAllByRole("link")).toEqual([]);
    await user.click(contentsToggle());
    expect(contentsToggle()).toHaveAttribute("aria-expanded", "true");
    expect(within(tableOfContents()).getAllByRole("link").map((link) => link.textContent)).toEqual(["해결하는 문제", truthOf(2).title]);
    await user.click(contentsToggle());
    expect(within(tableOfContents()).queryAllByRole("link")).toEqual([]);
  });
});

describe("고침 2 — 낸 뒤 초점은 다음 단계의 제목으로", () => {
  it("예측을 내면 초점이 열린 절의 제목(그 절의 region 안 · 이름 = 절의 제목)에 있다 — 대조 단계 제목이 아니다(고침 3 의 2)", async () => {
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expectFocusOnSectionTitle(2), WAIT);
  });

  it("대조를 내면 초점이 다음 절의 '예측' 단계 제목에 있다", async () => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(3)).getByRole("heading", { name: /^예측/ })), WAIT);
  });
});

describe("고침 2 — 예측 칸의 상태는 절의 id 에 묶인다", () => {
  it("409 뒤 다시 받은 상태에서 같은 차례의 PREDICT 절 id 가 다르면 쓰던 글이 비고, 다음 제출은 새 prediction_id 와 새 section_id", async () => {
    let attempts = 0;
    predictionReply = () => {
      attempts += 1;
      return attempts === 1
        ? backendRejection(409, "not_current")
        : submitted(withSection(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), 2, { id: NEW_EDITION_ID }));
    };
    topicReply = () => ok(withSection(studyTopicAt("start"), 2, { id: NEW_EDITION_ID, pre_reading_question: NEW_EDITION_QUESTION }));
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(NEW_EDITION_QUESTION), WAIT);
    expect(predictionBox()).toHaveValue("");
    await writePrediction(user, MY_PREDICTION);   // 같은 글이어도 다른 절이다
    await user.click(predictButton());
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(2), WAIT);
    const [first, second] = postsTo("/api/study/predictions");
    expect(first.section_id).toBe(truthOf(2).id);
    expect(second.section_id).toBe(NEW_EDITION_ID);
    expect(second.prediction_id).toMatch(UUID);
    expect(second.prediction_id).not.toBe(first.prediction_id);
  });

  it("다시 받은 상태에서 같은 절(같은 id)이 여전히 예측 차례면 쓰던 글이 남는다", async () => {
    predictionReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("start"));
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await expectNotice(/다시 불러왔/);
    expect(predictionBox()).toHaveValue(MY_PREDICTION);
  });
});

describe("고침 2 — 다시 받은 상태에서 대상 절이 닫히면 채팅의 대상을 푼다", () => {
  it("대상으로 고른 열린 절이 409 뒤 다시 받은 상태에서 닫힌 절이면 채팅 머리의 대상이 사라지고 본문에 section_id 가 없다", async () => {
    contrastReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("start"));   // 판이 바뀌어 절 2 가 다시 예측 차례(닫힘)
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    await waitFor(() => expect(chatRegion().textContent).toContain(`대상: ${truthOf(2).title}`), WAIT);
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(sectionRegion(2)).toHaveAccessibleName("절 2"), WAIT);
    await waitFor(() => expect(chatRegion().textContent).not.toContain("대상:"), WAIT);
    expect(chatRegion().textContent).not.toContain(truthOf(2).titleMark);
    await user.type(within(chatRegion()).getByRole("textbox"), "무엇인가?");
    await user.click(within(chatRegion()).getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(postsTo("/api/chat")).toHaveLength(1), WAIT);
    expect(postsTo("/api/chat")[0]).not.toHaveProperty("section_id");
  });

  it("대상 절이 다시 받은 상태에서도 열린 절이면 대상이 남는다", async () => {
    contrastReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("contrasted2"));
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await expectNotice(/다시 불러왔/);
    expect(chatRegion().textContent).toContain(`대상: ${truthOf(2).title}`);
  });
});

describe("고침 2 의 3 — 공백 · 제어 글자(backend 와 같은 집합)", () => {
  const NINE = ["가", "나", "다", "라", "마", "바", "사", "아", "자"];
  it.each([
    ["U+0085 는 공백 — 9자를 U+0085 로 이으면 공백을 뺀 9자", true, NINE.join("\u0085")],
    ["U+FEFF 는 공백이 아니다 — 9자 + U+FEFF 는 10자", false, NINE.join("") + "﻿"],
    ["C0 제어 글자 U+0001 이 있으면", true, NINE.join("") + "차카\u0001"],
    ["C0 제어 글자 U+001C 가 있으면", true, NINE.join("") + "차카\u001c"],
    ["U+000B(세로 탭) 가 있으면", true, NINE.join("") + "차카\u000b"],
    ["U+007F 가 있으면", true, NINE.join("") + "차카\u007f"],
    ["홀로 선 서로게이트가 있으면", true, NINE.join("") + "차카\ud800"],
    ["탭 · 줄바꿈(LF · CR)은 받는다", false, NINE.join("\t") + "\r\n차"],
    ["코드 포인트 4,000(그림 글자)은 받는다", false, "😀".repeat(4_000)],
    ["코드 포인트 4,001 이면", true, "😀".repeat(4_001)],
  ])("예측: %s → '예측 내기' 잠김 = %s", async (_label, locked, text) => {
    const user = userEvent.setup();
    renderAt("start");
    await writePrediction(user, text);
    if (!text.includes("\r")) expect(predictionBox()).toHaveValue(text);   // 그 글자가 칸에 실제로 들어갔다(CR 은 칸이 LF 로 고칠 수 있다)
    if (locked) expect(predictButton()).toBeDisabled();
    else expect(predictButton()).toBeEnabled();
  });

  it.each([
    ["U+000B", true, "권한만으로는\u000b부족했다"],
    ["U+000C", true, "권한만으로는\u000c부족했다"],
    ["U+2028", true, "권한만으로는 부족했다"],
    ["U+0085", true, "권한만으로는\u0085부족했다"],
    ["U+0001", true, "권한만으로는\u0001부족했다"],
    ["코드 포인트 1,000(그림 글자)", false, "😀".repeat(1_000)],
    ["코드 포인트 1,001", true, "😀".repeat(1_001)],
  ])("대조 설명: %s → '대조 내기' 잠김 = %s", async (_label, locked, text) => {
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    await user.click(explanationBox());
    await user.paste(text);
    expect(explanationBox()).toHaveValue(text);
    if (locked) expect(contrastSubmitButton()).toBeDisabled();
    else expect(contrastSubmitButton()).toBeEnabled();
  });
});

describe("리뷰 1회차 — 고장 내도 통과하던 것", () => {
  it("응답의 절이 차례대로 오지 않아도 화면은 order 의 차례로 그린다", async () => {
    const shuffled = studyTopicAt("predicted2", { prediction2: MY_PREDICTION });
    predictionReply = () => submitted({ ...shuffled, sections: [...shuffled.sections].reverse() });
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(sectionRegion(2).textContent).toContain(truthOf(2).bodyMark), WAIT);
    const regions = [1, 2, 3, 4].map(sectionRegion);
    for (let index = 1; index < regions.length; index += 1) {
      expect(regions[index - 1].compareDocumentPosition(regions[index]) & Node.DOCUMENT_POSITION_FOLLOWING, `절 ${index + 1}`).toBeTruthy();
    }
  });

  it.each<[string, (data: StudyTopicData) => unknown]>([
    ["같은 차례가 둘", (data) => ({ ...data, sections: [...data.sections, { ...data.sections[3] }] })],
    ["sections 가 배열이 아님", (data) => ({ ...data, sections: "절" })],
    ["예측 차례(PREDICT) 절에 읽기 전 질문이 없음", (data) => withSection(data, 3, { pre_reading_question: undefined })],
  ])("POST 응답의 꼴이 틀리면(%s) 그 답으로 그리지 않고 주제 상태를 다시 받아 그린다", async (_label, broken) => {
    contrastReply = () => backendResponse(200, { success: true, data: { ...(broken(studyTopicAt("contrasted2")) as object), already: false } });
    topicReply = () => ok(studyTopicAt("contrasted2"));
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(getsTo("/api/study/topic").length).toBeGreaterThanOrEqual(1), WAIT);
    await waitFor(() => expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!), WAIT);
    expect(screen.getAllByRole("region", { name: /^절 3(: |$)/ })).toHaveLength(1);
  });

  it("대조가 닿지 못한 뒤 같은 갈래 · 같은 글로 다시 내면 같은 contrast_id", async () => {
    let attempts = 0;
    contrastReply = () => {
      attempts += 1;
      return attempts === 1 ? backendRejection(503, "storage_unavailable") : submitted(studyTopicAt("contrasted2"));
    };
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await expectNotice(/잠시 뒤/);
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(2), WAIT);
    const [first, second] = postsTo("/api/study/contrasts");
    expect(second.contrast_id).toBe(first.contrast_id);
  });

  it.each([
    ["예측", "/api/study/predictions", "prediction_id"],
    ["대조", "/api/study/contrasts", "contrast_id"],
  ])("%s가 409 id_taken 이면 다음 제출은 새 id 를 쓴다", async (kind, path, idName) => {
    let attempts = 0;
    const reply: Reply = () => {
      attempts += 1;
      return attempts === 1 ? backendRejection(409, "id_taken")
        : submitted(kind === "예측" ? studyTopicAt("predicted2", { prediction2: MY_PREDICTION }) : studyTopicAt("contrasted2"));
    };
    if (kind === "예측") predictionReply = reply; else contrastReply = reply;
    const user = userEvent.setup();
    renderAt(kind === "예측" ? "start" : "predicted2");
    const submitButton = () => (kind === "예측" ? predictButton() : contrastSubmitButton());
    if (kind === "예측") await writePrediction(user, MY_PREDICTION);
    else await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(submitButton());
    await waitFor(() => expect(postsTo(path)).toHaveLength(1), WAIT);
    await waitFor(() => expect(submitButton()).toBeEnabled(), WAIT);
    await user.click(submitButton());
    await waitFor(() => expect(postsTo(path)).toHaveLength(2), WAIT);
    const [first, second] = postsTo(path);
    expect(second[idName]).toMatch(UUID);
    expect(second[idName]).not.toBe(first[idName]);
  });
});

// ---- 리뷰 루프 2회차 뒤(명세 "조각 3a 의 계약 — 고침 3" 의 2 와 고장 내도 통과하던 것) ----

/** 초점이 절 N 의 제목(열린 절의 region 안의 heading · 이름 = 절의 제목 · tabIndex=-1)에 있다 */
function expectFocusOnSectionTitle(order: number) {
  const focused = document.activeElement as HTMLElement;
  expect(focused.tagName, "초점이 제목(h1 ~ h6)에 없다").toMatch(/^H[1-6]$/);
  expect(focused.closest("section"), "초점이 그 절의 region 안에 없다").toBe(sectionRegion(order));
  expect(focused).toHaveAccessibleName(truthOf(order).title);
  expect(focused.getAttribute("tabindex")).toBe("-1");
}
/** 초점이 알림 줄(role=status) 가운데 하나에 있다 */
function expectFocusOnNotice() {
  expect(screen.getAllByRole("status")).toContain(document.activeElement);
}

describe("고침 3 — 낸 뒤 초점은 다음 상태에서 실제로 할 일로", () => {
  it("대조를 내 다음 절이 이미 예측이 있어 대조 차례(CONTRAST)면 초점은 그 절의 '대조' 단계 제목", async () => {
    contrastReply = () => submitted(studyTopicAt("predicted3"));
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(document.activeElement).toBe(within(sectionRegion(3)).getByRole("heading", { name: /^대조/ })), WAIT);
  });

  it("마지막 네 단계 절의 대조를 내 할 일이 없으면 초점은 알림 줄(role=status)", async () => {
    contrastReply = () => submitted(studyTopicAt("contrasted3"));
    const user = userEvent.setup();
    renderAt("predicted3");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(sectionRegion(4).textContent).toContain(truthOf(4).bodyMark), WAIT);
    await waitFor(() => expectFocusOnNotice(), WAIT);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("응답이 already: true 면 초점은 알림 줄", async () => {
    contrastReply = () => submitted(studyTopicAt("contrasted3"), true);
    const user = userEvent.setup();
    renderAt("predicted3");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await expectNotice(/이미 낸/);
    await waitFor(() => expectFocusOnNotice(), WAIT);
  });

  it.each([
    ["예측", "start"],
    ["대조", "predicted2"],
  ] as const)("%s 를 낸 뒤 409 not_current 로 다시 받으면 초점은 BODY 가 아니다(알림 줄 또는 지금 할 일)", async (kind, step) => {
    if (kind === "예측") predictionReply = () => backendRejection(409, "not_current");
    else contrastReply = () => backendRejection(409, "not_current");
    topicReply = () => ok(studyTopicAt("contrasted2"));
    const user = userEvent.setup();
    renderAt(step);
    if (kind === "예측") await predictSection2(user);
    else {
      await user.click(screen.getByRole("button", { name: "같았다" }));
      await user.click(contrastSubmitButton());
    }
    await expectNotice(/다시 불러왔/);
    await waitFor(() => expect(document.activeElement).not.toBe(document.body), WAIT);
    const focused = document.activeElement as HTMLElement;
    const onNotice = screen.getAllByRole("status").includes(focused);
    const onStepTitle = /^H[1-6]$/.test(focused.tagName) && /^(예측|대조)/.test(focused.textContent ?? "");
    expect(onNotice || onStepTitle, `초점: <${focused.tagName}> ${focused.textContent}`).toBe(true);
  });
});

describe("리뷰 2회차 — 고장 내도 통과하던 것", () => {
  it("U+1680(오검 공백)은 공백이다 — 9자를 U+1680 으로 이으면 '예측 내기' 잠김", async () => {
    const user = userEvent.setup();
    renderAt("start");
    const text = ["가", "나", "다", "라", "마", "바", "사", "아", "자"].join(" ");
    await writePrediction(user, text);
    expect(predictionBox()).toHaveValue(text);
    expect(predictButton()).toBeDisabled();
  });

  it("대조 칸의 상태는 절의 id 에 묶인다 — 다시 받은 상태에서 같은 차례의 CONTRAST 절 id 가 다르면 고른 판정 · 설명이 비고, 다음 제출은 새 contrast_id 와 새 section_id", async () => {
    let attempts = 0;
    contrastReply = () => {
      attempts += 1;
      return attempts === 1 ? backendRejection(409, "not_current") : submitted(studyTopicAt("contrasted2"));
    };
    topicReply = () => ok(withSection(studyTopicAt("predicted2"), 2, { id: NEW_EDITION_ID }));
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    await user.click(explanationBox());
    await user.paste("권한만으로는 부족했다");
    await user.click(contrastSubmitButton());
    await expectNotice(/다시 불러왔/);
    await waitFor(() => expect(screen.getByRole("button", { name: "달랐다" })).toHaveAttribute("aria-pressed", "false"), WAIT);
    expect(screen.queryByRole("textbox", { name: "어디서 왜 달랐나 (한 줄)" })).toBeNull();
    expect(contrastSubmitButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "달랐다" }));
    expect(explanationBox()).toHaveValue("");
    await user.click(explanationBox());
    await user.paste("권한만으로는 부족했다");
    await user.click(contrastSubmitButton());
    await waitFor(() => expect(postsTo("/api/study/contrasts")).toHaveLength(2), WAIT);
    const [first, second] = postsTo("/api/study/contrasts");
    expect(first.section_id).toBe(truthOf(2).id);
    expect(second.section_id).toBe(NEW_EDITION_ID);
    expect(second.contrast_id).toMatch(UUID);
    expect(second.contrast_id).not.toBe(first.contrast_id);
  });
});

// ---- 리뷰 루프 3회차의 낮음 둘 ----

describe("리뷰 3회차 — already 의 초점 · ## 절의 제목", () => {
  it("예측의 응답이 already: true 면 다음 할 일(대조)이 남아 있어도 초점은 알림 줄", async () => {
    predictionReply = () => submitted(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), true);
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await expectNotice(/이미 낸/);
    await waitFor(() => expectFocusOnNotice(), WAIT);
  });

  it("앞 절 대조의 응답이 already: true 면 다음 절의 예측이 남아 있어도 초점은 알림 줄", async () => {
    contrastReply = () => submitted(studyTopicAt("contrasted2"), true);
    const user = userEvent.setup();
    renderAt("predicted2");
    await user.click(screen.getByRole("button", { name: "같았다" }));
    await user.click(contrastSubmitButton());
    await expectNotice(/이미 낸/);
    await waitFor(() => expect(sectionRegion(3).textContent).toContain(truthOf(3).preReadingQuestion!), WAIT);
    await waitFor(() => expectFocusOnNotice(), WAIT);
  });

  it("## 수준의 네 단계 절을 예측하면 초점은 그 절의 H2 제목 — 같은 region 의 '대조' 단계 제목(h3)이 아니다", async () => {
    const h2Markdown = `## ${truthOf(2).title}\n\n${truthOf(2).bodyMark}: CPU 는 두 모드를 오간다.\n\n`;
    predictionReply = () => submitted(withSection(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), 2, { markdown: h2Markdown }));
    const user = userEvent.setup();
    renderAt("start");
    await predictSection2(user);
    await waitFor(() => expect(within(sectionRegion(2)).getByRole("heading", { name: /^대조/ })).toBeInTheDocument(), WAIT);
    await waitFor(() => expectFocusOnSectionTitle(2), WAIT);
    expect(document.activeElement!.tagName).toBe("H2");
  });
});

describe("쥔 공부 기록", () => {
  it("첫 예측을 저장하면 쥔 '기록 없음'을 버린다 — 공부 기록을 부르지는 않는다", async () => {
    window.localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), history: null }));
    const user = userEvent.setup();
    renderStudyView();
    await predictSection2(user);
    await waitFor(() => expect(window.localStorage.getItem(HISTORY_CACHE_KEY)).toBeNull(), WAIT);
    expect(getsTo("/api/learning/history")).toHaveLength(0);
  });
});

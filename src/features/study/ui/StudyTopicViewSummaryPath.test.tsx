// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import type { StudyTopicData } from "@/features/study/lib/studyTopic";
import { STUDY_SUMMARY_PATH, STUDY_TOPIC, studyTopicAt, submittedStudyTopic, truthOf } from "@/features/study/lib/studyFixtures.testing";
import StudyTopicView from "./StudyTopicView";

/*
 * 변천사(`history/`) 갱신 task 02 — front 3(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」 front 3 · backend 2).
 * 단계 학습 화면이 쓰는 정리 글의 경로(채팅의 `doc_path` · 글 안 링크의 해석)는 **backend 가 주제 응답에 실어 준 것**(`summary_path`)을 쓴다.
 * - history 의 편 → `<주제>/post.md` · cs → `<주제>/2-summary.md`(backend 가 준 그대로).
 * - 응답에 그 칸이 없으면(옛 backend) 지금처럼 `<주제>/2-summary.md`.
 * 칸의 이름 `summary_path` 는 계약 문장에 없어 이 테스트가 정했다(다른 칸과 같은 snake_case — 설계 검증 second.md 지적 10 의 이름).
 * 준비는 `StudyTopicView.test.tsx` 의 관례(가짜 front 경로 · 보낸 요청만 본다).
 */

vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: router.push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/study/history/rust/01-소유권",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const WAIT = { timeout: 5_000 };
const LOCAL_ANSWER = "열린 절을 보고 한 답";
const CLAUDE_ANSWER = "Claude 가 열린 절을 보고 한 답";
const MY_PREDICTION = "권한을 둘로 나눠 장치는 운영체제만 만지게 한다";

const HISTORY_TOPIC = "history/rust/01-소유권";
const HISTORY_POST_PATH = `${HISTORY_TOPIC}/post.md`;

/** 주제 상태(fixture)를 다른 주제 · 정리 글 경로로 — `summaryPath` 가 undefined 면 칸을 싣지 않는다(옛 backend) */
function topicData(base: StudyTopicData, topic: string, summaryPath: string | undefined): StudyTopicData {
  return { ...base, topic, ...(summaryPath === undefined ? {} : { summary_path: summaryPath }) };
}

let owner: boolean;
let predictionReply: (call: BackendCall) => Response;
let calls: BackendCall[];

function sse(events: [string, unknown][]): Response {
  const text = events.map(([name, data]) => `event:${name}\ndata:${JSON.stringify(data)}\n\n`).join("");
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

beforeEach(() => {
  owner = false;
  router.push.mockReset();
  predictionReply = () => backendResponse(200, {
    success: true, data: submittedStudyTopic(topicData(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), HISTORY_TOPIC, HISTORY_POST_PATH)),
  });
  ({ calls } = fakeFrontRoutes(async (call) => {
    switch (call.url.pathname) {
      case "/api/study/predictions": return predictionReply(call);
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

const chatRegion = () => screen.getByRole("region", { name: "문서에게 질문" });
const postsTo = (pathname: string) =>
  calls.filter((call) => call.url.pathname === pathname && call.method === "POST").map((call) => JSON.parse(call.body) as Record<string, unknown>);

async function askInChat(user: ReturnType<typeof userEvent.setup>, question: string) {
  const before = postsTo("/api/chat").length;
  await user.type(within(chatRegion()).getByRole("textbox"), question);
  await user.click(within(chatRegion()).getByRole("button", { name: "보내기" }));
  await waitFor(() => expect(postsTo("/api/chat")).toHaveLength(before + 1), WAIT);
  await within(chatRegion()).findAllByText(LOCAL_ANSWER, undefined, WAIT);
  return postsTo("/api/chat")[before];
}

describe("단계 학습 화면 — 채팅이 여는 글은 backend 가 준 정리 글의 경로", () => {
  it("history 의 편: 응답의 summary_path(<주제>/post.md)가 채팅 본문의 doc_path 다", async () => {
    const user = userEvent.setup();
    render(<StudyTopicView topic={HISTORY_TOPIC} initialData={topicData(studyTopicAt("start"), HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    const body = await askInChat(user, "소유권은 왜 생겼나?");
    expect(body).toEqual({ doc_path: HISTORY_POST_PATH, question: "소유권은 왜 생겼나?", study_topic: HISTORY_TOPIC });
  });

  it("history 의 편: Claude 로 넘기는 본문의 doc_path 도 post.md 다", async () => {
    owner = true;
    const user = userEvent.setup();
    render(<StudyTopicView topic={HISTORY_TOPIC} initialData={topicData(studyTopicAt("start"), HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    await askInChat(user, "소유권은 왜 생겼나?");
    await user.click(await within(chatRegion()).findByRole("button", { name: "더 정확한 답변 (Claude)" }, WAIT));
    await within(chatRegion()).findByText(CLAUDE_ANSWER, undefined, WAIT);
    expect(postsTo("/api/chat/escalate")).toEqual([{ doc_path: HISTORY_POST_PATH, question: "소유권은 왜 생겼나?", study_topic: HISTORY_TOPIC }]);
  });

  it("history 의 편: '이 절에 질문'으로 고른 절의 본문에도 doc_path 는 post.md 다(section_id 와 함께)", async () => {
    const user = userEvent.setup();
    render(<StudyTopicView topic={HISTORY_TOPIC}
                           initialData={topicData(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    await user.click(screen.getByRole("button", { name: `이 절에 질문: ${truthOf(2).title}` }));
    await waitFor(() => expect(chatRegion().textContent).toContain(`대상: ${truthOf(2).title}`), WAIT);
    const body = await askInChat(user, "두 모드는 왜 필요한가?");
    expect(body).toEqual({ doc_path: HISTORY_POST_PATH, question: "두 모드는 왜 필요한가?", study_topic: HISTORY_TOPIC, section_id: truthOf(2).id });
  });

  it("예측을 낸 뒤(응답의 주제 상태로 다시 그린 뒤)에도 채팅의 doc_path 는 post.md 다", async () => {
    const user = userEvent.setup();
    render(<StudyTopicView topic={HISTORY_TOPIC} initialData={topicData(studyTopicAt("start"), HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    await user.click(screen.getByRole("textbox", { name: "내 예측" }));
    await user.paste(MY_PREDICTION);
    await user.click(screen.getByRole("button", { name: "예측 내기" }));
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(1), WAIT);
    await screen.findByRole("button", { name: "대조 내기" }, WAIT);
    const body = await askInChat(user, "예측 뒤의 질문");
    expect(body.doc_path).toBe(HISTORY_POST_PATH);
  });

  it("cs 의 주제: 응답의 summary_path(<주제>/2-summary.md)를 그대로 쓴다 — 지금과 같은 본문", async () => {
    const user = userEvent.setup();
    render(<StudyTopicView topic={STUDY_TOPIC} initialData={topicData(studyTopicAt("start"), STUDY_TOPIC, STUDY_SUMMARY_PATH)} />);
    const body = await askInChat(user, "커널 모드란?");
    expect(body).toEqual({ doc_path: STUDY_SUMMARY_PATH, question: "커널 모드란?", study_topic: STUDY_TOPIC });
  });

  it.each<[string, string]>([["cs 의 주제", STUDY_TOPIC], ["history 의 편", HISTORY_TOPIC]])(
    "응답에 summary_path 칸이 없으면(옛 backend · %s) 지금처럼 <주제>/2-summary.md", async (_label, topic) => {
      const user = userEvent.setup();
      render(<StudyTopicView topic={topic} initialData={topicData(studyTopicAt("start"), topic, undefined)} />);
      const body = await askInChat(user, "칸이 없을 때의 질문");
      expect(body.doc_path).toBe(`${topic}/2-summary.md`);
    },
  );
});

describe("단계 학습 화면 — 글 안의 링크는 정리 글(post.md)의 자리에서 푼다", () => {
  it("history 의 편: 절 글의 상대 링크(../02-에디션/post.md)는 /wiki/history/rust/02-에디션/post 로 열린다", async () => {
    const user = userEvent.setup();
    const base = studyTopicAt("start");
    const withLink: StudyTopicData = {
      ...base,
      sections: base.sections.map((section) => (section.order === 1
        ? { ...section, markdown: `${section.markdown}[에디션 편으로](../02-에디션/post.md)\n` } : section)),
    };
    render(<StudyTopicView topic={HISTORY_TOPIC} initialData={topicData(withLink, HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    const link = screen.getByRole("link", { name: "에디션 편으로" });
    expect(decodeURI(link.getAttribute("href") ?? "")).toBe("/wiki/history/rust/02-에디션/post");
    await user.click(link);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(decodeURI(router.push.mock.calls[0][0] as string)).toBe("/wiki/history/rust/02-에디션/post");
  });
});

describe("단계 학습 화면 — 한 번 받은 정리 글의 경로는 그 화면에서 유지한다(명세 front 3 의 덧붙임)", () => {
  it("처음 응답에만 summary_path 가 있고 예측의 응답에는 없을 때 — 예측 뒤의 채팅 · Claude 로 넘기는 본문의 doc_path 가 계속 post.md", async () => {
    owner = true;
    predictionReply = () => backendResponse(200, {
      success: true, data: submittedStudyTopic(topicData(studyTopicAt("predicted2", { prediction2: MY_PREDICTION }), HISTORY_TOPIC, undefined)),
    });
    const user = userEvent.setup();
    render(<StudyTopicView topic={HISTORY_TOPIC} initialData={topicData(studyTopicAt("start"), HISTORY_TOPIC, HISTORY_POST_PATH)} />);
    expect((await askInChat(user, "예측 전의 질문")).doc_path).toBe(HISTORY_POST_PATH);
    await user.click(screen.getByRole("textbox", { name: "내 예측" }));
    await user.paste(MY_PREDICTION);
    await user.click(screen.getByRole("button", { name: "예측 내기" }));
    await waitFor(() => expect(postsTo("/api/study/predictions")).toHaveLength(1), WAIT);
    await screen.findByRole("button", { name: "대조 내기" }, WAIT);
    expect((await askInChat(user, "예측 뒤의 질문")).doc_path).toBe(HISTORY_POST_PATH);
    await user.click((await within(chatRegion()).findAllByRole("button", { name: "더 정확한 답변 (Claude)" }, WAIT)).at(-1)!);
    await within(chatRegion()).findByText(CLAUDE_ANSWER, undefined, WAIT);
    expect(postsTo("/api/chat/escalate").map((body) => body.doc_path)).toEqual([HISTORY_POST_PATH]);
  });
});

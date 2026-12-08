// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { within } from "@testing-library/react";
import { envelope, rejection, stubSiteFetch, type SiteCall, type SiteReply } from "@/shared/api/fakeLearningBackend.testing";
import {
  SECTION_TRUTHS, STUDY_SUMMARY_PATH, STUDY_TOPIC, WHOLE_SUMMARY_MARKDOWN, PREDICTION_OF_2, closedMarksAt, studyTopicAt, truthOf,
  unavailableStudyTopic,
} from "@/features/study/lib/studyFixtures.testing";
import {
  QUESTION_TRUTHS, SUGGESTED_Q1, bodyMarkOf, hiddenMarksBeforeAttempt, integrationAt, leakingDoneTruth, questionAt, quizOnSection2,
} from "@/features/study/lib/studyRetrievalFixtures.testing";
import * as studyPageModule from "./page";

/*
 * 절 단위 학습 — 조각 3a(S3a)의 쪽 `/study/<주제 경로>`(서버 컴포넌트). 정본: 명세(study-note) "조각 3a 의 계약"의 front 와 "고침 1"의 "캐시 · 서버 렌더".
 * - `force-dynamic` · 서버의 방문자 쿠키(`study_visitor` 하나)를 실어 **학습 API 만** 부른다(`/api/doc` · `/api/doc/sections` · `/api/tree` 를 부르지 않는다).
 * - 서버 렌더의 HTML 과 클라이언트 컴포넌트로 넘기는 props(= RSC 내용)에 **닫힌 절(LOCKED · PREDICT)의 제목 · 글이 없다**.
 * - `available=false` 면 학습 화면 대신 안내와 원래 주제 화면(`/wiki/<주제>`)으로 가는 링크.
 * 서버 렌더는 쪽 함수가 돌려준 요소를 `renderToString` 으로 그려 보고(클라이언트 컴포넌트의 첫 HTML), 같은 요소를 JSON 으로 펴서 props 를 본다
 * (쪽은 데이터를 다 받은 뒤 비동기가 아닌 요소 나무를 돌려준다 — `/learn/<경로>` 쪽과 같은 꼴).
 */

const nextRequest = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", async () => {
  const { cookieStoreOf } = await import("@/shared/api/fakeLearningBackend.testing");
  return { headers: async () => nextRequest.headers, cookies: async () => cookieStoreOf(nextRequest.headers) };
});
vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => `/study/${STUDY_TOPIC}`,
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const VISITOR_COOKIE = "study_visitor=VisitorTokenForStudyPage01";
const INCOMING_COOKIE = `${VISITOR_COOKIE}; chat_session=123e4567-e89b-12d3-a456-426614174000; other=1`;
const INCOMING_REQUEST_ID = "trace-study_page01";

/** 학습 API 가 아닌 길의 가짜 답 — 모든 절의 제목 · 글(닫힌 절의 표지 포함)이 들어 있다. 쪽이 이 길을 부르거나 그 글을 실으면 표지가 HTML 에 나온다 */
const NON_STUDY_REPLIES: Record<string, SiteReply> = {
  "/api/doc": () => envelope({ path: STUDY_SUMMARY_PATH, topic: "cs", subject: "os", doc_kind: "summary", form: "chapter", markdown: WHOLE_SUMMARY_MARKDOWN }),
  "/api/doc/sections": () => envelope({
    path: STUDY_SUMMARY_PATH, at: "a".repeat(40),
    sections: SECTION_TRUTHS.map((truth) => ({ id: truth.id, title: truth.title, parent_title: null, level: 2, markdown: truth.markdown })),
  }),
  "/api/tree": () => envelope({ commit_sha: "c".repeat(40), tree: { name: "", path: "", prev: null, is_subject: false, docs: [], children: [] } }),
};

let studyTopicReply: SiteReply;
let calls: SiteCall[];

beforeEach(() => {
  studyTopicReply = () => envelope(studyTopicAt("start"));
  nextRequest.headers = new Headers({ cookie: INCOMING_COOKIE, "x-request-id": INCOMING_REQUEST_ID });
  ({ calls } = stubSiteFetch({ "/api/study/topic": (url) => studyTopicReply(url), ...NON_STUDY_REPLIES }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function studyPage(segments: string[] = STUDY_TOPIC.split("/")): Promise<ReactElement> {
  const page = studyPageModule.default as unknown as (props: unknown) => Promise<ReactElement>;
  return page({ params: Promise.resolve({ topic: segments }), searchParams: Promise.resolve({}) });
}

/** 쪽이 돌려준 요소 나무를 JSON 으로 — 클라이언트 컴포넌트로 넘기는 props(RSC 의 내용)가 모두 글자로 나온다. 함수 · 내부 칸(`_` 로 시작)은 뺀다 */
function propsPayload(element: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(element, (key, value) => {
    if (key.startsWith("_") || typeof value === "function" || typeof value === "symbol") return undefined;
    if (typeof value === "object" && value !== null) {
      if (seen.has(value)) return undefined;
      seen.add(value);
    }
    return value;
  }) ?? "";
}

interface RenderedStudyPage { html: string; payload: string; container: HTMLElement }

/** 쪽을 서버에서 그린 것 — HTML(문자열과 그것을 읽은 DOM) · props 의 JSON */
async function renderStudyPageOnServer(segments?: string[]): Promise<RenderedStudyPage> {
  const element = await studyPage(segments);
  expect(element === null || isValidElement(element), "쪽은 요소(또는 null)를 돌려준다").toBe(true);
  const serverModule = "react-dom/server";   // 저장소의 관례 — 타입 선언 없이 서버 렌더러를 부른다
  const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
  const html = element === null ? "" : renderToString(element);
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.appendChild(container);
  return { html, payload: propsPayload(element), container };
}

const pathnamesCalled = () => calls.map((call) => call.url.pathname);
/** 학습 화면의 본문(main) — 사이트 머리띠 밖. 학습 화면 안의 칸은 여기서 찾는다 */
function studyMain(container: HTMLElement): HTMLElement {
  const main = container.querySelector("main");
  expect(main, "학습 화면에 main 이 없다").not.toBeNull();
  return main as HTMLElement;
}
/** 서버가 부른 학습 API(GET /api/study/topic) 하나 — 부르지 않았으면 그 규칙으로 실패한다 */
function studyTopicCall(): SiteCall {
  const studyCall = calls.find((call) => call.url.pathname === "/api/study/topic");
  expect(studyCall, "서버가 학습 API(GET /api/study/topic)를 부르지 않았다").toBeDefined();
  return studyCall!;
}

describe("쪽 /study/<주제> — 요청마다 그리고 학습 API 만 부른다", () => {
  it("쪽은 force-dynamic 이다(방문자마다 다른 상태 — 담아 두지 않는다)", () => {
    expect((studyPageModule as { dynamic?: unknown }).dynamic).toBe("force-dynamic");
  });

  it("서버는 backend 의 GET /api/study/topic 하나만 부른다 — /api/doc · /api/doc/sections · /api/tree 를 부르지 않는다", async () => {
    await renderStudyPageOnServer();
    expect(pathnamesCalled().length).toBeGreaterThanOrEqual(1);
    expect(new Set(pathnamesCalled())).toEqual(new Set(["/api/study/topic"]));
  });

  it("주소의 조각을 / 로 이은 주제 경로를 topic 으로 묻는다", async () => {
    await renderStudyPageOnServer(["cs", "os", "kernel-mode"]);
    const studyCalls = calls.filter((call) => call.url.pathname === "/api/study/topic");
    expect(studyCalls.map((call) => call.url.searchParams.get("topic"))).toEqual([STUDY_TOPIC]);
  });

  it("서버의 방문자 쿠키(study_visitor 하나)를 싣는다 — 다른 쿠키는 넘기지 않는다", async () => {
    await renderStudyPageOnServer();
    const studyCall = studyTopicCall();
    expect(studyCall.headers.get("cookie")).toBe(VISITOR_COOKIE);
  });

  it("들어온 추적의 ID 를 학습 API 호출에 싣는다", async () => {
    await renderStudyPageOnServer();
    const studyCall = studyTopicCall();
    expect(studyCall.headers.get("x-request-id")).toBe(INCOMING_REQUEST_ID);
  });

  it("방문자 쿠키가 없으면 쿠키 없이 부른다", async () => {
    nextRequest.headers = new Headers({ "x-request-id": INCOMING_REQUEST_ID });
    await renderStudyPageOnServer();
    const studyCall = studyTopicCall();
    expect(studyCall.headers.get("cookie")).toBeNull();
  });
});

describe("쪽 /study/<주제> — 서버 렌더(HTML · props)에 닫힌 절의 제목 · 글이 없다", () => {
  it("(그린 위장 막기) 학습 API 가 아닌 가짜 답에는 닫힌 절의 표지가 모두 들어 있다", async () => {
    const markedText = await Promise.all(Object.values(NON_STUDY_REPLIES).map(async (reply) => (await reply(new URL("http://x/"))).text()));
    for (const mark of closedMarksAt("start")) {
      expect(markedText.slice(0, 2).every((text) => text.includes(mark)), mark).toBe(true);
    }
    // 학습 API 의 답 자체에는 닫힌 절의 표지가 없다(가짜의 약속) — 쪽이 다른 길에서 가져와야만 나온다
    const studyText = JSON.stringify(studyTopicAt("start"));
    for (const mark of closedMarksAt("start")) expect(studyText, mark).not.toContain(mark);
  });

  it("처음(절 2 예측 차례) — HTML 과 props 에 닫힌 절(2 · 3 · 4)의 제목 · 글의 표지가 없다", async () => {
    const { html, payload } = await renderStudyPageOnServer();
    expect(html, "빈 HTML 에서 거저 통과하지 않게 — 열린 절의 글이 먼저 있어야 한다").toContain(truthOf(1).bodyMark);
    for (const mark of closedMarksAt("start")) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });

  it("처음 — 열린 절의 글과 지금 절의 읽기 전 질문은 HTML 에 있다(빈 쪽이 아니다)", async () => {
    const { html } = await renderStudyPageOnServer();
    expect(html).toContain(truthOf(0).bodyMark);
    expect(html).toContain(truthOf(1).bodyMark);
    expect(html).toContain(truthOf(2).preReadingQuestion!);
  });

  it("backend 가 닫힌 절에 제목 · 글 · id 를 잘못 실어 보내도 쪽은 그것을 HTML · props 에 싣지 않는다(상태로 거른다)", async () => {
    const leaky = studyTopicAt("start");
    leaky.sections = leaky.sections.map((section) => {
      if (section.state !== "LOCKED" && section.state !== "PREDICT") return section;
      const truth = truthOf(section.order);
      return { ...section, id: truth.id, title: truth.title, markdown: truth.markdown };
    });
    studyTopicReply = () => envelope(leaky);
    const { html, payload } = await renderStudyPageOnServer();
    for (const mark of closedMarksAt("start")) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
    // 잠긴 절(LOCKED)의 id 도 없다(PREDICT 절의 id 는 예측을 보낼 때 쓰므로 남는다 — 명세 "고침 1 의 덧붙임")
    for (const order of [3, 4]) expect(payload, `props 에 잠긴 절 ${order} 의 id`).not.toContain(truthOf(order).id);
    expect(html).toContain(truthOf(2).preReadingQuestion!);
  });

  it("다시 오면 서버의 상태대로 — 절 2 를 대조까지 낸 방문자는 절 2 의 글 · 내 예측과 절 3 의 읽기 전 질문이 보이고 절 3 · 4 의 표지는 없다", async () => {
    studyTopicReply = () => envelope(studyTopicAt("contrasted2"));
    const { html, payload } = await renderStudyPageOnServer();
    expect(html).toContain(truthOf(2).bodyMark);
    expect(html).toContain(PREDICTION_OF_2);
    expect(html).toContain(truthOf(3).preReadingQuestion!);
    for (const mark of closedMarksAt("contrasted2")) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });
});

describe("쪽 /study/<주제> — 학습 콘텐츠가 없거나 받지 못할 때", () => {
  const wikiHref = `/wiki/${STUDY_TOPIC}`;

  it("available=false 면 학습 화면 대신 안내와 원래 주제 화면으로 가는 링크 — 쓰기 칸 · 생각의 실마리가 없다", async () => {
    studyTopicReply = () => envelope(unavailableStudyTopic());
    const { container } = await renderStudyPageOnServer();
    expect(container.textContent).toMatch(/단계로 공부할 수 없/);
    expect(within(container).getByRole("link", { name: "주제 화면으로 가기" })).toHaveProperty("pathname", wikiHref);
    expect(within(studyMain(container)).queryByRole("textbox")).toBeNull();
    expect(container.textContent).not.toContain("생각의 실마리");
  });

  it("backend 에 닿지 못해도 쪽은 서고(던지지 않는다) 안내와 원래 주제 화면으로 가는 링크", async () => {
    studyTopicReply = () => rejection(503, "backend_unreachable");
    const { container } = await renderStudyPageOnServer();
    expect(container.textContent).toMatch(/불러오지 못했/);
    expect(within(container).getByRole("link", { name: "주제 화면으로 가기" })).toHaveProperty("pathname", wikiHref);
    expect(within(studyMain(container)).queryByRole("textbox")).toBeNull();
  });

  it.each([[404, "not_found"], [422, "invalid_request"]])("backend 가 주제를 %i %s 로 거절하면 notFound()", async (status, code) => {
    studyTopicReply = () => rejection(status, code);
    await expect(studyPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("꼴이 틀린 답(sections 가 배열이 아님)은 받지 못한 것과 같다 — 쪽은 서고 학습 칸이 없다", async () => {
    studyTopicReply = () => envelope({ ...studyTopicAt("start"), sections: "절" });
    const { container } = await renderStudyPageOnServer();
    expect(within(container).getByRole("link", { name: "주제 화면으로 가기" })).toHaveProperty("pathname", wikiHref);
    expect(within(studyMain(container)).queryByRole("textbox")).toBeNull();
  });
});

// ---- 리뷰 루프 1회차 뒤(명세 "조각 3a 의 계약 — 고침 2" 의 8 과 고장 내도 통과하던 것) ----

describe("고침 2 — 검색 칸이 없는 사이트 머리띠", () => {
  it.each([
    ["학습 화면", () => envelope(studyTopicAt("start"))],
    ["학습 콘텐츠가 없는 안내", () => envelope(unavailableStudyTopic())],
  ])("%s 에 사이트 머리띠(banner · 'study-note' 로고 링크 → /)가 있고 검색 칸('노트 검색')은 없다", async (_label, reply) => {
    studyTopicReply = reply;
    const { container } = await renderStudyPageOnServer();
    const banner = within(container).getByRole("banner");
    expect(within(banner).getByRole("link", { name: "study-note" })).toHaveProperty("pathname", "/");
    expect(within(container).queryByPlaceholderText("노트 검색")).toBeNull();
    expect(within(container).queryByRole("button", { name: "검색" })).toBeNull();
    expect(banner.compareDocumentPosition(studyMain(container)) & Node.DOCUMENT_POSITION_FOLLOWING, "머리띠가 본문 앞에 없다").toBeTruthy();
  });

  it("브라우저에서 그려 학습 화면의 칸에 글을 써도 자동완성(/api/suggest)을 부르지 않는다", async () => {
    const { render, cleanup } = await import("@testing-library/react");
    const userEvent = (await import("@testing-library/user-event")).default;
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};
    const view = render(await studyPage());
    const user = userEvent.setup();
    try {
      expect(view.container.querySelector("main"), "학습 화면에 main 이 없다").not.toBeNull();
      for (const box of within(view.container).queryAllByRole("textbox")) {
        await user.click(box);
        await user.paste("프로세스 문맥 교환");
      }
      await new Promise((resolve) => setTimeout(resolve, 400));   // 자동완성의 기다림(200ms)보다 길게
      expect(pathnamesCalled()).not.toContain("/api/suggest");
    } finally {
      cleanup();
    }
  });
});

describe("고침 2 — /study 는 noindex", () => {
  it("쪽의 metadata(또는 generateMetadata)의 robots 가 색인을 막는다", async () => {
    const pageModule = studyPageModule as { metadata?: { robots?: unknown }; generateMetadata?: (props: unknown) => Promise<{ robots?: unknown }> };
    const metadata = pageModule.generateMetadata
      ? await pageModule.generateMetadata({ params: Promise.resolve({ topic: STUDY_TOPIC.split("/") }), searchParams: Promise.resolve({}) })
      : pageModule.metadata;
    expect(metadata, "쪽이 metadata 를 내보내지 않는다").toBeDefined();
    const robots = metadata!.robots;
    if (typeof robots === "string") expect(robots).toMatch(/noindex/);
    else expect(robots).toMatchObject({ index: false });
  });
});

describe("리뷰 1회차 — 쪽이 받는 꼴(고장 내도 통과하던 것)", () => {
  it("backend 의 절이 차례대로 오지 않아도 HTML 은 order 의 차례다", async () => {
    const data = studyTopicAt("contrasted2");
    studyTopicReply = () => envelope({ ...data, sections: [...data.sections].reverse() });
    const { html } = await renderStudyPageOnServer();
    const positions = [truthOf(0).bodyMark, truthOf(1).bodyMark, truthOf(2).bodyMark, truthOf(3).preReadingQuestion!].map((text) => html.indexOf(text));
    expect(positions.every((position) => position >= 0), String(positions)).toBe(true);
    expect([...positions].sort((left, right) => left - right)).toEqual(positions);
  });

  it.each<[string, () => unknown]>([
    ["같은 차례가 둘", () => { const data = studyTopicAt("start"); return { ...data, sections: [...data.sections, { ...data.sections[1] }] }; }],
    ["예측 차례(PREDICT) 절에 읽기 전 질문이 없음", () => {
      const data = studyTopicAt("start");
      return { ...data, sections: data.sections.map((section) => (section.state === "PREDICT" ? { order: section.order, kind: section.kind, state: section.state, id: section.id } : section)) };
    }],
  ])("꼴이 틀린 답(%s)은 받지 못한 것과 같다 — 안내와 주제 화면 링크 · 쓰기 칸 없음", async (_label, data) => {
    studyTopicReply = () => envelope(data());
    const { container } = await renderStudyPageOnServer();
    expect(container.textContent).toMatch(/불러오지 못했/);
    expect(within(container).getByRole("link", { name: "주제 화면으로 가기" })).toHaveProperty("pathname", `/wiki/${STUDY_TOPIC}`);
    expect(within(studyMain(container)).queryByRole("textbox")).toBeNull();
  });
});

// ---- 조각 3b(인출 → 통합) — 새로 고침(서버 렌더)으로 이어 가기 · 시도 전에 가릴 것 ----

describe("3b 쪽 — 서버 렌더에 시도 전의 요소 · 정답 글 · 열지 않은 힌트 · 인출 중인 절의 글이 없다", () => {
  it("(그린 위장 막기) 학습 API 가 아닌 가짜 답에는 인출 중인 절의 글이 있다", async () => {
    const text = await (await NON_STUDY_REPLIES["/api/doc"](new URL("http://x/"))).text();
    expect(text).toContain(bodyMarkOf(2));
  });

  it("ANSWER(힌트 하나 연) — HTML · props 에 요소 · 정답 글 · 둘째 셋째 힌트 · 절 2 의 글이 없고 질문 · 첫 힌트 · 답 칸은 있다", async () => {
    studyTopicReply = () => envelope(quizOnSection2(questionAt(1, "ANSWER", { hintsOpened: 1 })));
    const { html, payload, container } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[1].text);
    expect(html).toContain(QUESTION_TRUTHS[1].hints[0]);
    expect(within(studyMain(container)).getByRole("textbox", { name: "내 답" })).toBeTruthy();
    for (const mark of [...hiddenMarksBeforeAttempt(1, 1), bodyMarkOf(2)]) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });

  it("backend 가 시도 전 질문에 요소 · 정답 글 · 모든 힌트 · 인출 중인 절의 글을 잘못 실어도 쪽은 상태로 걸러 HTML · props 에 싣지 않는다", async () => {
    const leaky = quizOnSection2({
      ...questionAt(1, "ANSWER", { hintsOpened: 1 }), elements: QUESTION_TRUTHS[1].elements,
      answer_text: QUESTION_TRUTHS[1].answerText, hint_texts: QUESTION_TRUTHS[1].hints,
    });
    leaky.sections = leaky.sections.map((section) => (section.order === 2 ? { ...section, markdown: truthOf(2).markdown } : section));
    studyTopicReply = () => envelope(leaky);
    const { html, payload } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[1].text);
    for (const mark of [...hiddenMarksBeforeAttempt(1, 1), bodyMarkOf(2)]) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });

  it("통합 퀴즈가 인출 중이면 HTML 에 모든 네 단계 절의 글이 없다", async () => {
    studyTopicReply = () => envelope(integrationAt("QUIZ"));
    const { html } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[3].text);
    for (const mark of [bodyMarkOf(2), bodyMarkOf(3), ...hiddenMarksBeforeAttempt(3)]) expect(html, mark).not.toContain(mark);
  });
});

describe("3b 쪽 — 새로 고침으로 CONFIRM · RETRY · DONE 을 이어 간다", () => {
  it("CONFIRM — 요소마다 '있음' · '없음'(저장된 제안으로 채워짐)과 '확정하기'", async () => {
    studyTopicReply = () => envelope(quizOnSection2(questionAt(1, "CONFIRM", { suggestion: SUGGESTED_Q1 })));
    const { container } = await renderStudyPageOnServer();
    const main = studyMain(container);
    for (const element of QUESTION_TRUTHS[1].elements) expect(within(main).getByRole("radiogroup", { name: element })).toBeTruthy();
    const firstGroup = within(main).getByRole("radiogroup", { name: QUESTION_TRUTHS[1].elements[0] });
    expect((within(firstGroup).getByRole("radio", { name: "있음" }) as HTMLInputElement).checked).toBe(true);
    expect(within(main).getByRole("button", { name: "확정하기" })).toBeTruthy();
  });

  it("RETRY — 결과 · 정답 글과 '도움 없이 한 번 더'", async () => {
    studyTopicReply = () => envelope(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" })));
    const { container } = await renderStudyPageOnServer();
    const main = studyMain(container);
    expect(main.textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(main.textContent).toContain("부분");
    expect(within(main).getByRole("button", { name: "도움 없이 한 번 더" })).toBeTruthy();
  });

  it("DONE — 결과 '맞음' · 정답 글 · 다음 절의 예측 칸", async () => {
    studyTopicReply = () => envelope(quizOnSection2(questionAt(1, "DONE", { grade: "CORRECT" })));
    const { container } = await renderStudyPageOnServer();
    const main = studyMain(container);
    expect(main.textContent).toContain("맞음");
    expect(main.textContent).toContain(QUESTION_TRUTHS[1].answerText);
    expect(within(main).getByRole("textbox", { name: "내 예측" })).toBeTruthy();
  });
});

describe("3b 쪽 — backend 가 범위의 DONE 질문에 요소 · 정답 글을 잘못 실어도 HTML · props 에 없다(고침 2 의 4)", () => {
  const truthMarks = (number: number) => [QUESTION_TRUTHS[number].answerText.split(":")[0], ...QUESTION_TRUTHS[number].elements.map((element) => element.split(":")[0])];

  it("절 인출 중 — 그 절의 DONE 질문의 정답 글 · 요소가 없고 같은 절의 RETRY 정답 글은 있다", async () => {
    studyTopicReply = () => envelope(leakingDoneTruth(quizOnSection2(questionAt(1, "RETRY", { grade: "PARTIAL" }), [questionAt(2, "DONE")])));
    const { html, payload } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[1].answerText);
    expect(html).toContain(QUESTION_TRUTHS[2].text);
    for (const mark of truthMarks(2)) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });

  it("절 인출 중 — 그 절의 DONE 질문의 연 힌트 글도 HTML · props 에 없다(고침 3 의 7)", async () => {
    studyTopicReply = () => envelope(leakingDoneTruth(quizOnSection2(questionAt(1, "ANSWER"), [questionAt(2, "DONE", { hintsOpened: 2 })])));
    const { html, payload } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[2].text);
    for (const mark of QUESTION_TRUTHS[2].hints.map((hint) => hint.split(":")[0])) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });

  it("통합 퀴즈 인출 중 — 네 단계 절의 DONE 질문의 정답 글 · 요소가 없다", async () => {
    studyTopicReply = () => envelope(leakingDoneTruth(integrationAt("QUIZ")));
    const { html, payload } = await renderStudyPageOnServer();
    expect(html).toContain(QUESTION_TRUTHS[3].text);
    for (const mark of [...truthMarks(1), ...truthMarks(2)]) {
      expect(html, `HTML 에 ${mark}`).not.toContain(mark);
      expect(payload, `props 에 ${mark}`).not.toContain(mark);
    }
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { STUDY_TOPIC, studyTopicAt, submittedStudyTopic, type StudyStep } from "@/features/study/lib/studyFixtures.testing";
import { SUGGESTED_Q1, questionAt, quizOnSection2 } from "@/features/study/lib/studyRetrievalFixtures.testing";
import { QUIZ_RECORDS_DELETED_EVENT } from "@/shared/ui/SiteFooter";
import StudyTopicView from "./StudyTopicView";

/* 단계 학습을 연 채 푸터에서 기록을 지움 — 지금 상태를 한 번 다시 받고, 그 전에 보낸 요청의 응답은 쓰지 않는다 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => `/study/${STUDY_TOPIC}` }));

const topicAt = (step: StudyStep) => backendResponse(200, { success: true, data: submittedStudyTopic(studyTopicAt(step)) });
let calls: BackendCall[];
let topicReply: () => Response;
let late: { answer: () => void; reply: () => Response };
const reloads = () => calls.filter((call) => call.url.pathname === "/api/study/topic").length;
const predictions = () => calls.filter((call) => call.url.pathname === "/api/study/predictions").length;
const deleteRecords = () => act(async () => { window.dispatchEvent(new Event(QUIZ_RECORDS_DELETED_EVENT)); });
const cells = () => [...screen.getByRole("navigation", { name: "목차" }).querySelectorAll("[data-number]")].map((cell) => cell.getAttribute("data-state"));
const START = ["noQuiz", "now", "left", "left"];

beforeEach(() => {
  Element.prototype.scrollTo ??= () => {};
  topicReply = () => topicAt("start");
  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  late = { answer, reply: () => backendRejection(500, "internal") };
  ({ calls } = fakeFrontRoutes((call) => {
    if (call.url.pathname === "/api/study/topic") return topicReply();
    if (call.url.pathname === "/api/study/predictions" && predictions() > 1) return new Promise<Response>(() => {});   // 다시 낸 것은 답이 오지 않는다
    return call.method === "POST" ? answered.then(() => late.reply()) : backendRejection(503, "backend_unreachable");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const open = (step: StudyStep) => render(<><button type="button">푸터의 단추</button><StudyTopicView topic={STUDY_TOPIC} initialData={studyTopicAt(step)} /></>);

describe("기록을 지우면", () => {
  it("보낸 요청이 없어도 지금 상태를 한 번 다시 받는다 — 초점은 누르던 곳에 남는다", async () => {
    open("contrasted2");
    screen.getByRole("button", { name: "푸터의 단추" }).focus();
    await deleteRecords();
    await waitFor(() => expect(cells()).toEqual(START));
    expect(reloads()).toBe(1);
    expect(screen.getByRole("button", { name: "푸터의 단추" })).toHaveFocus();
  });

  it.each<[string, () => Response]>([
    ["성공", () => topicAt("contrasted2")],
    ["500", () => backendRejection(500, "internal")],
    ["invalid_request", () => backendRejection(400, "invalid_request")],
    ["409", () => backendRejection(409, "not_current")],
    ["닿지 못함", () => { throw new TypeError("fetch failed"); }],
  ])("그 전에 보낸 요청이 늦게 %s 로 끝나도 새 상태와 알림을 바꾸지 않고 더 부르지 않는다", async (_, reply) => {
    open("predicted2");
    late.reply = reply;
    await userEvent.click(screen.getByRole("button", { name: "방향은 같았다" }));
    await userEvent.click(screen.getByRole("button", { name: "대조 내기" }));
    await deleteRecords();
    const notice = await screen.findByText(/^기록을 지워/);
    expect(document.body).not.toHaveFocus();   // 누른 단추가 사라졌다
    await act(async () => { late.answer(); });
    expect(cells()).toEqual(START);
    expect(notice).toHaveTextContent(/^기록을 지워/);
    expect(reloads()).toBe(1);
    await userEvent.type(screen.getByRole("textbox", { name: "내 예측" }), "열 글자가 넘는 새 예측을 적는다");
    expect(screen.getByRole("button", { name: "예측 내기" })).toBeEnabled();
  });

  it("응답이 오지 않아도 단추가 잠긴 채 남지 않고, 늦은 응답이 새로 낸 요청의 잠금을 풀지 않는다", async () => {
    open("start");
    const submit = () => screen.getByRole("button", { name: "예측 내기" });
    await userEvent.type(screen.getByRole("textbox", { name: "내 예측" }), "열 글자가 넘는 예측을 적는다");
    await userEvent.click(submit());
    expect(submit()).toBeDisabled();
    await deleteRecords();
    await waitFor(() => expect(submit()).toBeEnabled());
    await userEvent.click(submit());
    expect(predictions()).toBe(2);
    await act(async () => { late.answer(); });
    expect(submit()).toBeDisabled();
  });

  it("늦게 온 채점 제안은 지운 시도에 얹지 않는다", async () => {
    const at = (options: Parameters<typeof questionAt>[2]) => quizOnSection2(questionAt(1, "CONFIRM", options));
    const reply = (options: Parameters<typeof questionAt>[2]) => backendResponse(200, { success: true, data: submittedStudyTopic(at(options)) });
    topicReply = () => reply({});
    late.reply = () => reply({ suggestion: SUGGESTED_Q1 });
    render(<StudyTopicView topic={STUDY_TOPIC} initialData={at({})} />);
    await waitFor(() => expect(calls.some((call) => call.url.pathname === "/api/study/suggestions")).toBe(true));
    await deleteRecords();
    await act(async () => { late.answer(); });
    expect(screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByText(/^기록을 지워/)).toBeVisible();
  });

  it("쓰던 예측은 그 절이 그대로 열려 있으면 남는다", async () => {
    open("start");
    await userEvent.type(screen.getByRole("textbox", { name: "내 예측" }), "쓰던 예측");
    await deleteRecords();
    expect(await screen.findByText(/^기록을 지워/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "내 예측" })).toHaveValue("쓰던 예측");
  });

  it("다시 받지 못하면 지운 기록을 그리지 않고 실패를 알린다 — 떨어진 초점은 그 글로", async () => {
    topicReply = () => backendRejection(503, "storage_unavailable");
    open("predicted3");
    screen.getByRole("button", { name: "방향은 같았다" }).focus();
    await deleteRecords();
    expect(await screen.findByText(/^단계 학습의 상태를 불러오지 못했습니다/)).toHaveFocus();
    expect(screen.queryByRole("navigation", { name: "목차" })).toBeNull();
    expect(reloads()).toBe(1);
  });
});

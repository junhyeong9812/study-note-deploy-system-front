// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { backendRejection, backendResponse, fakeFrontRoutes, type BackendCall } from "@/shared/api/fakeBackend.testing";
import { LayoutContext, type LayoutApi } from "@/features/layout/ui/LayoutContext";
import PaneReader from "./PaneReader";

/*
 * 분할 창은 실제 글의 경로로 그린다(명세 2026-12-06 wiki-pane-topic-link 2절).
 * 주제 링크(`/wiki/cs/distributed/15-saga`)는 창이 `cs/distributed/15-saga.md` 로 중계에 묻고, 중계는 대표 글(`…/15-saga/2-summary.md`)을 답한다.
 * 창은 답의 `data.path` 로 머리 줄 · 글 안 상대 링크의 기준 폴더 · 채팅에 알리는 문서를 정한다. 레이아웃 · 클래스는 보지 않는다 — 글자 · 링크 · 보낸 요청 · 알린 값만.
 */

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const STARTING_DOC = "cs/distributed/14-two-phase/2-summary.md";
const STARTING_MARKDOWN = "# 2단계 커밋\n\n- 다음 주제: [사가 주제](../15-saga/)\n- 이어 읽기: [아웃박스 정리](../16-outbox/2-summary.md)";
const TOPIC_REQUEST = "cs/distributed/15-saga.md";
const SUMMARY_DOC = "cs/distributed/15-saga/2-summary.md";
const SUMMARY_MARKDOWN = "# 사가 정리\n\n- [형제 주제 아웃박스](../16-outbox/)\n- [같은 폴더의 메모](./notes.md)";

const docEnvelope = (path: string, markdown: string, docKind = "summary") => ({
  success: true, data: { path, topic: path.split("/").slice(0, -1).join("/"), subject: "", doc_kind: docKind, form: "chapter", markdown },
});

/** 가짜 중계 — 주제 경로를 물으면 대표 글(정리 글)을 답한다. 그 밖의 글은 그 경로 그대로 답한다 */
function fakeDocRelay() {
  return fakeFrontRoutes((call: BackendCall) => {
    if (call.url.pathname !== "/api/doc") return backendRejection(404, "unexpected_path");
    const path = call.url.searchParams.get("path") ?? "";
    if (path === TOPIC_REQUEST) return backendResponse(200, docEnvelope(SUMMARY_DOC, SUMMARY_MARKDOWN));
    if (path === "cs/distributed/15-saga") return backendRejection(404, "not_found");
    return backendResponse(200, docEnvelope(path, `# 글: ${path}`, "post"));
  });
}

const requestedDocPaths = (calls: BackendCall[]) => calls
  .filter((call) => call.url.pathname === "/api/doc")
  .map((call) => call.url.searchParams.get("path"));

function renderReader() {
  const reportPane = vi.fn();
  const layout: LayoutApi = {
    treeOpen: true, chatOpen: true, chatAvailable: true, drawerOpen: false,
    toggleTree: () => {}, toggleChat: () => {}, reportPane,
  };
  render(
    <LayoutContext.Provider value={layout}>
      <PaneReader initialPath={STARTING_DOC} initialMarkdown={STARTING_MARKDOWN} />
    </LayoutContext.Provider>,
  );
  return { reportPane };
}

async function openTopicLink() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("link", { name: "사가 주제" }));
  await screen.findByRole("heading", { name: "사가 정리" });
  return user;
}

describe("PaneReader — 창은 실제 글의 경로로 그린다", () => {
  it("주제 링크로 연 창은 대표 글을 정상으로 그린다 — 오류 안내가 아니다", async () => {
    const { calls } = fakeDocRelay();
    renderReader();
    await openTopicLink();
    expect(requestedDocPaths(calls)).toEqual([TOPIC_REQUEST]);
    expect(screen.queryByText("페이지에서 열기")).toBeNull();
    expect(screen.queryByText(/문서를 열 수 없습니다/)).toBeNull();
  });

  it("주제 링크로 연 창의 머리 줄에는 실제 글의 경로를 보인다", async () => {
    fakeDocRelay();
    renderReader();
    await openTopicLink();
    expect(screen.getByText("cs/distributed/15-saga/2-summary")).toBeInTheDocument();
    expect(screen.queryByText("cs/distributed/15-saga")).toBeNull();
  });

  it("주제 링크로 연 글 안의 상대 링크가 그 주제 폴더 기준으로 풀린다", async () => {
    fakeDocRelay();
    renderReader();
    await openTopicLink();
    expect(screen.getByRole("link", { name: "형제 주제 아웃박스" })).toHaveAttribute("href", "/wiki/cs/distributed/16-outbox");
    expect(screen.getByRole("link", { name: "같은 폴더의 메모" })).toHaveAttribute("href", "/wiki/cs/distributed/15-saga/notes");
  });

  it("주제 링크로 연 글 안의 상대 링크를 누르면 실제 글의 폴더 기준으로 풀린 경로를 요청한다", async () => {
    const { calls } = fakeDocRelay();
    renderReader();
    const user = await openTopicLink();
    await user.click(screen.getByRole("link", { name: "같은 폴더의 메모" }));
    await screen.findByRole("heading", { name: "글: cs/distributed/15-saga/notes.md" });
    expect(requestedDocPaths(calls)).toEqual([TOPIC_REQUEST, "cs/distributed/15-saga/notes.md"]);
  });

  it("주제 링크로 연 창이 맨 위면 채팅이 따라가는 문서로 실제 글을 알린다", async () => {
    fakeDocRelay();
    const { reportPane } = renderReader();
    await openTopicLink();
    await waitFor(() => expect(reportPane).toHaveBeenLastCalledWith(SUMMARY_DOC, true));
    expect(reportPane).not.toHaveBeenCalledWith(TOPIC_REQUEST, expect.anything());
  });

  it("있는 글의 링크는 지금처럼 그 경로로 그린다", async () => {
    const { calls } = fakeDocRelay();
    const { reportPane } = renderReader();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "아웃박스 정리" }));
    await screen.findByRole("heading", { name: "글: cs/distributed/16-outbox/2-summary.md" });
    expect(requestedDocPaths(calls)).toEqual(["cs/distributed/16-outbox/2-summary.md"]);
    expect(screen.getByText("cs/distributed/16-outbox/2-summary")).toBeInTheDocument();
    await waitFor(() => expect(reportPane).toHaveBeenLastCalledWith("cs/distributed/16-outbox/2-summary.md", true));
  });
});

describe("PaneReader — 불러오는 동안 채팅에 알리는 것", () => {
  it("불러오는 동안은 직전 글을 그대로 두고 분할만 바로 알린다 — 도착 뒤에 실제 글을 알린다", async () => {
    let releaseTopic: () => void = () => {};
    const topicArrived = new Promise<void>((resolve) => { releaseTopic = resolve; });
    fakeFrontRoutes(async (call: BackendCall) => {
      if (call.url.searchParams.get("path") !== TOPIC_REQUEST) return backendRejection(404, "unexpected_path");
      await topicArrived;
      return backendResponse(200, docEnvelope(SUMMARY_DOC, SUMMARY_MARKDOWN));
    });
    const { reportPane } = renderReader();
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "사가 주제" }));
    await waitFor(() => expect(reportPane).toHaveBeenLastCalledWith(STARTING_DOC, true));
    expect(screen.getByText("불러오는 중…")).toBeInTheDocument();
    releaseTopic();
    await screen.findByRole("heading", { name: "사가 정리" });
    await waitFor(() => expect(reportPane).toHaveBeenLastCalledWith(SUMMARY_DOC, true));
    expect(reportPane).not.toHaveBeenCalledWith(TOPIC_REQUEST, expect.anything());
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

/*
 * 편집기의 경계(명세 ⑭ §24 "편집기" · TESTING-practice.md "편집기") — CodeMirror 의 동작은 jsdom 에서 보지 않는다(실제 브라우저 확인은 메인).
 * 여기서 지키는 줄은 하나: 편집기를 못 불러오면 알림이 보인다(조용히 빈 칸이 되지 않는다).
 */

const loadCodeMirror = vi.hoisted(() => vi.fn());
vi.mock("./loadCodeMirror", () => ({ loadCodeMirror }));

import CodeEditor from "./CodeEditor";

afterEach(() => { cleanup(); loadCodeMirror.mockReset(); });

const EDITOR_LOAD_FAILED_TEXT = "편집기를 불러오지 못했습니다 — 새로 고쳐 주세요.";

describe("CodeEditor — 불러오기", () => {
  it("그려지면 편집기를 불러온다", async () => {
    loadCodeMirror.mockReturnValue(new Promise(() => {}));
    render(<CodeEditor label="solution.py" value="x = 1" onChange={() => {}} readOnly={false} language="python" />);
    await vi.waitFor(() => expect(loadCodeMirror).toHaveBeenCalled());
  });

  it("불러오기가 거절되면 role=alert 로 알린다", async () => {
    loadCodeMirror.mockRejectedValue(new Error("ChunkLoadError: Loading chunk 7 failed"));
    render(<CodeEditor label="solution.py" value="x = 1" onChange={() => {}} readOnly={false} language="python" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(EDITOR_LOAD_FAILED_TEXT);
  });

  it("불러오는 동안에는 그 알림이 없다", async () => {
    loadCodeMirror.mockReturnValue(new Promise(() => {}));
    render(<CodeEditor label="solution.py" value="x = 1" onChange={() => {}} readOnly language="python" />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(EDITOR_LOAD_FAILED_TEXT)).toBeNull();
  });
});

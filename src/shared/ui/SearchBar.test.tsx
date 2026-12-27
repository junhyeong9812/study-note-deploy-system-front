// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { envelope, stubSiteFetch } from "@/shared/api/fakeLearningBackend.testing";
import SearchBar from "./SearchBar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("검색 제안 — 고른 줄", () => {
  it("투명한 테두리를 함께 갖는다 — 바탕과 그림자를 지우는 강제 색 모드에서는 이 테두리가 보인다", async () => {
    stubSiteFetch({ "/api/suggest": () => envelope({ items: [
      { path: "cs/a.md", title: "첫 글", doc_kind: "summary", snippet: "" }, { path: "cs/b.md", title: "둘째 글", doc_kind: "summary", snippet: "" },
    ] }) });
    const user = userEvent.setup();
    render(<SearchBar />);
    await user.type(screen.getByRole("textbox", { name: "노트 검색" }), "글");
    const [first, second] = await screen.findAllByRole("button", { name: /글/ });
    await user.keyboard("{ArrowDown}");
    expect(first.style.outline).toBe("2px solid transparent");
    expect(second.style.outline).toBe("");
  });
});

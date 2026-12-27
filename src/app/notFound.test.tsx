// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import NotFound, { metadata } from "./not-found";

/* 없는 주소의 쪽 — 머리띠와 돌아갈 길이 있고, 요청마다 그린다(푸터의 방문 기록 고지는 뜬 서버의 환경 변수로 정한다) */

const connection = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("next/server", () => ({ connection }));
vi.mock("@/shared/ui/Header", () => ({ default: () => <header>머리띠</header> }));

afterEach(cleanup);

describe("찾을 수 없는 쪽", () => {
  it("머리띠 · 한국어 안내 · 홈으로 가는 링크가 있다", async () => {
    render(await NotFound());
    expect(screen.getByRole("banner")).toBeInTheDocument();
    const main = within(screen.getByRole("main"));
    expect(main.getByRole("heading", { level: 1 })).toHaveTextContent("페이지를 찾을 수 없습니다");
    expect(main.getByRole("link", { name: "홈으로 가기" })).toHaveAttribute("href", "/");
  });

  it("빌드 때 그려 두지 않는다 — 요청을 기다린 뒤 그린다", async () => {
    connection.mockClear();
    await NotFound();
    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("이름은 두 길(없는 주소 · notFound())에서 같다", async () => {
    render(await NotFound());
    expect(document.querySelector("title")).toHaveTextContent(metadata.title);
  });
});

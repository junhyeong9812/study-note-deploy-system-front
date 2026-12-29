// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DAILY_UPLOAD_NOTICE, compact, settle, startFakeScreen, stopFakeScreen } from "../gitRecordContract.testing";
import DataNoticePage from "./page";

/* 저장하는 정보의 안내 — 연결해 두면 새 답도 날마다 올라간다는 사실 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/account/data-notice",
}));

beforeEach(async () => {
  startFakeScreen();
  render(<DataNoticePage />);
  await settle();
});
afterEach(stopFakeScreen);

/** 그 제목부터 다음 제목 앞까지의 글 */
function sectionText(heading: string): string {
  const texts: string[] = [];
  let element = screen.getByRole("heading", { level: 2, name: heading }).nextElementSibling;
  for (; element !== null && element.tagName !== "H2"; element = element.nextElementSibling) texts.push(element.textContent ?? "");
  return compact(texts.join(" "));
}

describe("깃 저장의 안내 — 자동 저장", () => {
  it("'내 GitHub 저장소에 저장하기'가 하루에 한 번 자동으로 올라가고 끊으면 멈춘다고 말한다", () => {
    expect(sectionText("내 GitHub 저장소에 저장하기")).toContain(compact(DAILY_UPLOAD_NOTICE));
  });

  it("눌러야만 저장된다고 말하지 않는다", () => {
    expect(compact(screen.getByRole("main").textContent)).not.toContain(compact("'지금 저장'을 눌러 저장합니다"));
  });
});

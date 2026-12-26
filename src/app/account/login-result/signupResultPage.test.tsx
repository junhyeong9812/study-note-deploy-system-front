// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextRequest } from "next/server";
import { TEST_BACKEND_URL, backendResponse, fakeBackend } from "@/shared/api/fakeBackend.testing";
import LoginResultPage from "./page";

/* 가입 신청의 결과 — 받음(pending)과 닫힘(closed)의 고정 문구, 나가는 길의 차례, 저장하는 정보의 안내로 잇는 링크 */

vi.mock("@/shared/lib/logger", () => ({ log: () => Promise.resolve() }));

const PENDING_TEXT = "가입 신청을 받았습니다. 승인되면 다시 로그인해 주세요. 그때까지 이 브라우저의 기록은 그대로입니다.";
const CLOSED_TEXT = "지금은 가입 신청을 받지 않습니다. 이 브라우저의 기록은 그대로입니다.";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function open(reason?: string | string[]) {
  return render(await LoginResultPage({ searchParams: Promise.resolve({ reason }) })).container;
}
const linkNames = () => screen.getAllByRole("link").map((link) => link.textContent ?? "");

describe("가입 신청의 결과 쪽", () => {
  it.each([["pending", PENDING_TEXT], ["closed", CLOSED_TEXT]])("%s 의 고정 문구", async (reason, text) => {
    expect(await open(reason)).toHaveTextContent(text);
  });

  it.each([["pending", PENDING_TEXT], ["closed", CLOSED_TEXT]])("backend 의 답 %s 가 콜백을 거쳐 결과 쪽의 문구까지 간다", async (result, text) => {
    vi.stubEnv("BACKEND_URL", TEST_BACKEND_URL);
    vi.resetModules();
    fakeBackend(() => backendResponse(200, { success: true, data: { result, return_to: "/learn" } }));
    const { GET } = await import("@/app/api/account/github/callback/route");
    const response = await GET(new NextRequest("http://front.test/api/account/github/callback?code=c&state=s"));
    const landing = new URL(response.headers.get("location")!, "http://front.test");
    expect(landing.pathname).toBe("/account/login-result");
    expect(await open(landing.searchParams.get("reason") ?? undefined)).toHaveTextContent(text);
  });

  it("pending 은 실패가 아니다 — '돌아가기'가 '다시 로그인'보다 앞이고 첫 화면으로 간다", async () => {
    const container = await open("pending");
    const names = linkNames();
    expect(names).toContain("돌아가기");
    expect(names.filter((name) => name === "돌아가기" || name === "다시 로그인")[0]).toBe("돌아가기");
    expect(screen.getByRole("link", { name: "돌아가기" })).toHaveAttribute("href", "/");
    expect(container).not.toHaveTextContent("로그인하지 못했습니다");
  });

  it("실패(not_allowed)의 차례는 그대로 — '다시 로그인'이 앞이다", async () => {
    await open("not_allowed");
    expect(linkNames().filter((name) => name === "돌아가기" || name === "다시 로그인")).toEqual(["다시 로그인", "돌아가기"]);
  });

  it.each(["pending", "closed", "not_allowed"])("%s 에서 저장하는 정보의 안내로 이어진다", async (reason) => {
    const container = await open(reason);
    expect(container.querySelectorAll('a[href="/account/data-notice"]')).toHaveLength(1);
  });

  it.each([
    ["계정의 상태", "approved"], ["대문자", "PENDING"], ["앞의 공백", " pending"], ["태그를 덧댐", "pending<img src=x onerror=alert(1)>"],
    ["둘 이상", ["pending", "closed"]],
  ])("새 낱말과 비슷한 값도 모르는 낱말의 화면이고 주소의 글자를 그리지 않는다: %s", async (_label, reason) => {
    const unknown = (await open("unknown")).innerHTML;
    cleanup();
    const container = await open(reason);
    expect(container.innerHTML).toBe(unknown);
    expect(container).toHaveTextContent("로그인하지 못했습니다. 다시 시도해 주세요.");
  });
});

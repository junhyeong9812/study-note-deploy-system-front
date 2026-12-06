// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import SiteFooter from "./SiteFooter";

/*
 * 조각 3 · T5a — 푸터의 저장 고지(명세 2026-12-06 learning-path "조각 3 의 계약 — T5a front" 의 마지막 줄).
 * - 퀴즈 기록에 "모델의 의견"이 든다: "퀴즈 기록(쓴 답 · 채점 · 모델의 의견)" 꼴.
 * - 낸 답이 모델(로컬 모델 · 넘길 때 Claude)에 보내진다는 한 줄.
 * - 지금의 보관 문장(퀴즈 기록과 읽음 표시는 마지막 방문부터 1년)은 그대로 — 의견은 퀴즈 기록과 함께 지워진다.
 */

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const footerText = () => screen.getByRole("contentinfo").textContent ?? "";
/** 고지의 문장들 — 마침표로 끊는다 */
const sentences = () => footerText().split(/(?<=[.。])\s*/).map((sentence) => sentence.trim()).filter((sentence) => sentence !== "");

describe("푸터 — 모델의 의견의 저장과 답을 모델에 보낸다는 고지", () => {
  it("퀴즈 기록의 괄호 안에 쓴 답 · 채점과 함께 '모델의 의견'이 든다", () => {
    render(<SiteFooter />);
    const quizRecords = footerText().match(/퀴즈 기록\(([^)]*)\)/);
    expect(quizRecords, "'퀴즈 기록(…)' 꼴이 없다").not.toBeNull();
    const parts = quizRecords![1];
    expect(parts).toContain("쓴 답");
    expect(parts).toContain("채점");
    expect(parts).toContain("모델의 의견");
  });

  it("낸 답이 모델(로컬 모델 · 넘길 때 Claude)에 보내진다는 문장이 하나 있다", () => {
    render(<SiteFooter />);
    const sent = sentences().filter((sentence) => sentence.includes("Claude") && sentence.includes("모델") && sentence.includes("답") && sentence.includes("보내"));
    expect(sent, `답을 모델에 보낸다는 문장이 없다 — ${JSON.stringify(sentences())}`).toHaveLength(1);
  });

  it("잠금 — 퀴즈 기록과 읽음 표시를 마지막 방문부터 1년 보관한다는 문장은 그대로", () => {
    render(<SiteFooter />);
    expect(footerText()).toContain("퀴즈 기록과 읽음 표시는 마지막 방문부터 1년");
  });
});

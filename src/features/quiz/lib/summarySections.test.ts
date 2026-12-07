import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BackendError, backendGet } from "@/shared/api/backend";
import { summarySectionsOf } from "@/features/quiz/lib/summarySections";
import { loadSummarySections } from "@/features/quiz/lib/loadSummarySections";

/*
 * 절 단위 학습 프로세스 — 조각 1(S1)의 리뷰 반영: 절의 꼴 검사(겹치는 id · 빈 id · 빈 제목 · intro 의 자리) · 서버의 절 조회의 기한과 조용한 거절 ·
 * "이 절에 질문" 단추의 대비(4.5:1 이상)와 높이(24px 이상).
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn() };
});
afterEach(() => { vi.mocked(backendGet).mockReset(); });

const SECTIONS = [
  { id: "intro", title: "프로세스 정리", parent_title: null, level: 1, markdown: "# 프로세스 정리\n\n" },
  { id: "a1b2c3d4", title: "해결하는 문제", parent_title: null, level: 2, markdown: "## 해결하는 문제\n\n글\n\n" },
  { id: "c3d4e5f6", title: "준비 상태", parent_title: "해결하는 문제", level: 3, markdown: "### 준비 상태\n\n글\n" },
];
const withItem = (index: number, change: Record<string, unknown>) =>
  ({ sections: SECTIONS.map((section, position) => position === index ? { ...section, ...change } : section) });

describe("절의 꼴 — 하나라도 어긋나면 목록 전체를 받지 못한 것", () => {
  it("꼴이 맞으면 응답의 차례대로 받는다", () => {
    expect(summarySectionsOf({ sections: SECTIONS })?.map((section) => section.id)).toEqual(["intro", "a1b2c3d4", "c3d4e5f6"]);
  });

  it.each<[string, unknown]>([
    ["같은 id 가 둘", withItem(2, { id: "a1b2c3d4" })],
    ["id 가 빈 글자", withItem(1, { id: "" })],
    ["intro 가 아닌 절의 제목이 빈 글자", withItem(1, { title: "" })],
    ["level 2 인데 id 가 intro", { sections: [SECTIONS[1], { ...SECTIONS[2], id: "intro", level: 2 }] }],
    ["level 3 인데 id 가 intro", withItem(2, { id: "intro" })],
  ])("%s 이면 null", (_label, data) => {
    expect(summarySectionsOf(data)).toBeNull();
  });

  it("intro 의 제목은 비어도 받는다(글 제목이 없는 글)", () => {
    expect(summarySectionsOf(withItem(0, { title: "" }))).not.toBeNull();
  });
});

describe("서버의 절 조회 — 쪽을 붙잡지 않는다", () => {
  it("경로 줄과 같은 짧은 기한(1,500ms)과 not_found 를 조용히 하는 길로 부른다", async () => {
    vi.mocked(backendGet).mockResolvedValue({ sections: SECTIONS });
    await loadSummarySections("cs/os/process/2-summary.md", "req-1");
    expect(vi.mocked(backendGet)).toHaveBeenCalledWith(
      "/api/doc/sections?path=cs%2Fos%2Fprocess%2F2-summary.md", "req-1", { timeoutMs: 1_500, quietErrorCodes: ["not_found"] });
  });

  it.each([
    ["기한 초과 · 닿지 못함", new BackendError("backend_unreachable", 503)],
    ["옛 backend(봉투가 아닌 404)", new BackendError("invalid_envelope", 404)],
  ])("%s 이면 null", async (_label, error) => {
    vi.mocked(backendGet).mockRejectedValue(error);
    expect(await loadSummarySections("cs/os/process/2-summary.md", "req-1")).toBeNull();
  });
});

// ---- 단추의 대비와 크기(CSS 의 글자 그대로를 읽는다) ----

const source = (relativePath: string) => readFileSync(join(process.cwd(), relativePath), "utf8");

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((left, right) => right - left);
  return (lighter + 0.05) / (darker + 0.05);
}
/** globals.css 의 색 변수 — 밝은 모드(:root 의 첫 정의)와 다크 모드(마지막 정의) */
function themeColors(name: string): { light: string; dark: string } {
  const values = [...source("src/app/globals.css").matchAll(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`, "g"))].map((match) => match[1]);
  return { light: values[0], dark: values[values.length - 1] };
}
function ruleBody(css: string, selector: string): string {
  const match = css.match(new RegExp(`(^|\\n)${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`));
  expect(match, selector).not.toBeNull();
  return match![2];
}

describe("'이 절에 질문' 단추 — 평소 모습도 읽힌다", () => {
  const css = source("src/features/quiz/ui/SectionedSummary.module.css");
  const button = ruleBody(css, ".askButton");

  it("평소 글자 색의 대비가 밝은 · 다크 모드 모두 4.5:1 이상이고 opacity 로 흐리지 않는다", () => {
    const colorVariable = button.match(/(?:^|[\s;])color:\s*var\(--([a-z-]+)\)/)?.[1];
    expect(colorVariable).toBeDefined();
    const foreground = themeColors(colorVariable!);
    const background = themeColors("bg");
    expect(contrast(foreground.light, background.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(foreground.dark, background.dark)).toBeGreaterThanOrEqual(4.5);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/opacity/);   // 주석 밖의 규칙 어디에도
  });

  it("높이가 24px 이상이다", () => {
    const minimumHeight = button.match(/min-height:\s*(\d+)px/)?.[1];
    expect(Number(minimumHeight)).toBeGreaterThanOrEqual(24);
  });
});

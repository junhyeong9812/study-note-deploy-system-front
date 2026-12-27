import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_CHANGES, questionCells, type RecordChanges } from "@/features/quiz/lib/questionCells";
import { startQuiz, type QuizState } from "@/features/quiz/lib/quizFlow";

// 시험에는 스타일이 실리지 않는다 — 규칙의 글을 본다
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const globals = withoutComments(readFileSync("src/app/globals.css", "utf8"));

function tokensOf(selector: string): Record<string, string> {
  const start = globals.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = globals.slice(start + selector.length + 2, globals.indexOf("}", start));
  return Object.fromEntries(body.split(";").map((line) => line.trim()).filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]));
}
const light = tokensOf(":root");
const automaticDark = tokensOf(':root:not([data-theme="light"])');
const manualDark = tokensOf(':root[data-theme="dark"]');

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (lighter + 0.05) / (darker + 0.05);
}

const styleSources = (readdirSync("src", { recursive: true }) as string[])
  .filter((path) => /\.(css|tsx?)$/.test(path) && !/\.(test|testing)\.tsx?$/.test(path))
  .map((path) => ({ path, text: withoutComments(readFileSync(join("src", path), "utf8")) }));

describe("디자인 토큰", () => {
  it("자동 다크와 수동 다크의 값이 같다", () => {
    expect(Object.keys(automaticDark).length).toBeGreaterThan(10);
    expect(automaticDark).toEqual(manualDark);
  });

  it("라이트의 색마다 다크의 값이 있다", () => {
    const colors = (tokens: Record<string, string>) => Object.keys(tokens).filter((name) => tokens[name].startsWith("#")).sort();
    expect(colors(manualDark)).toEqual(colors(light));
  });

  it.each([
    ["--fg", "--bg"], ["--fg", "--band"], ["--fg", "--now-band"], ["--fg", "--fail-band"], ["--fg", "--soft"],
    ["--muted", "--bg"], ["--muted", "--band"], ["--muted", "--code-bg"], ["--muted", "--now-band"],
    ["--on-done", "--done"], ["--on-now", "--now"], ["--done", "--bg"], ["--fail", "--bg"], ["--fail", "--band"],
    ["--code-key", "--code-bg"], ["--code-type", "--code-bg"], ["--code-note", "--code-bg"], ["--code-note", "--band"],
  ])("글자 %s 는 바탕 %s 에서 라이트 · 다크 모두 4.5:1 이상이다", (text, background) => {
    for (const tokens of [light, manualDark]) expect(contrast(tokens[text], tokens[background])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["--bg", "--band"])("칸 · 단추 · 입력의 테두리는 바탕 %s 와 3:1 이상이다", (background) => {
    for (const tokens of [light, manualDark]) expect(contrast(tokens["--edge"], tokens[background])).toBeGreaterThanOrEqual(3);
  });

  it("쓰는 변수는 전역에 있거나 그 파일에서 정한 이름이다 — 없는 이름이면 색이 조용히 빠진다", () => {
    // 편집기의 문법 색은 css 가 정하고 CodeMirror 의 설정이 읽는다. 대신 쓸 값(`var(--이름, 값)`)이 있으면 없어도 된다
    const definedIn: Record<string, string> = { "features/practice/ui/loadCodeMirror.ts": "features/practice/ui/CodeEditor.module.css" };
    const unknown = styleSources.flatMap(({ path, text }) => {
      const own = styleSources.find((source) => source.path === (definedIn[path] ?? path))!.text;
      return [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((match) => match[1])
        .filter((name) => !(name in light) && !new RegExp(`${name}\\s*:`).test(own)).map((name) => `${path}: ${name}`);
    });
    expect(unknown).toEqual([]);
  });

  it("초점의 테두리가 모든 화면의 기본이다", () => {
    expect(globals).toMatch(/^:focus-visible \{ outline: 3px solid var\(--now-ring\);/m);
  });

  it("주황은 글자색으로 쓰지 않는다 — 라이트의 바탕과 2:1 이다", () => {
    expect(styleSources.filter(({ text }) => /(?<![\w-])color:\s*["'`]?var\(--now\)/.test(text)).map(({ path }) => path)).toEqual([]);
  });
});

describe("맞음 · 틀림의 색은 결과를 아는 자리에만", () => {
  const GRADE_COLOR = /var\(--(done|on-done|soft|fail|fail-band)\)/;
  /** css 의 규칙마다 [선택자, 선언들] */
  const rulesOf = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => [match[1].trim(), match[2]]);

  it("퀴즈 · 복습 · 단계 학습 · 채팅은 맞음 · 부분 · 틀림의 색을 스타일로 직접 칠하지 않는다", () => {
    const places = styleSources.filter(({ path }) => /^features\/(quiz|review|study|chat)\/ui\//.test(path));
    expect(places.length).toBeGreaterThan(10);
    expect(places.filter(({ text }) => GRADE_COLOR.test(text)).map(({ path }) => path)).toEqual([]);
  });

  // 결과를 받는 다른 두 자리 — 아는 값일 때만 그리는지는 그 파일 곁의 시험이 본다(복습 = 응답의 grade · 단계 학습 = 네 단계를 거친 절)
  const KNOW_RESULT = ["features/review/lib/reviewCells.ts", "features/study/lib/sectionCells.ts"];

  it("번호 칸의 맞음 · 부분 · 틀림은 채점의 표(questionCells 의 GRADE_CELLS)와 결과를 받는 두 자리에만 있다 — 표의 줄마다 채점이 있다", () => {
    const places = styleSources.filter(({ path, text }) => /^features\/(quiz|review|study|chat)\//.test(path) && text.includes("NumberCell"));
    const GRADED_STATE = /["'](done|part|bad)["']/g;
    expect(places.filter(({ text }) => text.match(GRADED_STATE)).map(({ path }) => path))
      .toEqual(["features/quiz/lib/questionCells.ts", ...KNOW_RESULT]);
    const { text } = places.find(({ path }) => path === "features/quiz/lib/questionCells.ts")!;
    expect(text.match(GRADED_STATE)).toHaveLength(3);
    expect(text.match(/\{ grade: "[A-Z]+", state: "(done|part|bad)", word: "[^"]+" \}/g)).toHaveLength(3);
  });

  it("답만 하고 채점을 모르면 맞음 · 부분 · 틀림의 칸이 켜지지 않는다 — 채점 없음 · 기다리는 중 · 모르는 낱말", () => {
    const answered = { answered: true, awaiting_grade: false, stage: "day_1", next_review_on: null, due: true, has_outdated_attempts: false };
    const statuses = [answered, { ...answered, last_grade: null }, { ...answered, last_grade: "EXCELLENT" }, { ...answered, awaiting_grade: true, last_grade: "CORRECT" }, { ...answered, answered: false, last_grade: "WRONG" }];
    const state = { ...startQuiz("cs/os/process").state, turn: [1], questions: statuses.map((status, index) => ({ number: index + 1, group: null, text: "", hash: "", status })) } as QuizState;
    const states = (changes: RecordChanges) => questionCells(state, changes).map((cell) => cell.state);
    expect(states(NO_CHANGES)).toEqual(["answered", "answered", "answered", "awaiting", "left"]);
    expect(states({ saved: { 2: null }, statusForgotten: true })).toEqual(["left", "awaiting", "left", "left", "left"]);
  });

  it("실습은 통과로 채점된 것(data-passed · data-latest)에만 통과의 색을, 실패로 채점된 것(data-passed 가 false)에만 실패의 색을 쓴다", () => {
    const rules = styleSources.filter(({ path }) => /^features\/practice\/ui\/.*\.css$/.test(path)).flatMap(({ text }) => rulesOf(text));
    const selectorsWith = (color: RegExp) => rules.filter(([, declarations]) => color.test(declarations)).map(([selector]) => selector);
    const passed = selectorsWith(/var\(--(done|on-done|soft)\)/);
    const failed = selectorsWith(/var\(--(fail|fail-band)\)/);
    expect(passed.length).toBeGreaterThan(0);
    expect(failed.length).toBeGreaterThan(0);
    for (const selector of passed) expect(selector).toMatch(/\[data-(passed="true"|latest="passed")\]$/);
    for (const selector of failed) expect(selector).toMatch(/\[data-passed="false"\]$/);
    const scripts = styleSources.filter(({ path }) => /^features\/practice\/.*\.tsx?$/.test(path));
    expect(scripts.filter(({ text }) => GRADE_COLOR.test(text)).map(({ path }) => path)).toEqual([]);
  });
});

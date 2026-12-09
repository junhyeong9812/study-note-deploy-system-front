import { describe, expect, it } from "vitest";
import { studyTopicOf } from "@/features/study/lib/studyTopic";
import { studyTopicAt } from "@/features/study/lib/studyFixtures.testing";

/*
 * 변천사(`history/`) 갱신 task 02 — front 3 · backend 2(명세 `2026-12-10/history-update/requirement-spec.md` 「task 02 의 계약 (확정)」).
 * backend 가 단계 학습의 주제 응답에 정리 글의 경로를 싣는다(history → `<주제>/post.md` · 그 밖 → `<주제>/2-summary.md`).
 * 주제 상태의 파서 `studyTopicOf` 는 그 칸(`summary_path` — 이름은 이 테스트가 정했다)을 화면까지 살린다.
 * 칸이 없거나 글자가 아니면 싣지 않는다(화면은 지금처럼 `<주제>/2-summary.md` 로 물러선다 — `StudyTopicViewSummaryPath.test.tsx`).
 */

const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const HISTORY_TOPIC = "history/rust/01-소유권";

describe("studyTopicOf — 정리 글의 경로(summary_path)", () => {
  it("history 의 편: 응답의 summary_path(<주제>/post.md)를 그대로 살린다", () => {
    const parsed = studyTopicOf(overTheWire({ ...studyTopicAt("start"), topic: HISTORY_TOPIC, summary_path: `${HISTORY_TOPIC}/post.md` }));
    expect(parsed).not.toBeNull();
    expect(parsed!.summary_path).toBe(`${HISTORY_TOPIC}/post.md`);
    expect(parsed!.topic).toBe(HISTORY_TOPIC);
  });

  it("cs 의 주제: 응답의 summary_path(<주제>/2-summary.md)를 그대로 살린다", () => {
    const parsed = studyTopicOf(overTheWire({ ...studyTopicAt("start"), summary_path: "cs/os/kernel-mode/2-summary.md" }));
    expect(parsed!.summary_path).toBe("cs/os/kernel-mode/2-summary.md");
  });

  it("칸이 없는 응답(옛 backend)도 받는다 — summary_path 없이 · 주제가 null 이 되지 않는다", () => {
    const parsed = studyTopicOf(overTheWire(studyTopicAt("start")));
    expect(parsed).not.toBeNull();
    expect(parsed!.summary_path).toBeUndefined();
    expect(parsed!.sections.length).toBeGreaterThan(0);
  });

  it.each<[string, unknown]>([["숫자", 7], ["null", null], ["빈 글자", ""], ["객체", { path: "x/post.md" }]])(
    "summary_path 가 %s 이면 싣지 않는다 — 주제 상태는 그대로 받는다", (_label, value) => {
      const parsed = studyTopicOf(overTheWire({ ...studyTopicAt("start"), summary_path: value }));
      expect(parsed).not.toBeNull();
      expect(parsed!.summary_path).toBeUndefined();
    },
  );
});

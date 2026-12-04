import { describe, expect, it } from "vitest";
import type { PracticeFile } from "./practiceContract";
import { DRAFT_KEY_PREFIX, clearDraft, draftKeyOf, openDraft, saveDraft } from "./draftStorage";

/*
 * 임시 저장(명세 ⑭ §24 "임시 저장") — 지키는 줄(TESTING-practice.md "임시 저장"):
 * - 열쇠는 문제 경로마다 따로 `practice.draft:<문제 경로>` · 값은 `{"version":1,"contentSha":…,"files":[{path,content}]}`.
 * - 다시 열면 이어 쓴다 · 깨진 값(JSON 아님 · 꼴이 틀림 · 경로 규칙 위반)은 지우고 시작 코드(알림 draft_discarded).
 * - 판이 바뀌었으면 쓰던 것을 그대로 두고 알림(problem_changed) · 저장 실패(던짐)는 false 를 돌려줄 뿐 던지지 않는다.
 */

/** 메모리의 Storage — 던지게 할 메서드를 고를 수 있다 */
function memoryStorage(throwing: Partial<Record<"getItem" | "setItem" | "removeItem", Error>> = {}): Storage & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    clear: () => entries.clear(),
    getItem: (key: string) => { if (throwing.getItem) throw throwing.getItem; return entries.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (throwing.setItem) throw throwing.setItem; entries.set(key, String(value)); },
    removeItem: (key: string) => { if (throwing.removeItem) throw throwing.removeItem; entries.delete(key); },
  };
}

const PROBLEM_PATH = "cs/os/process/practice/01-fork";
const OTHER_PROBLEM_PATH = "cs/os/process/practice/02-pipe";
const CONTENT_SHA = "a".repeat(40);
const CHANGED_SHA = "b".repeat(40);
const STARTER: PracticeFile[] = [{ path: "solution.py", content: "def solve():\n    pass\n" }];
const WRITTEN: PracticeFile[] = [
  { path: "solution.py", content: "def solve():\n    return '쓰던 풀이'\n" },
  { path: "pkg/util.py", content: "X = 1\n" },
];
const problem = (path = PROBLEM_PATH, contentSha = CONTENT_SHA) => ({ path, content_sha: contentSha, starter: STARTER });
const quotaExceeded = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

describe("임시 저장 — 열쇠와 꼴", () => {
  it("열쇠는 문제 경로마다 practice.draft:<문제 경로>", () => {
    expect(DRAFT_KEY_PREFIX).toBe("practice.draft:");
    expect(draftKeyOf(PROBLEM_PATH)).toBe(`practice.draft:${PROBLEM_PATH}`);
    expect(draftKeyOf(OTHER_PROBLEM_PATH)).not.toBe(draftKeyOf(PROBLEM_PATH));
  });

  it("저장하면 그 열쇠에 {version:1, contentSha, files} 의 JSON 이 남고 true 를 돌려준다", () => {
    const storage = memoryStorage();
    expect(saveDraft(storage, PROBLEM_PATH, CONTENT_SHA, WRITTEN)).toBe(true);
    expect(JSON.parse(storage.entries.get(`practice.draft:${PROBLEM_PATH}`)!)).toEqual({ version: 1, contentSha: CONTENT_SHA, files: WRITTEN });
    expect([...storage.entries.keys()]).toEqual([`practice.draft:${PROBLEM_PATH}`]);
  });
});

describe("임시 저장 — 다시 열기", () => {
  it("저장된 것이 없으면 시작 코드 · 알림 없음", () => {
    expect(openDraft(memoryStorage(), problem())).toEqual({ files: STARTER, restored: false, notice: null });
  });

  it("같은 판에 저장한 것이 있으면 이어 쓴다 · 알림 없음", () => {
    const storage = memoryStorage();
    saveDraft(storage, PROBLEM_PATH, CONTENT_SHA, WRITTEN);
    expect(openDraft(storage, problem())).toEqual({ files: WRITTEN, restored: true, notice: null });
  });

  it("문제 경로마다 따로다 — 다른 문제에 쓴 것은 이 문제를 열 때 나오지 않는다", () => {
    const storage = memoryStorage();
    saveDraft(storage, OTHER_PROBLEM_PATH, CONTENT_SHA, WRITTEN);
    expect(openDraft(storage, problem()).files).toEqual(STARTER);
    expect(openDraft(storage, problem(OTHER_PROBLEM_PATH)).files).toEqual(WRITTEN);
  });

  it("문제의 판이 바뀌었으면 쓰던 것을 그대로 두고 problem_changed 를 알린다(저장된 값도 지우지 않는다)", () => {
    const storage = memoryStorage();
    saveDraft(storage, PROBLEM_PATH, CONTENT_SHA, WRITTEN);
    const stored = storage.entries.get(draftKeyOf(PROBLEM_PATH));
    expect(openDraft(storage, problem(PROBLEM_PATH, CHANGED_SHA))).toEqual({ files: WRITTEN, restored: true, notice: "problem_changed" });
    expect(storage.entries.get(draftKeyOf(PROBLEM_PATH))).toBe(stored);
  });

  it.each([
    ["JSON 이 아님", "{not json"],
    ["null", "null"],
    ["배열", "[]"],
    ["빈 객체", "{}"],
    ["판이 다른 꼴(version 2)", JSON.stringify({ version: 2, contentSha: CONTENT_SHA, files: WRITTEN })],
    ["files 가 배열이 아님", JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: "solution.py" })],
    ["content 가 없음", JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "solution.py" }] })],
    ["content 가 글자가 아님", JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "solution.py", content: 3 }] })],
    ["contentSha 가 없음", JSON.stringify({ version: 1, files: WRITTEN })],
    ["경로 규칙 위반(../)", JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: [{ path: "../escape.py", content: "x" }] })],
  ])("깨진 값(%s)은 버리고 시작 코드 — draft_discarded 를 알리고 그 열쇠를 지운다", (_label, raw) => {
    const storage = memoryStorage();
    storage.entries.set(draftKeyOf(PROBLEM_PATH), raw);
    storage.entries.set(draftKeyOf(OTHER_PROBLEM_PATH), JSON.stringify({ version: 1, contentSha: CONTENT_SHA, files: WRITTEN }));
    expect(openDraft(storage, problem())).toEqual({ files: STARTER, restored: false, notice: "draft_discarded" });
    expect(storage.entries.has(draftKeyOf(PROBLEM_PATH))).toBe(false);
    expect(storage.entries.has(draftKeyOf(OTHER_PROBLEM_PATH)), "다른 문제의 것은 그대로").toBe(true);
  });

  it("저장소가 없거나(null) 읽기가 던지면 시작 코드로 연다 — 던지지 않는다", () => {
    expect(openDraft(null, problem())).toEqual({ files: STARTER, restored: false, notice: null });
    const blocked = memoryStorage({ getItem: new DOMException("blocked", "SecurityError") });
    expect(openDraft(blocked, problem())).toEqual({ files: STARTER, restored: false, notice: null });
  });
});

describe("임시 저장 — 실패를 드러낸다", () => {
  it("저장이 던지면(용량) false 를 돌려줄 뿐 던지지 않는다 · 앞서 저장된 값은 그대로", () => {
    const storage = memoryStorage();
    saveDraft(storage, PROBLEM_PATH, CONTENT_SHA, STARTER);
    const before = storage.entries.get(draftKeyOf(PROBLEM_PATH));
    const full = memoryStorage({ setItem: quotaExceeded() });
    full.entries.set(draftKeyOf(PROBLEM_PATH), before!);
    expect(() => saveDraft(full, PROBLEM_PATH, CONTENT_SHA, WRITTEN)).not.toThrow();
    expect(saveDraft(full, PROBLEM_PATH, CONTENT_SHA, WRITTEN)).toBe(false);
    expect(full.entries.get(draftKeyOf(PROBLEM_PATH))).toBe(before);
  });

  it("저장소가 없으면(null) false", () => {
    expect(saveDraft(null, PROBLEM_PATH, CONTENT_SHA, WRITTEN)).toBe(false);
  });

  it("지우기는 그 문제의 열쇠만 지우고, 지우기가 던져도 던지지 않는다", () => {
    const storage = memoryStorage();
    saveDraft(storage, PROBLEM_PATH, CONTENT_SHA, WRITTEN);
    saveDraft(storage, OTHER_PROBLEM_PATH, CONTENT_SHA, WRITTEN);
    clearDraft(storage, PROBLEM_PATH);
    expect([...storage.entries.keys()]).toEqual([draftKeyOf(OTHER_PROBLEM_PATH)]);
    expect(() => clearDraft(memoryStorage({ removeItem: new Error("blocked") }), PROBLEM_PATH)).not.toThrow();
    expect(() => clearDraft(null, PROBLEM_PATH)).not.toThrow();
  });
});

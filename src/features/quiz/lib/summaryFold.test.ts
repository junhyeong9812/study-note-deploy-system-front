import { describe, expect, it } from "vitest";
import { SUMMARY_KEY, readSummaryOpen, saveSummaryOpen, type SummaryStorage } from "./summaryFold";

function memoryStorage(initial: Record<string, string> = {}): SummaryStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => (key in values ? values[key] : null),
    setItem: (key, value) => { values[key] = value; },
  };
}

const blockedStorage: SummaryStorage = {
  getItem: () => { throw new Error("SecurityError"); },
  setItem: () => { throw new Error("SecurityError"); },
};

describe("summaryFold — 정리 글 접기의 저장(트리 · 채팅과 같은 관례)", () => {
  it("저장 키는 layout.summary 다", () => {
    expect(SUMMARY_KEY).toBe("layout.summary");
  });

  it("저장된 값이 없으면 펼침이다(기본)", () => {
    expect(readSummaryOpen(memoryStorage())).toBe(true);
    expect(readSummaryOpen(null)).toBe(true);
  });

  it("\"0\" 은 접힘, \"1\" 은 펼침, 그 밖의 값은 펼침이다", () => {
    expect(readSummaryOpen(memoryStorage({ [SUMMARY_KEY]: "0" }))).toBe(false);
    expect(readSummaryOpen(memoryStorage({ [SUMMARY_KEY]: "1" }))).toBe(true);
    expect(readSummaryOpen(memoryStorage({ [SUMMARY_KEY]: "garbage" }))).toBe(true);
  });

  it("접힘은 \"0\", 펼침은 \"1\" 로 그 키에 저장한다", () => {
    const storage = memoryStorage();
    saveSummaryOpen(storage, false);
    expect(storage.values).toEqual({ [SUMMARY_KEY]: "0" });
    saveSummaryOpen(storage, true);
    expect(storage.values).toEqual({ [SUMMARY_KEY]: "1" });
  });

  it("저장소를 못 쓰는 브라우저에서도 읽기는 펼침, 저장은 오류 없이 넘어간다", () => {
    expect(readSummaryOpen(blockedStorage)).toBe(true);
    expect(() => saveSummaryOpen(blockedStorage, false)).not.toThrow();
    expect(() => saveSummaryOpen(null, false)).not.toThrow();
  });
});

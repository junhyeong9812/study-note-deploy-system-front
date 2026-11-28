import { describe, expect, it } from "vitest";
import { parseObserveVisit } from "./observeVisitParser.testing";

/** 옮긴 파서가 관측 서버의 테스트(`VisitEntryParserTest.kt`)와 같은 판정을 내는지 — 대조의 잣대가 틀리면 대조가 그린 위장이 된다 */
const VISITOR = "a".repeat(64);
const fields = (overrides: Record<string, string> = {}) => ({
  v: "1", path: "/wiki/kubernetes/pod", screen: "topic", referrer_host: "www.google.com",
  device: "desktop", visitor: VISITOR, ip: "203.0.113.77", ...overrides,
});
const verdict = (overrides: Record<string, string>) => {
  const result = parseObserveVisit(fields(overrides));
  return result.kind === "accepted" ? `받음 ${result.path} 자름=${result.queryStripped}` : `버림 ${result.reason}`;
};

describe("관측 서버 파서의 옮긴 판 — 관측 서버 테스트의 표와 같다", () => {
  it("경로의 꼴 표(VisitEntryParserTest 의 표 그대로)", () => {
    const table: [string, string][] = [
      ["/a;jsessionid=x", "받음 /a 자름=true"], ["/a;b?c#d", "받음 /a 자름=true"], ["/a?q=\u0001", "받음 /a 자름=true"],
      ["/a#\u0000", "받음 /a 자름=true"], ["/a;‮b", "받음 /a 자름=true"], ["/a\u0001b", "버림 control_character"],
      ["/a‮b", "버림 control_character"], ["/a​b", "버림 control_character"], ["/a⁦b", "버림 control_character"],
      ["/a﻿b", "버림 control_character"], ["/a\u0001b?q=x", "버림 control_character"], ["//evil.example/x", "버림 invalid_path"],
      ["//", "버림 invalid_path"], ["//?x", "버림 invalid_path"], [";x", "버림 invalid_path"], ["/", "받음 / 자름=false"],
      ["/a/b", "받음 /a/b 자름=false"], ["/wiki/쿠버네티스/파드", "받음 /wiki/쿠버네티스/파드 자름=false"], ["/;x", "받음 / 자름=true"],
      ["?q=x", "버림 invalid_path"], ["/a b", "버림 invalid_path"], ["/a　b", "버림 invalid_path"], ["/a b", "버림 invalid_path"],
      ["/" + "a".repeat(511), `받음 /${"a".repeat(511)} 자름=false`], ["/" + "a".repeat(512), "버림 too_long"],
    ];
    const wrong = table.filter(([path, expected]) => verdict({ path }) !== expected).map(([path, expected]) => `${JSON.stringify(path)}: 기대 ${expected} 실제 ${verdict({ path })}`);
    expect(wrong).toEqual([]);
  });

  it("IPv6 · IPv4 주소의 꼴", () => {
    for (const ip of ["2001:db8::77", "::1", "2001:0db8:0000:0000:0000:0000:0000:0077", "::ffff:203.0.113.77", "2001:DB8::77", "fe80::", "203.0.113.77"]) {
      expect(verdict({ ip }), ip).toBe("받음 /wiki/kubernetes/pod 자름=false");
    }
    for (const ip of ["203.0.113.256", "1.2.3", "fe80::1%eth0", "[2001:db8::1]", "203.0.113.7:80", "1:2:3:4:5:6:7:8:9", "1::2::3", "unknown"]) {
      expect(verdict({ ip }), ip).toBe("버림 invalid_ip");
    }
  });

  it("그 밖의 칸 — 화면 · 들어온 곳 · 기기 · 구분값 · 필수 칸 · 버전", () => {
    expect(verdict({ screen: "Home" })).toBe("버림 invalid_screen");
    expect(verdict({ referrer_host: "WWW.google.com" })).toBe("버림 invalid_referrer");
    expect(verdict({ referrer_host: "example.com:8080" })).toBe("버림 invalid_referrer");
    expect(verdict({ referrer_host: "" })).toBe("받음 /wiki/kubernetes/pod 자름=false");
    expect(verdict({ device: "tablet" })).toBe("버림 invalid_device");
    expect(verdict({ visitor: "A".repeat(64) })).toBe("버림 invalid_visitor");
    expect(verdict({ ip: "" })).toBe("버림 missing_field");
    expect(verdict({ v: "2" })).toBe("버림 unsupported_version");
    expect(verdict({ device: "desk\u0001top" })).toBe("버림 control_character");
  });
});

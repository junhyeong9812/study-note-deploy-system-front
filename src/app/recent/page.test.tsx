// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { BackendError, backendGet } from "@/shared/api/backend";
import { fakeHistoryBackend, callsTo } from "@/features/history/lib/historyFixtures.testing";
import Header from "@/shared/ui/Header";
import * as recentPageModule from "./page";

/*
 * ⑧ H2 — "최근 바뀐 글" 쪽(`/recent`). 서버가 그린다: backend `GET /api/history/recent` 와 트리(`GET /api/tree`)를 받아
 * 날짜(서울)별로 커밋의 시각 · 제목 · 바뀐 글의 링크를 보인다.
 * 고정하는 계약:
 * - 머리(Header)에 "최근 바뀐 글" 링크(`/recent`). 쪽은 `force-dynamic`(기존 쪽과 같다 — 캐시는 backend 가 쥔다: 동기화 때 한 번 계산).
 * - 영역 `region "최근 바뀐 글"` 안에 날짜마다 제목(h2, `YYYY-MM-DD` — 서울), 커밋마다 목록의 줄 하나(`li[data-commit]`):
 *   시각 `HH:mm`(서울, `<time>`) · 제목(`[data-commit-title]`) · 글의 링크.
 * - 글의 링크: `/wiki/<경로에서 .md 를 뗀 것>`, 글은 그 경로(`.md` 없이)와 갈래(새 글 · 고침 · 옮김). 넘친 수는 "외 n개".
 * - 보이지 않는 것: 트리에 없는 글(숨김 폴더 · 지운 글 · 사이트에서 열 수 없는 것) · 정답 글(트리의 doc_kind 가 answer) —
 *   보이는 글이 하나도 없는 커밋은 통째로 없다. 커밋의 본문 · 글쓴이 · 메일 칸은 받아도 보이지 않는다 · 제목 안의 메일 주소는 `[메일 가림]`.
 * - 제목은 글로만(HTML 을 해석하지 않는다) · 제어 문자(Cc)와 서식 문자(Cf — U+202E · U+200B · U+2066 · U+FEFF · ZWJ U+200D 포함)를 뺀다 ·
 *   200자를 넘으면 200자에서 자르고 `…`. ZWJ 로 이은 이모지(가족)는 낱글자로 갈라지는 것을 받아들인다(리뷰 반영 §2).
 * - 같은 서울 날짜는 한 묶음(h2 하나) — 묶음의 차례는 새 날짜부터, 묶음 안은 backend 가 준 차례(리뷰 반영 §4).
 * - 빈 목록: "최근 바뀐 글이 없습니다." · 실패(이력 · 트리): 쪽은 그대로 서고 "지금은 최근 바뀐 글을 불러올 수 없습니다."
 * - `complete:false` — `history.shallow` 가 true 면 "이력을 다 갖고 있지 않습니다.", 그 밖(null — 아직 모름)이면 "이력을 확인하는 중입니다."
 * - 커밋은 30개, 커밋당 글은 50개까지만 그린다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-recenttest01" };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/recent",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const MAIL_MARK = "author.mail7q@example.com";
const LONG_TITLE = `긴 제목 ${"가".repeat(400)}`;

/** backend 의 최근 변경 — 새 것이 앞 */
function recentData(overrides: Record<string, unknown> = {}) {
  return {
    commit_sha: "c".repeat(40), complete: true, history: { shallow: false, problem: null },
    commits: [
      {
        sha: "a".repeat(40), at: "2026-11-24T15:30:00Z", title: "프로세스 정리 고침",   // 서울 11-25 00:30
        docs: [
          { path: "cs/os/process/2-summary.md", kind: "modified" },
          { path: "cs/os/process/3-answer.md", kind: "modified" },
          { path: "docs/secret-plan.md", kind: "modified" },
          { path: "cs/old/gone.md", kind: "deleted" },
          { path: "cs/gc-tuning/gc-tuning.md", kind: "renamed", from: "docs/hidden-old.md" },
        ],
        more_docs: 3,
      },
      {
        sha: "b".repeat(40), at: "2026-11-24T23:59:00+09:00", title: `<img src=x onerror="alert(1)"> 언어 정리 ${MAIL_MARK}`,
        docs: [{ path: "languages/basics/2-summary.md", kind: "added" }], more_docs: 0,
        author: "작성자이름MARK", email: "body.mail7q@example.com", body: "본문MARK Signed-off-by: x <body.mail7q@example.com>",
      },
      {
        sha: "d".repeat(40), at: "2026-11-24T10:00:00+09:00", title: "정답만 고친 커밋MARK",
        docs: [{ path: "cs/os/process/3-answer.md", kind: "modified" }, { path: "templates/x.md", kind: "added" }], more_docs: 0,
      },
      {
        sha: "e".repeat(40), at: "2026-11-24T09:00:00+09:00", title: `${LONG_TITLE}\u0007종`,
        docs: [{ path: "cs/os/process/1-question.md", kind: "modified" }], more_docs: 0,
      },
    ],
    ...overrides,
  };
}

let backend: ReturnType<typeof fakeHistoryBackend>;

beforeEach(() => {
  backend = fakeHistoryBackend();
  backend.recent = recentData();
  vi.mocked(backendGet).mockImplementation(backend.backendGet as typeof backendGet);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { messages: [] } }) })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderRecentPage() {
  const RecentPage = recentPageModule.default as unknown as () => Promise<ReactElement>;
  return render(await RecentPage());
}

function recentRegion() {
  return screen.getByRole("region", { name: "최근 바뀐 글" });
}

function linkHrefs(container: HTMLElement): string[] {
  return within(container).queryAllByRole("link").map((link) => link.getAttribute("href") ?? "");
}

/** 요소 나무에서 조건에 맞는 요소(그리지 않고 Header() 가 돌려준 나무만 본다) */
function findElements(node: ReactNode, match: (element: ReactElement) => boolean): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, match));
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  return [...(match(node) ? [node] : []), ...findElements(props.children, match)];
}

describe("최근 바뀐 글 — 쪽의 자리", () => {
  it("머리(모든 쪽)에 /recent 로 가는 '최근 바뀐 글' 링크가 하나 있다", () => {
    const links = findElements(Header(), (element) => (element.props as { href?: unknown }).href === "/recent");
    expect(links).toHaveLength(1);
    expect((links[0].props as { children?: ReactNode }).children).toBe("최근 바뀐 글");
  });

  it("쪽은 요청마다 그린다(force-dynamic — 캐시는 backend 가 쥔다)", () => {
    expect((recentPageModule as Record<string, unknown>).dynamic).toBe("force-dynamic");
  });

  it("backend 의 최근 변경과 트리를 부른다", async () => {
    await renderRecentPage();
    expect(callsTo(backend.calls, "/api/history/recent")).toHaveLength(1);
    expect(callsTo(backend.calls, "/api/tree")).toHaveLength(1);
  });
});

describe("최근 바뀐 글 — 목록의 줄", () => {
  it("날짜(서울)마다 제목이 있고, 커밋마다 시각 · 제목 · 글의 링크 — UTC 15:30 은 서울 다음 날 00:30", async () => {
    await renderRecentPage();
    const region = recentRegion();
    expect(within(region).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["2026-11-25", "2026-11-24"]);
    const items = [...region.querySelectorAll("li[data-commit]")];
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("00:30");
    expect(items[0]).toHaveTextContent("프로세스 정리 고침");
    expect(items[1]).toHaveTextContent("23:59");
    expect(items[2]).toHaveTextContent("09:00");
  });

  it("글의 링크는 /wiki/<경로에서 .md 를 뗀 것>이고, 글은 경로와 갈래(고침 · 옮김 · 새 글)다", async () => {
    await renderRecentPage();
    const region = recentRegion();
    expect(linkHrefs(region)).toEqual([
      "/wiki/cs/os/process/2-summary", "/wiki/cs/gc-tuning/gc-tuning", "/wiki/languages/basics/2-summary", "/wiki/cs/os/process/1-question",
    ]);
    const summaryLink = within(region).getByRole("link", { name: "cs/os/process/2-summary" });
    expect(summaryLink.closest("li")).toHaveTextContent("고침");
    expect(within(region).getByRole("link", { name: "cs/gc-tuning/gc-tuning" }).closest("li")).toHaveTextContent("옮김");
    expect(within(region).getByRole("link", { name: "languages/basics/2-summary" }).closest("li")).toHaveTextContent("새 글");
  });

  it("넘친 글의 수를 '외 n개'로 보인다", async () => {
    await renderRecentPage();
    expect(within(recentRegion()).getByText(/외 3개/)).toBeInTheDocument();
  });
});

describe("최근 바뀐 글 — 보이지 않아야 하는 것", () => {
  it("정답 글 · 숨김 폴더의 글 · 지운 글(트리에 없는 것)은 목록에 없다 — 링크로도 글로도", async () => {
    await renderRecentPage();
    const html = recentRegion().innerHTML;
    for (const hidden of ["3-answer", "docs/secret-plan", "templates/x", "cs/old/gone", "docs/hidden-old"]) expect(html).not.toContain(hidden);
  });

  it("보이는 글이 하나도 없는 커밋(정답 · 숨김 폴더만 고침)은 통째로 없다 — 그 제목도", async () => {
    await renderRecentPage();
    expect(recentRegion()).not.toHaveTextContent("정답만 고친 커밋MARK");
  });

  it("커밋의 글쓴이 · 메일 · 본문은 받아도 보이지 않고, 제목 안의 메일 주소는 가린다", async () => {
    await renderRecentPage();
    const html = document.body.innerHTML;
    for (const secret of ["작성자이름MARK", "body.mail7q", "본문MARK", "Signed-off-by", MAIL_MARK]) expect(html).not.toContain(secret);
    expect(recentRegion()).toHaveTextContent("[메일 가림]");
  });

  it("제목의 HTML 은 글로만 보인다 — 요소가 생기지 않는다", async () => {
    await renderRecentPage();
    const region = recentRegion();
    expect(region.querySelector("img")).toBeNull();
    expect(region).toHaveTextContent('<img src=x onerror="alert(1)"> 언어 정리');
  });

  it("아주 긴 제목은 200자에서 자르고 …, 제어 문자는 뺀다", async () => {
    await renderRecentPage();
    const item = within(recentRegion()).getByRole("link", { name: "cs/os/process/1-question" }).closest("li[data-commit]") as HTMLElement | null;
    expect(item, "커밋의 줄(li[data-commit])이 없다").not.toBeNull();
    const title = item!.querySelector("[data-commit-title]")?.textContent ?? "";
    expect(title.length).toBeLessThanOrEqual(201);
    expect(title.endsWith("…")).toBe(true);
    expect(title.startsWith("긴 제목 가가")).toBe(true);
    expect(document.body.innerHTML).not.toContain("\u0007");
  });
});

describe("최근 바뀐 글 — 제목의 서식 문자 · 같은 날짜의 묶음(리뷰 반영)", () => {
  it("제목의 서식 문자(글 방향 뒤집기 · 폭 없는 빈칸 · 방향 격리 · BOM · ZWJ)를 빼고 보인다 — 한글 · 이모지는 그대로", async () => {
    backend.recent = recentData({ commits: [{ ...recentData().commits[0], title: "앞\u202E뒤\u200B글\u2066x\uFEFF끝 😀 👨\u200D👩\u200D👧" }] });
    await renderRecentPage();
    const title = recentRegion().querySelector("[data-commit-title]")?.textContent ?? "";
    expect(title).toBe("앞뒤글x끝 😀 👨👩👧");
    for (const character of ["\u202E", "\u200B", "\u2066", "\uFEFF", "\u200D"]) expect(document.body.innerHTML).not.toContain(character);
  });

  it("커밋의 차례가 시각 순이 아니어도 같은 날짜는 h2 하나 — 새 날짜부터, 묶음 안은 받은 차례 · 서울 자정이 경계", async () => {
    const doc = [{ path: "cs/gc-tuning/gc-tuning.md", kind: "modified" }];
    let made = 0;
    const commit = (title: string, at: string) => ({ sha: (++made).toString(16).padStart(40, "f"), at, title, docs: doc, more_docs: 0 });
    backend.recent = recentData({ commits: [
      commit("첫째 11-26 10시", "2026-11-26T10:00:00+09:00"),
      commit("둘째 11-25 10시", "2026-11-25T10:00:00+09:00"),
      commit("셋째 11-26 09시", "2026-11-26T09:00:00+09:00"),
      commit("넷째 11-26 자정", "2026-11-25T15:00:00Z"),
      commit("다섯째 11-25 자정 전", "2026-11-25T14:59:59Z"),
    ] });
    await renderRecentPage();
    const region = recentRegion();
    expect(within(region).getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["2026-11-26", "2026-11-25"]);
    const titlesUnder = (date: string) => {
      const heading = within(region).getByRole("heading", { level: 2, name: date });
      const group = heading.parentElement!;
      return [...group.querySelectorAll("li[data-commit] [data-commit-title]")].map((element) => element.textContent);
    };
    expect(titlesUnder("2026-11-26")).toEqual(["첫째 11-26 10시", "셋째 11-26 09시", "넷째 11-26 자정"]);
    expect(titlesUnder("2026-11-25")).toEqual(["둘째 11-25 10시", "다섯째 11-25 자정 전"]);
  });
});

describe("최근 바뀐 글 — 빈 목록 · 실패 · 이력을 다 갖지 않음", () => {
  it("커밋이 없으면 '최근 바뀐 글이 없습니다.'", async () => {
    backend.recent = recentData({ commits: [] });
    await renderRecentPage();
    expect(recentRegion()).toHaveTextContent("최근 바뀐 글이 없습니다.");
  });

  it("보이는 커밋이 하나도 없어도 '최근 바뀐 글이 없습니다.'", async () => {
    backend.recent = recentData({ commits: [recentData().commits[2]] });
    await renderRecentPage();
    expect(recentRegion()).toHaveTextContent("최근 바뀐 글이 없습니다.");
  });

  it.each([
    ["이력이 503", () => { backend.recent = new BackendError("content_unavailable", 503); }],
    ["backend 에 닿지 못함", () => { backend.recent = new BackendError("backend_unreachable", 503); }],
    ["트리를 못 받음", () => { backend.treeFails = true; }],
  ])("%s → 쪽은 서고 '지금은 최근 바뀐 글을 불러올 수 없습니다.'", async (_label, arrange) => {
    arrange();
    await renderRecentPage();
    expect(recentRegion()).toHaveTextContent("지금은 최근 바뀐 글을 불러올 수 없습니다.");
    expect(linkHrefs(recentRegion())).toEqual([]);
  });

  it("complete:false 이고 얕음이 아직 모름(null)이면 '이력을 확인하는 중입니다.' — 목록은 그대로", async () => {
    backend.recent = recentData({ complete: false, history: { shallow: null, problem: null } });
    await renderRecentPage();
    expect(recentRegion()).toHaveTextContent("이력을 확인하는 중입니다.");
    expect(recentRegion()).not.toHaveTextContent("이력을 다 갖고 있지 않습니다.");
    expect(linkHrefs(recentRegion())).toHaveLength(4);
  });

  it("complete:false 이고 저장소가 얕으면 '이력을 다 갖고 있지 않습니다.'", async () => {
    backend.recent = recentData({ complete: false, history: { shallow: true, problem: "아직 얕다" } });
    await renderRecentPage();
    expect(recentRegion()).toHaveTextContent("이력을 다 갖고 있지 않습니다.");
    expect(document.body.innerHTML).not.toContain("아직 얕다");
  });

  it("complete:true 면 두 알림 모두 없다", async () => {
    await renderRecentPage();
    expect(recentRegion()).not.toHaveTextContent("이력을 확인하는 중입니다.");
    expect(recentRegion()).not.toHaveTextContent("이력을 다 갖고 있지 않습니다.");
  });
});

describe("최근 바뀐 글 — 상한", () => {
  it("커밋은 30개까지, 커밋당 글은 50개까지만 그린다", async () => {
    const manyDocs = Array.from({ length: 60 }, () => ({ path: "cs/os/process/2-summary.md", kind: "modified" }));
    const commits = Array.from({ length: 35 }, (_unused, index) => ({
      sha: index.toString(16).padStart(40, "0"), at: "2026-11-20T12:00:00+09:00", title: `커밋 ${index}`,
      docs: index === 0 ? manyDocs : [{ path: "cs/gc-tuning/gc-tuning.md", kind: "modified" }], more_docs: 0,
    }));
    backend.recent = recentData({ commits });
    await renderRecentPage();
    const region = recentRegion();
    expect(region.querySelectorAll("li[data-commit]")).toHaveLength(30);
    expect(region.querySelector("li[data-commit]")!.querySelectorAll("a")).toHaveLength(50);
  });
});

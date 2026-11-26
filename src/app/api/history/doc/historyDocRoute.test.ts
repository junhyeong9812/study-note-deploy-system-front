import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { BackendError } from "@/shared/api/backend";
import {
  ANSWER_PATH, SUMMARY_PATH, callsTo, deferred, fakeHistoryBackend, summaryHistory,
} from "@/features/history/lib/historyFixtures.testing";

/*
 * ⑧ H3 — front 의 중계 `GET /api/history/doc?path=` (브라우저의 "변경 이력" 펴기가 부른다).
 * 고정하는 계약:
 * - GET 하나. `path` 는 꼭 하나. backend 는 `backendGet("/api/history/doc?path=<인코딩>")` 로 부른다(봉투는 다시 싼다).
 * - 꼴이 틀린 경로(없음 · 둘 이상 · 1024자 초과 · 제어 문자 · 역빗금 · `.md` 아님 · `/` 로 시작 · 빈 · `.` · `..` 마디) → 422 `invalid_request` — backend 를 부르지 않는다.
 * - 지금 트리에 없는 글(숨김 폴더 포함) · 정답 글(트리의 doc_kind answer) → 404 `not_found` — 이력을 부르지 않는다.
 * - 성공: 200 `{success:true, data:{path, complete, history{shallow, problem}, revisions[{sha, at, title, path}], more_revisions}}` —
 *   그 밖의 칸은 싣지 않는다 · 판은 100개까지 · `cache-control: no-store`(브라우저 · 공유 캐시에 맡기지 않는다 — 60초 사이에 글이 지워지거나
 *   정답이 되면 트리 판정을 건너뛴 옛 답이 남는다. backend 는 서버의 60초 쥠이 지킨다 — 리뷰 반영 §3).
 * - backend 의 404 → 404 `not_found` · 422 → 422 `invalid_request` · 그 밖(503 · 닿지 못함) → 503 `content_unavailable`. 오류는 `cache-control: no-store`.
 * - 캐시: 글마다 성공한 답(complete:true)을 60초 쥔다 — 같은 글을 여러 사람이 펴도(동시에도) backend 는 한 번.
 *   실패와 complete:false 는 쥐지 않는다.
 */

vi.mock("@/shared/lib/logger", () => ({ log: vi.fn() }));
vi.mock("@/shared/api/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/backend")>();
  return { ...actual, backendGet: vi.fn(), newRequestId: () => "req-historytest1" };
});

type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", (request: NextRequest) => Promise<Response>>>;

let backend: ReturnType<typeof fakeHistoryBackend>;

async function loadRoute(): Promise<RouteModule> {
  vi.resetModules();
  const route = await import("./route");
  const backendModule = await import("@/shared/api/backend");
  vi.mocked(backendModule.backendGet).mockImplementation(backend.backendGet as typeof backendModule.backendGet);
  return route;
}

function historyRequest(query: string): NextRequest {
  return new NextRequest(`http://front.test/api/history/doc${query}`);
}
const pathQuery = (path: string) => `?path=${encodeURIComponent(path)}`;

async function get(route: RouteModule, query: string) {
  expect(route.GET, "GET 이 없다").toBeTypeOf("function");
  const response = await route.GET!(historyRequest(query));
  return { response, body: await response.json() as { success: boolean; data?: Record<string, unknown>; error?: { code: string } } };
}

const historyCalls = () => callsTo(backend.calls, "/api/history/doc");

beforeEach(() => {
  backend = fakeHistoryBackend();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-26T03:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); });

describe("글 하나의 이력 중계 — 성공", () => {
  it("트리에 있는 정리 글의 이력을 봉투 그대로의 꼴로 낸다 — 판의 칸은 sha · at · title · path 뿐", async () => {
    backend.docHistory[SUMMARY_PATH] = {
      ...summaryHistory(),
      revisions: summaryHistory().revisions.map((revision) => ({ ...revision, author: "작성자MARK", email: "x@example.com", body: "본문MARK" })),
    } as never;
    const route = await loadRoute();
    const { response, body } = await get(route, pathQuery(SUMMARY_PATH));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ success: true, data: summaryHistory() });
    expect(historyCalls().map((url) => url.searchParams.get("path"))).toEqual([SUMMARY_PATH]);
  });

  it("판은 100개까지만 싣는다(more_revisions 는 그대로)", async () => {
    const many = Array.from({ length: 120 }, (_unused, index) => ({ sha: index.toString(16).padStart(40, "0"), at: "2026-11-20T00:00:00Z", title: `판 ${index}`, path: SUMMARY_PATH }));
    backend.docHistory[SUMMARY_PATH] = summaryHistory({ revisions: many, more_revisions: 7 });
    const route = await loadRoute();
    const { body } = await get(route, pathQuery(SUMMARY_PATH));
    expect((body.data!.revisions as unknown[]).length).toBe(100);
    expect(body.data!.more_revisions).toBe(7);
  });

  it("POST · PUT · PATCH · DELETE 는 열지 않는다", async () => {
    const route = await loadRoute();
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) expect(route[method], method).toBeUndefined();
  });
});

describe("글 하나의 이력 중계 — 경로의 검증(backend 에 넘기기 전에)", () => {
  it.each([
    ["path 없음", ""],
    ["path 둘", `?path=${encodeURIComponent(SUMMARY_PATH)}&path=cs/gc-tuning/gc-tuning.md`],
    ["빈 값", "?path="],
    ["1025자", pathQuery(`cs/${"a".repeat(1019)}.md`)],
    ["제어 문자", pathQuery("cs/os/process/2-sum\u0000mary.md")],
    ["줄바꿈", pathQuery("cs/os/process/2-summary.md\n")],
    ["역빗금", pathQuery("cs\\os\\process\\2-summary.md")],
    [".md 아님", pathQuery("cs/os/process/metadata")],
    ["빗금으로 시작", pathQuery(`/${SUMMARY_PATH}`)],
    ["빈 마디", pathQuery("cs//os/process/2-summary.md")],
    ["점 마디", pathQuery("./docs/secret.md")],
    ["점점 마디", pathQuery("cs/os/../../docs/secret.md")],
  ])("꼴이 틀린 경로(%s) → 422 invalid_request · backend 를 부르지 않는다", async (_label, query) => {
    const route = await loadRoute();
    const { response, body } = await get(route, query);
    expect(response.status).toBe(422);
    expect(body).toEqual({ success: false, error: { code: "invalid_request" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(backend.calls).toEqual([]);
  });

  it.each([
    ["숨김 폴더", "docs/secret.md"],
    ["숨김 폴더(templates)", "templates/note.md"],
    ["트리에 없는 글", "cs/os/process/never.md"],
    ["정답 글 — 주제 화면은 정답의 이력을 열지 않는다", ANSWER_PATH],
  ])("%s → 404 not_found · 이력을 부르지 않는다", async (_label, path) => {
    backend.docHistory[path] = summaryHistory({ path });
    const route = await loadRoute();
    const { response, body } = await get(route, pathQuery(path));
    expect(response.status).toBe(404);
    expect(body).toEqual({ success: false, error: { code: "not_found" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(historyCalls()).toEqual([]);
  });
});

describe("글 하나의 이력 중계 — backend 의 실패", () => {
  it.each([
    [new BackendError("not_found", 404), 404, "not_found"],
    [new BackendError("invalid_request", 422), 422, "invalid_request"],
    [new BackendError("content_unavailable", 503), 503, "content_unavailable"],
    [new BackendError("backend_unreachable", 503), 503, "content_unavailable"],
    [new BackendError("internal_error", 500), 503, "content_unavailable"],
  ])("backend 의 %s → %i %s (no-store)", async (failure, status, code) => {
    backend.docHistory[SUMMARY_PATH] = failure;
    const route = await loadRoute();
    const { response, body } = await get(route, pathQuery(SUMMARY_PATH));
    expect(response.status).toBe(status);
    expect(body).toEqual({ success: false, error: { code } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("글 하나의 이력 중계 — 캐시(한 사람이 이력 경로를 채우지 못하게)", () => {
  it("같은 글을 여러 번 펴도 60초 안에는 backend 를 한 번만 부른다 — 쥔 답을 낼 때도 머리는 no-store", async () => {
    const route = await loadRoute();
    for (let index = 0; index < 5; index += 1) {
      const { response } = await get(route, pathQuery(SUMMARY_PATH));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(historyCalls()).toHaveLength(1);
  });

  it("동시에 펴도 backend 는 한 번 — 모두 같은 답", async () => {
    const pending = deferred<unknown>();
    backend.docHistory[SUMMARY_PATH] = () => pending.promise;
    const route = await loadRoute();
    const answers = Promise.all(Array.from({ length: 5 }, () => get(route, pathQuery(SUMMARY_PATH))));
    await vi.waitFor(() => expect(historyCalls()).toHaveLength(1));
    pending.resolve(summaryHistory());
    const results = await answers;
    expect(results.map(({ response }) => response.status)).toEqual([200, 200, 200, 200, 200]);
    expect(historyCalls()).toHaveLength(1);
  });

  it("60초가 지나면 다시 부른다", async () => {
    const route = await loadRoute();
    await get(route, pathQuery(SUMMARY_PATH));
    vi.setSystemTime(new Date(Date.now() + 59_000));
    await get(route, pathQuery(SUMMARY_PATH));
    expect(historyCalls()).toHaveLength(1);
    vi.setSystemTime(new Date(Date.now() + 2_000));
    await get(route, pathQuery(SUMMARY_PATH));
    expect(historyCalls()).toHaveLength(2);
  });

  it("실패한 답은 쥐지 않는다 — 다음 요청이 다시 부른다", async () => {
    let failures = 1;
    backend.docHistory[SUMMARY_PATH] = () => {
      if (failures-- > 0) throw new BackendError("content_unavailable", 503);
      return summaryHistory();
    };
    const route = await loadRoute();
    expect((await get(route, pathQuery(SUMMARY_PATH))).response.status).toBe(503);
    expect((await get(route, pathQuery(SUMMARY_PATH))).response.status).toBe(200);
    expect(historyCalls()).toHaveLength(2);
  });

  it("complete:false(이력을 확인하는 중 · 얕음)는 쥐지 않는다 — 첫 동기화가 끝나면 곧 바뀐다", async () => {
    backend.docHistory[SUMMARY_PATH] = summaryHistory({ complete: false, history: { shallow: null, problem: null } });
    const route = await loadRoute();
    await get(route, pathQuery(SUMMARY_PATH));
    await get(route, pathQuery(SUMMARY_PATH));
    expect(historyCalls()).toHaveLength(2);
  });

  it("다른 글은 따로 쥔다", async () => {
    backend.docHistory["cs/gc-tuning/gc-tuning.md"] = summaryHistory({ path: "cs/gc-tuning/gc-tuning.md" });
    const route = await loadRoute();
    await get(route, pathQuery(SUMMARY_PATH));
    await get(route, pathQuery("cs/gc-tuning/gc-tuning.md"));
    await get(route, pathQuery(SUMMARY_PATH));
    expect(historyCalls().map((url) => url.searchParams.get("path"))).toEqual([SUMMARY_PATH, "cs/gc-tuning/gc-tuning.md"]);
  });
});

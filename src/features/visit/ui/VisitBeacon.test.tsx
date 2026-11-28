// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, isValidElement, type ReactElement, type ReactNode } from "react";
import { cleanup, render } from "@testing-library/react";
import RootLayout from "@/app/layout";
import VisitBeacon from "./VisitBeacon";

/*
 * 화면을 볼 때 방문 한 줄 — 브라우저 쪽 조각(뿌리 레이아웃에 하나, 아무것도 그리지 않는다).
 * 고정하는 계약:
 * - `usePathname()` 의 값이 바뀔 때마다 한 번 `POST /api/visit`(같은 경로로 다시 그려지면 보내지 않는다 · 쿼리만 바뀌면 보내지 않는다).
 * - 보내는 법: `navigator.sendBeacon("/api/visit", 본문)` — 없으면 `fetch("/api/visit", { method: "POST", keepalive: true, credentials: "omit", body })`.
 *   본문은 JSON 글자 `{"path": <pathname>, "referrer_host"?: <호스트>}` — 첫 화면은 `document.referrer` 의 호스트(http · https 일 때만),
 *   클라이언트 이동 뒤에는 이 사이트의 호스트(`location.hostname`). 쿼리 · 쿠키 · User-Agent 를 싣지 않는다.
 * - 사이트의 화면 경로(`/` · `/search` · `/tree` · `/wiki/…`)만 보낸다.
 * - 실패 · 거절 · 던짐이 화면의 오류가 되지 않는다(던짐 · 콘솔 오류 · 처리되지 않은 거절 없음). 서버 렌더에서는 보내지 않는다.
 */

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const COOKIE_MARK = "COOKIEMARK7Q";
const QUERY_MARK = "QUERYMARK7Q";

let beacon: ReturnType<typeof vi.fn>;
let consoleErrors: unknown[][] = [];
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

function setReferrer(value: string) {
  Object.defineProperty(document, "referrer", { value, configurable: true });
}

/** sendBeacon 이 받은 본문을 읽는다 — 글자 또는 Blob(Blob 이면 CORS 가 허락한 종류여야 한다) */
async function sentBodies(mock: ReturnType<typeof vi.fn>): Promise<unknown[]> {
  return Promise.all(mock.mock.calls.map(async ([url, data]) => {
    expect(url).toBe("/api/visit");
    if (typeof data === "string") return JSON.parse(data);
    expect(data).toBeInstanceOf(Blob);
    expect(["", "text/plain", "text/plain;charset=utf-8"]).toContain((data as Blob).type.toLowerCase().replace(/\s/g, ""));
    return JSON.parse(await (data as Blob).text());
  }));
}
async function rawBodies(mock: ReturnType<typeof vi.fn>): Promise<string[]> {
  return Promise.all(mock.mock.calls.map(async ([, data]) => (typeof data === "string" ? data : (data as Blob).text())));
}

function show(pathname: string) {
  navigation.pathname = pathname;
}

beforeEach(() => {
  navigation.pathname = "/";
  beacon = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true, writable: true });
  setReferrer("");
  window.history.replaceState({}, "", "/");
  document.cookie = `study_visitor=${COOKIE_MARK}`;
  consoleErrors = [];
  unhandled = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { consoleErrors.push(args); });
  process.on("unhandledRejection", onUnhandled);
  window.addEventListener("unhandledrejection", onUnhandled);
});

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 20));
  process.off("unhandledRejection", onUnhandled);
  window.removeEventListener("unhandledrejection", onUnhandled);
  expect(unhandled, "처리되지 않은 거절").toEqual([]);
  expect(consoleErrors, "콘솔 오류").toEqual([]);
  // jsdom 에는 sendBeacon 이 없다 — 붙인 것을 뗀다
  delete (navigator as unknown as Record<string, unknown>).sendBeacon;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("방문 비콘 — 화면을 볼 때 한 번", () => {
  it("화면이 뜨면 /api/visit 에 경로 하나를 보낸다 — 들어온 곳이 없으면 referrer_host 칸이 없다", async () => {
    show("/wiki/운영체제/프로세스");
    const { container } = render(<VisitBeacon />);
    expect(container.innerHTML).toBe("");
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(await sentBodies(beacon)).toEqual([{ path: "/wiki/운영체제/프로세스" }]);
  });

  it("첫 화면의 들어온 곳은 document.referrer 의 호스트만 — 경로 · 쿼리는 보내지 않는다", async () => {
    setReferrer(`https://www.google.com/search?q=${QUERY_MARK}`);
    render(<VisitBeacon />);
    expect(await sentBodies(beacon)).toEqual([{ path: "/", referrer_host: "www.google.com" }]);
    expect((await rawBodies(beacon)).join("")).not.toContain(QUERY_MARK);
  });

  it("http · https 가 아닌 들어온 곳(앱 · 확장)은 보내지 않는다", async () => {
    setReferrer("android-app://com.google.android.gm/");
    render(<VisitBeacon />);
    expect(await sentBodies(beacon)).toEqual([{ path: "/" }]);
  });

  it("같은 경로로 다시 그려져도(쿼리만 바뀌어도) 두 번 보내지 않는다", () => {
    show("/search");
    window.history.replaceState({}, "", "/search?q=a");
    const { rerender } = render(<VisitBeacon />);
    window.history.replaceState({}, "", "/search?q=b");
    rerender(<VisitBeacon />);
    rerender(<VisitBeacon />);
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it("StrictMode(효과를 두 번 돌림)에서도 한 번만 보낸다", () => {
    render(<StrictMode><VisitBeacon /></StrictMode>);
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it("클라이언트 이동으로 경로가 바뀌면 다시 한 번 — 이동 뒤의 들어온 곳은 이 사이트의 호스트다", async () => {
    setReferrer("https://news.example.com/article/1");
    const { rerender } = render(<VisitBeacon />);
    show("/wiki/a");
    rerender(<VisitBeacon />);
    show("/");
    rerender(<VisitBeacon />);
    expect(await sentBodies(beacon)).toEqual([
      { path: "/", referrer_host: "news.example.com" },
      { path: "/wiki/a", referrer_host: window.location.hostname },
      { path: "/", referrer_host: window.location.hostname },
    ]);
  });

  it.each([["/api/visit"], ["/_next/static/chunks/main.js"], ["/admin"], ["/wiki"], ["/favicon.ico"], ["/search/x"]])(
    "사이트의 화면 경로가 아니면(%s) 보내지 않는다",
    (pathname) => {
      show(pathname);
      render(<VisitBeacon />);
      expect(beacon).not.toHaveBeenCalled();
    },
  );

  it("보내는 본문에 쿼리 · 쿠키 · User-Agent 가 없다", async () => {
    show("/search");
    window.history.replaceState({}, "", `/search?q=${QUERY_MARK}`);
    render(<VisitBeacon />);
    const raw = (await rawBodies(beacon)).join("\n");
    expect(raw).not.toContain(QUERY_MARK);
    expect(raw).not.toContain(COOKIE_MARK);
    expect(raw).not.toContain(navigator.userAgent);
    expect(raw).not.toContain("jsdom");
    expect(await sentBodies(beacon)).toEqual([{ path: "/search" }]);
  });
});

describe("방문 비콘 — 실패가 화면의 오류가 되지 않는다", () => {
  it("sendBeacon 이 던져도 그리기가 깨지지 않고 콘솔 오류도 없다", () => {
    beacon.mockImplementation(() => { throw new TypeError("Illegal invocation"); });
    expect(() => render(<VisitBeacon />)).not.toThrow();
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it("sendBeacon 이 거절해도(false) 그대로 — 던지지 않는다", () => {
    beacon.mockReturnValue(false);
    expect(() => render(<VisitBeacon />)).not.toThrow();
  });

  it("sendBeacon 이 없으면 fetch(keepalive · 쿠키 없이)로 보내고, fetch 가 실패해도 조용하다", async () => {
    delete (navigator as unknown as Record<string, unknown>).sendBeacon;
    // vi.fn 은 돌려준 Promise 에 스스로 then 을 붙여(결과 기록) 처리되지 않은 거절을 가린다 — 맨 함수로 적는다
    const fetchCalls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      fetchCalls.push([url, init]);
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    show("/tree");
    expect(() => render(<VisitBeacon />)).not.toThrow();
    expect(fetchCalls).toHaveLength(1);
    const [url, init] = fetchCalls[0];
    expect(url).toBe("/api/visit");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(String(init.body))).toEqual({ path: "/tree" });
  });

  it("fetch 가 동기로 던져도 조용하다", () => {
    delete (navigator as unknown as Record<string, unknown>).sendBeacon;
    vi.stubGlobal("fetch", vi.fn(() => { throw new TypeError("blocked"); }));
    expect(() => render(<VisitBeacon />)).not.toThrow();
  });

  it("서버 렌더(그리기만)에서는 보내지 않고 아무것도 그리지 않는다", async () => {
    // @types/react-dom 이 없다 — 쓰는 함수 하나의 꼴만 적는다
    const serverModule = "react-dom/server";
    const { renderToString } = (await import(/* @vite-ignore */ serverModule)) as { renderToString: (node: ReactNode) => string };
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetchMock);
    expect(renderToString(<VisitBeacon />)).toBe("");
    expect(beacon).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/** 요소 나무에서 type 이 component 인 요소를 찾는다(그리지 않고 RootLayout 이 돌려준 나무만 본다) */
function findElements(node: ReactNode, component: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, component));
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  const own = node.type === component ? [node] : [];
  return [...own, ...findElements(props.children, component)];
}

describe("방문 비콘 — 모든 화면", () => {
  it("뿌리 레이아웃(모든 화면이 지나는 곳)의 body 안에 비콘이 하나 있다", () => {
    const tree = RootLayout({ children: <p>화면의 내용</p> }) as ReactElement;
    const [body] = findElements(tree, "body");
    expect(body, "body 요소가 없다").toBeDefined();
    expect(findElements(body, VisitBeacon)).toHaveLength(1);
  });
});

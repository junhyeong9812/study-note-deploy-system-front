// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";

/*
 * ⑤ V4 — 방문 기록의 고지. 뿌리 레이아웃(모든 쪽이 지나는 곳)의 푸터에 한 줄 — 서버가 그린다.
 * 기록이 켜진 배포(방문용 Redis 주소가 있고 믿는 프록시가 하나 이상 — `/api/visit` 와 같은 판정)에서만 보이고, 꺼지면 없다.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const RECORDING_ON = { VISITS_REDIS_URL: "redis://visits-redis.test:6379", VISITS_TRUSTED_PROXIES: "198.51.100.10" };

/** 환경 변수를 정하고 뿌리 레이아웃 · 푸터를 새로 올린다(설정은 모듈을 올릴 때 읽는다) */
async function loadLayout(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const layout = await import("@/app/layout");
  const footer = await import("@/shared/ui/SiteFooter");
  return { RootLayout: layout.default, SiteFooter: footer.default, VISIT_NOTICE: footer.VISIT_NOTICE };
}

function findElements(node: ReactNode, component: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, component));
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  return [...(node.type === component ? [node] : []), ...findElements(props.children, component)];
}

/** 뿌리 레이아웃이 `children`(한 쪽의 내용)을 싸서 돌려준 body 의 내용을 그린다 — <html> 은 그리지 않는다 */
async function renderPageThroughLayout(env: Record<string, string | undefined>, page: ReactNode) {
  const { RootLayout, SiteFooter, VISIT_NOTICE } = await loadLayout(env);
  const tree = RootLayout({ children: page }) as ReactElement;
  const [body] = findElements(tree, "body");
  expect(body, "body 요소가 없다").toBeDefined();
  expect(findElements(body, SiteFooter), "푸터가 하나가 아니다").toHaveLength(1);
  render(<>{(body.props as { children?: ReactNode }).children}</>);
  return VISIT_NOTICE;
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("방문 기록의 고지 — 기록이 켜진 배포", () => {
  it.each([
    ["첫 화면", <main key="home">첫 화면의 내용</main>],
    ["wiki", <main key="wiki">위키 글의 내용</main>],
    ["검색", <main key="search">검색 결과</main>],
    ["그 밖(최근 · 트리 · 없는 쪽)", <main key="other">그 밖의 쪽</main>],
  ])("%s — 푸터(contentinfo) 안에 고지가 한 번", async (_label, page) => {
    const notice = await renderPageThroughLayout(RECORDING_ON, page);
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getAllByText(notice)).toHaveLength(1);
    expect(screen.getAllByText(notice)).toHaveLength(1);
  });

  it("모든 쪽이 뿌리 레이아웃 하나를 지난다 — 쪽마다의 레이아웃이 없다(있으면 그 쪽의 고지를 따로 봐야 한다)", () => {
    const appDirectory = join(process.cwd(), "src", "app");   // vitest 는 저장소 뿌리에서 돈다
    const layouts = readdirSync(appDirectory, { recursive: true, encoding: "utf8" })
      .filter((file) => /(^|[\\/])layout\.(tsx|ts|jsx|js)$/.test(file));
    expect(layouts).toEqual(["layout.tsx"]);
  });

  it("고지는 실제로 남기는 것을 말한다 — 주소(IP) · 90일 · '내 기록 지우기'로 지워지지 않음", async () => {
    const { VISIT_NOTICE } = await loadLayout(RECORDING_ON);
    for (const fact of ["접속 주소(IP)", "90일", "'내 기록 지우기'로는 방문 기록이 지워지지 않습니다"]) expect(VISIT_NOTICE).toContain(fact);
  });
});

describe("방문 기록의 고지 — 기록이 꺼진 배포에서는 없다(기록하지 않으면서 기록한다고 말하지 않는다)", () => {
  it.each([
    ["방문용 Redis 주소가 없음", { ...RECORDING_ON, VISITS_REDIS_URL: undefined }],
    ["방문용 Redis 주소가 빈 글자", { ...RECORDING_ON, VISITS_REDIS_URL: "" }],
    ["믿는 프록시가 없음", { ...RECORDING_ON, VISITS_TRUSTED_PROXIES: undefined }],
    ["믿는 프록시가 꼴이 틀린 항목뿐", { ...RECORDING_ON, VISITS_TRUSTED_PROXIES: "edge-typo, 198.51.100.0/0" }],
  ])("%s → 고지가 없고 푸터는 그대로", async (_label, env) => {
    const notice = await renderPageThroughLayout(env, <main>첫 화면의 내용</main>);
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.queryByText(notice)).toBeNull();
    expect(document.body.textContent).not.toContain("방문 통계");
  });
});

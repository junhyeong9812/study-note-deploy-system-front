import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },  // 절대경로 임포트 정책
  },
  // tsconfig 의 jsx 는 Next 가 쓰는 preserve 다 — 테스트에서는 화면 테스트(.test.tsx)가 JSX 를 바로 돌리게 변환한다
  oxc: { jsx: { runtime: "automatic" } },
});

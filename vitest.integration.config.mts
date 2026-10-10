import { defineConfig } from "vitest/config";

// 結合テスト: node、検証用 DB を TRUNCATE して使うのでファイルを並列にしない（検証設計書 前提環境）
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
  },
});

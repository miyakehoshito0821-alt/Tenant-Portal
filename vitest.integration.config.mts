import { defineConfig } from "vitest/config";

// 結合テスト: node、検証用 DB を TRUNCATE して使うのでファイルを並列にしない（検証設計書 前提環境）
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
    // globalSetup で接続先が検証用のプロジェクトかを最初に確かめ、違えば全体を止める。
    // setupFiles は各テストファイルの中で .env.local を読むため
    globalSetup: ["tests/integration/setup.ts"],
    setupFiles: ["tests/integration/setup.ts"],
  },
});

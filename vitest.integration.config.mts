import { defineConfig } from "vitest/config";

// 結合テスト: node、検証用 DB を TRUNCATE して使うのでファイルを並列にしない（検証設計書 前提環境）
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
    // 検証用の Supabase（東京）に pooler 経由でつなぐので 1 往復に 0.2〜0.5 秒かかる。
    // 既定の 5 秒では回線しだいで落ちるため、待つ時間だけを延ばす（単体テストは既定のまま）。
    // 職員の操作は 1 回で 1.4〜2.2 秒（セッションの確かめを含む往復）、ログインは約 2.8 秒かかり、
    // 冊を 2 冊入れて質問するテストは 17〜22 秒になる（2026-10-11 に測定）。ハングを捕まえる上限として、その 2 倍以上にする
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // globalSetup で接続先が検証用のプロジェクトかを最初に確かめ、違えば全体を止める。
    // setupFiles は各テストファイルの中で .env.local を読むため
    globalSetup: ["tests/integration/setup.ts"],
    setupFiles: ["tests/integration/setup.ts"],
  },
});

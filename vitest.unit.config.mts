import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// 単体テスト: jsdom、DB と外部サービスにつながない（検証設計書 前提環境）
export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
  },
});

import { expect, it } from "vitest";

// 結合テストの設定（node 環境）が動くことだけを確かめる。DB の準備はタスク 2 の setup.ts で足す
it("node の環境で動き、ブラウザの window が無い", () => {
  expect(typeof window).toBe("undefined");
  expect(process.versions.node).toMatch(/^\d+\./);
});

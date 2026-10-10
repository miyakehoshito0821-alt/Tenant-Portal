import { execFileSync } from "node:child_process";

import { demoPages } from "./lib/demo-manual";

// デモのページ画像（幅 1,200px の WebP、D-4）を作る。出力は db/seed/demo-pages/ に入れてリポジトリに置き、
// シーダーはそれを読むだけにする（アプリの依存を増やさないため）。デモのマニュアルの文を変えたときだけ流す。
// 必要なもの: ImageMagick（WebP の書き出し付き）と日本語のフォント
//   npx tsx scripts/make-demo-page-images.ts
const FONT = "/usr/share/fonts/opentype/ipaexfont-gothic/ipaexg.ttf";
const PROPERTY_COUNT = 3;

for (let p = 0; p < PROPERTY_COUNT; p++) {
  for (const page of demoPages(p)) {
    const out = `db/seed/demo-pages/p${p + 1}-${page.pageNumber}.webp`;
    execFileSync("convert", [
      "-size",
      "1200x1600",
      "xc:#FFFFFF",
      "(",
      "-size",
      "1040x",
      "-background",
      "none",
      "-fill",
      "#1B2627",
      "-font",
      FONT,
      "-pointsize",
      "52",
      `caption:${page.title}`,
      ")",
      "-geometry",
      "+80+120",
      "-composite",
      "(",
      "-size",
      "1040x",
      "-background",
      "none",
      "-fill",
      "#1B2627",
      "-font",
      FONT,
      "-pointsize",
      "36",
      "-interline-spacing",
      "18",
      `caption:${page.body}`,
      ")",
      "-geometry",
      "+80+280",
      "-composite",
      "(",
      "-size",
      "1040x",
      "-background",
      "none",
      "-fill",
      "#6F7E7F",
      "-font",
      FONT,
      "-pointsize",
      "28",
      `caption:テナントご利用ガイド  p.${page.pageNumber}`,
      ")",
      "-geometry",
      "+80+1500",
      "-composite",
      "-quality",
      "80",
      out,
    ]);
    console.log(out);
  }
}

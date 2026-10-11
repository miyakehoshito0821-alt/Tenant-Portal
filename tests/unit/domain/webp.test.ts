// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readWebpSize } from "@/domain/webp";

// API-31 の手順 3（WebP として読めること、幅 1,200px）。ヘッダーだけを読み、画像は展開しない
// （https://developers.google.com/speed/webp/docs/riff_container）
function riff(fourcc: string, payload: number[]): Uint8Array {
  const chunk = [...Buffer.from(fourcc, "ascii"), ...le32(payload.length)];
  const body = [...Buffer.from("WEBP", "ascii"), ...chunk, ...payload];
  return Uint8Array.from([
    ...Buffer.from("RIFF", "ascii"),
    ...le32(body.length),
    ...body,
  ]);
}

function le32(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
}

describe("readWebpSize", () => {
  it("非可逆（VP8）の幅と高さを読む（シードのページ画像は 1200×1600）", () => {
    const bytes = readFileSync("db/seed/demo-pages/p1-1.webp");

    expect(readWebpSize(bytes)).toEqual({ width: 1200, height: 1600 });
  });

  it("可逆（VP8L）の幅と高さを読む", () => {
    // 14 ビットずつ 幅 - 1、高さ - 1
    const bits = (1200 - 1) | ((1700 - 1) << 14);

    expect(
      readWebpSize(riff("VP8L", [0x2f, ...le32(bits), 0, 0, 0, 0, 0])),
    ).toEqual({
      width: 1200,
      height: 1700,
    });
  });

  it("拡張（VP8X）のキャンバスの幅と高さを読む", () => {
    const w = 1200 - 1;
    const h = 900 - 1;

    expect(
      readWebpSize(
        riff("VP8X", [
          0x10,
          0,
          0,
          0,
          w & 0xff,
          (w >> 8) & 0xff,
          w >> 16,
          h & 0xff,
          (h >> 8) & 0xff,
          h >> 16,
        ]),
      ),
    ).toEqual({ width: 1200, height: 900 });
  });

  it("PNG・短すぎるバイト列・知らないチャンクは null", () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    expect(readWebpSize(png)).toBeNull();
    expect(readWebpSize(Buffer.from("RIFF\0\0\0\0WEBP", "binary"))).toBeNull();
    expect(readWebpSize(riff("ABCD", new Array(10).fill(0)))).toBeNull();
    // VP8 の開始コード（9d 01 2a）が無い
    expect(readWebpSize(riff("VP8 ", new Array(10).fill(0)))).toBeNull();
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  TENANT_CODE_ALPHABET,
  formatTenantCode,
  generateTenantCode,
  hashTenantCode,
  normalizeTenantCode,
} from "@/domain/tenant-code";

// 検証設計書 §3「テナントコードの生成」: 12 文字、32 文字の集合だけ、4 文字ずつ区切って表示、照合は大文字・ハイフン除去
// API・IPO 契約書「認証」、R-01-1
describe("テナントコード", () => {
  it("集合は見間違えやすい I・O・0・1 を除いた 32 文字", () => {
    expect(TENANT_CODE_ALPHABET).toBe("ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    expect(new Set(TENANT_CODE_ALPHABET).size).toBe(32);
  });

  it("12 文字で、集合の文字だけでできている（暗号論的乱数の既定の乱数源）", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateTenantCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$/);
    }
  });

  it("乱数源を引数で受け、1 バイトから 1 文字を偏りなく選ぶ（256 は 32 で割り切れる）", () => {
    const bytes = Uint8Array.from([
      0, 1, 31, 32, 33, 255, 64, 95, 96, 127, 128, 159,
    ]);
    const code = generateTenantCode((n) => bytes.slice(0, n));
    // 0→A, 1→B, 31→9, 32→A, 33→B, 255→9, 64→A, 95→9, 96→A, 127→9, 128→A, 159→9
    expect(code).toBe("AB9AB9A9A9A9");
  });

  it("表示は 4 文字ずつハイフンで区切る", () => {
    expect(formatTenantCode("ABCDEFGHJKLM")).toBe("ABCD-EFGH-JKLM");
  });

  it("照合用に大文字にそろえ、ハイフンと空白を除く", () => {
    expect(normalizeTenantCode(" abcd-efgh jklm ")).toBe("ABCDEFGHJKLM");
  });

  it("全角の英数字・ハイフン・空白、かな入力の長音「ー」やダッシュ類も、半角と同じにそろえる", () => {
    expect(normalizeTenantCode("ＡＢＣＤ－ＥＦＧＨ－ＪＫＬＭ")).toBe(
      "ABCDEFGHJKLM",
    );
    expect(normalizeTenantCode("ａｂｃｄ　ｅｆｇｈ　２３４５")).toBe(
      "ABCDEFGH2345",
    );
    expect(normalizeTenantCode("ABCDーEFGH‐JKLM")).toBe("ABCDEFGHJKLM");
    expect(normalizeTenantCode("ABCD−EFGH―JKLM–2345—6789")).toBe(
      "ABCDEFGHJKLM23456789",
    );
  });

  it("生の入力が 128 文字を超えたら正規化せずに空を返す（NFKC の処理時間が長さの 2 乗で増えるため）", () => {
    const padded = `${" ".repeat(116)}ABCDEFGHJKLM`;
    expect(padded).toHaveLength(128);
    expect(normalizeTenantCode(padded)).toBe("ABCDEFGHJKLM");
    expect(normalizeTenantCode(` ${padded}`)).toBe("");

    // 結合文字を並べた 1MB 近い入力でも、すぐに返る
    const combining = "̖́ͅ".repeat(110_000);
    const started = performance.now();
    expect(normalizeTenantCode(combining)).toBe("");
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("HMAC-SHA256 は 16 進 64 文字で、表記の揺れ（小文字・ハイフン・空白）があっても同じ値になる", () => {
    const key = "k".repeat(48);
    const a = hashTenantCode("ABCD-EFGH-JKLM", key);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(hashTenantCode("abcd efgh jklm", key)).toBe(a);
    expect(hashTenantCode("ABCDEFGHJKLM", key)).toBe(a);
    expect(hashTenantCode("ＡＢＣＤーＥＦＧＨーＪＫＬＭ", key)).toBe(a);
  });

  it("鍵が違えば HMAC も違う", () => {
    expect(hashTenantCode("ABCDEFGHJKLM", "a".repeat(48))).not.toBe(
      hashTenantCode("ABCDEFGHJKLM", "b".repeat(48)),
    );
  });
});

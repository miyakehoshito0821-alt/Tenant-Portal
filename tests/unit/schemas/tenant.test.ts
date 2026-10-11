// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseTenantName } from "@/domain/schemas/tenant";

// TC-37 テナント名の規則（R-08-6、画面設計書 S-10 の入力バリデーション）。S-10 と API-18 で同じ判定とメッセージ
describe("TC-37 テナント名の規則", () => {
  it("TC-37 #1 空（空白だけも）: name「テナント名を入力してください」", () => {
    expect(parseTenantName("")).toEqual({
      ok: false,
      fields: { name: "テナント名を入力してください" },
    });
    expect(parseTenantName("   ")).toEqual({
      ok: false,
      fields: { name: "テナント名を入力してください" },
    });
    expect(parseTenantName(undefined)).toEqual({
      ok: false,
      fields: { name: "テナント名を入力してください" },
    });
  });

  it("TC-37 #2 101 文字: name「テナント名は 100 文字以内で入力してください」", () => {
    expect(parseTenantName("あ".repeat(101))).toEqual({
      ok: false,
      fields: { name: "テナント名は 100 文字以内で入力してください" },
    });
  });

  it("TC-37 #3 100 文字は通り、前後の空白を除く", () => {
    expect(parseTenantName("あ".repeat(100))).toEqual({
      ok: true,
      name: "あ".repeat(100),
    });
    expect(parseTenantName("  テスト商事 ")).toEqual({
      ok: true,
      name: "テスト商事",
    });
  });
});

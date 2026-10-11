// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseBookFile, parseBookName } from "@/domain/schemas/book";

// 冊の入力の規則（R-10-1, R-10-2, R-10-7, ADR-011、画面設計書 S-12 の入力バリデーション）。S-12 と API-26・API-27 で同じ判定
describe("冊名（API-26 の name）", () => {
  it("空は「冊名を入力してください」、101 文字は「冊名は 100 文字以内で入力してください」、前後の空白を除く", () => {
    expect(parseBookName("  ")).toEqual({
      ok: false,
      fields: { name: "冊名を入力してください" },
    });
    expect(parseBookName("あ".repeat(101))).toEqual({
      ok: false,
      fields: { name: "冊名は 100 文字以内で入力してください" },
    });
    expect(parseBookName(" 設備利用ガイド ")).toEqual({
      ok: true,
      name: "設備利用ガイド",
    });
  });
});

describe("PDF ファイル（API-26・API-27 の fileName・fileSize・pageCount）", () => {
  const valid = {
    fileName: "設備利用ガイド.pdf",
    fileSize: 1_048_576,
    pageCount: 12,
  };

  it("正しい値は通る（50MB・150 ページは境界で通る）", () => {
    expect(parseBookFile(valid)).toEqual({ ok: true, data: valid });
    expect(
      parseBookFile({ ...valid, fileSize: 52_428_800, pageCount: 150 }).ok,
    ).toBe(true);
  });

  it("ファイルが無い（ファイル名・大きさが無い）は「PDF ファイルを選んでください」", () => {
    expect(parseBookFile({})).toEqual({
      ok: false,
      fields: { file: "PDF ファイルを選んでください" },
    });
    expect(parseBookFile({ ...valid, fileName: "" })).toEqual({
      ok: false,
      fields: { file: "PDF ファイルを選んでください" },
    });
  });

  it("50MB を超えると「PDF ファイルは 50MB 以内にしてください」", () => {
    expect(parseBookFile({ ...valid, fileSize: 52_428_801 })).toEqual({
      ok: false,
      fields: { file: "PDF ファイルは 50MB 以内にしてください" },
    });
  });

  it("151 ページは「PDF は 150 ページまでにしてください。冊を分けて追加してください。」（ADR-011）", () => {
    expect(parseBookFile({ ...valid, pageCount: 151 })).toEqual({
      ok: false,
      fields: {
        file: "PDF は 150 ページまでにしてください。冊を分けて追加してください。",
      },
    });
  });

  it("ページ数が数えられていない（0・小数・無い）・ファイル名が 256 文字は「PDF 以外のファイルは追加できません」", () => {
    for (const bad of [
      { ...valid, pageCount: 0 },
      { ...valid, pageCount: 1.5 },
      { ...valid, pageCount: undefined },
      { ...valid, fileName: `${"a".repeat(252)}.pdf` },
    ]) {
      expect(parseBookFile(bad)).toEqual({
        ok: false,
        fields: { file: "PDF 以外のファイルは追加できません" },
      });
    }
  });
});

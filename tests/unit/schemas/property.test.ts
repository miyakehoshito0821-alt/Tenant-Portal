// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parsePropertyInput } from "@/domain/schemas/property";

// TC-38 物件の入力の規則（R-09-1、画面設計書 S-11 の入力バリデーション）。S-11・S-12 と API-22・API-24 で同じ判定
const valid = {
  name: "日本橋 三和ビル",
  emergencyName: "防災センター（24 時間）",
  emergencyTel: "03-3241-5510",
  officeName: "三和ビルマネジメント",
  officeTel: "03-3241-5500",
};

function fieldsOf(input: Record<string, unknown>): Record<string, string> {
  const result = parsePropertyInput(input);
  return result.ok ? {} : result.fields;
}

describe("TC-38 物件の入力の規則", () => {
  it("正しい入力は通り、前後の空白を除く", () => {
    expect(
      parsePropertyInput({ ...valid, name: "  日本橋 三和ビル " }),
    ).toEqual({
      ok: true,
      data: valid,
    });
  });

  it("TC-38 #1 物件名が空: name「物件名を入力してください」", () => {
    expect(fieldsOf({ ...valid, name: " " })).toEqual({
      name: "物件名を入力してください",
    });
  });

  it("TC-38 #2 緊急連絡先・管理会社の名称と電話番号のどれか 1 つが空（4 通り）", () => {
    expect(fieldsOf({ ...valid, emergencyName: "" })).toEqual({
      emergencyName: "緊急連絡先の名称を入力してください",
    });
    expect(fieldsOf({ ...valid, emergencyTel: "" })).toEqual({
      emergencyTel: "緊急連絡先の電話番号を入力してください",
    });
    expect(fieldsOf({ ...valid, officeName: "" })).toEqual({
      officeName: "管理会社の連絡先の名称を入力してください",
    });
    expect(fieldsOf({ ...valid, officeTel: "" })).toEqual({
      officeTel: "管理会社の電話番号を入力してください",
    });
  });

  it("TC-38 #3 名称は 100 文字まで（物件名・緊急連絡先の名称・管理会社の連絡先の名称）", () => {
    expect(fieldsOf({ ...valid, name: "あ".repeat(101) })).toEqual({
      name: "物件名は 100 文字以内で入力してください",
    });
    expect(fieldsOf({ ...valid, emergencyName: "あ".repeat(101) })).toEqual({
      emergencyName: "緊急連絡先の名称は 100 文字以内で入力してください",
    });
    expect(fieldsOf({ ...valid, officeName: "あ".repeat(101) })).toEqual({
      officeName: "管理会社の連絡先の名称は 100 文字以内で入力してください",
    });
    expect(fieldsOf({ ...valid, name: "あ".repeat(100) })).toEqual({});
  });

  it("TC-38 #4 電話番号は数字とハイフンで数字 10〜11 桁（「03-12」は形式のエラー）", () => {
    const message =
      "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）";
    expect(fieldsOf({ ...valid, emergencyTel: "03-12" })).toEqual({
      emergencyTel: message,
    });
    expect(fieldsOf({ ...valid, officeTel: "03-1234-ABCD" })).toEqual({
      officeTel: message,
    });
    expect(fieldsOf({ ...valid, officeTel: "09012345678" })).toEqual({});
  });

  it("複数の項目のエラーは同時に出す", () => {
    expect(
      fieldsOf({
        name: "",
        emergencyName: "",
        emergencyTel: "",
        officeName: "",
        officeTel: "",
      }),
    ).toEqual({
      name: "物件名を入力してください",
      emergencyName: "緊急連絡先の名称を入力してください",
      emergencyTel: "緊急連絡先の電話番号を入力してください",
      officeName: "管理会社の連絡先の名称を入力してください",
      officeTel: "管理会社の電話番号を入力してください",
    });
  });
});

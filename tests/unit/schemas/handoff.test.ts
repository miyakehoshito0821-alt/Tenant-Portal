// @vitest-environment node
import { describe, expect, it } from "vitest";

import { parseHandoffInput } from "@/domain/schemas/handoff";

// TC-19 引き継ぎの入力の規則（R-05-2〜R-05-5、画面設計書 S-04 の入力バリデーション）。
// 画面（S-04）とサーバー（API-07）で同じ判定とメッセージを使う
const valid = {
  name: "山本 彩",
  dept: "総務部",
  tel: "03-1234-5678",
  email: "yamamoto@example.com",
  callback: "tel",
};

function fieldsOf(input: Record<string, unknown>): Record<string, string> {
  const result = parseHandoffInput(input);
  return result.ok ? {} : result.fields;
}

describe("TC-19 引き継ぎの入力の規則", () => {
  it("正しい入力は通り、前後の空白を除く。部署・電話・メールの空は null", () => {
    expect(
      parseHandoffInput({
        name: "  山本 彩 ",
        dept: "",
        tel: " 090-1234-5678 ",
        email: "",
        callback: "tel",
      }),
    ).toEqual({
      ok: true,
      data: {
        name: "山本 彩",
        dept: null,
        tel: "090-1234-5678",
        email: null,
        callback: "tel",
      },
    });
  });

  it("TC-19 #1 氏名が空（空白だけも）: name「氏名を入力してください」", () => {
    expect(fieldsOf({ ...valid, name: "" })).toEqual({
      name: "氏名を入力してください",
    });
    expect(fieldsOf({ ...valid, name: "   " })).toEqual({
      name: "氏名を入力してください",
    });
  });

  it("TC-19 #2 氏名 51 文字: name「氏名は 50 文字以内で入力してください」。50 文字は通る", () => {
    expect(fieldsOf({ ...valid, name: "あ".repeat(51) })).toEqual({
      name: "氏名は 50 文字以内で入力してください",
    });
    expect(fieldsOf({ ...valid, name: "あ".repeat(50) })).toEqual({});
  });

  it("TC-19 #3 部署 51 文字: dept「部署は 50 文字以内で入力してください」", () => {
    expect(fieldsOf({ ...valid, dept: "あ".repeat(51) })).toEqual({
      dept: "部署は 50 文字以内で入力してください",
    });
  });

  it("TC-19 #4 電話とメールの両方が空: either だけ（tel・email のエラーは出ない）", () => {
    expect(fieldsOf({ ...valid, tel: "", email: "" })).toEqual({
      either: "電話番号かメールアドレスのどちらかを入力してください",
    });
    expect(
      fieldsOf({ ...valid, tel: "", email: "", callback: "mail" }),
    ).toEqual({
      either: "電話番号かメールアドレスのどちらかを入力してください",
    });
  });

  it("TC-19 #5 折り返し = 電話で電話が空、メールあり: tel「折り返しに電話を選んだときは…」", () => {
    expect(fieldsOf({ ...valid, tel: "", callback: "tel" })).toEqual({
      tel: "折り返しに電話を選んだときは、電話番号を入力してください",
    });
  });

  it("TC-19 #6 折り返し = メールでメールが空、電話あり: email「折り返しにメールを選んだときは…」", () => {
    expect(fieldsOf({ ...valid, email: "", callback: "mail" })).toEqual({
      email: "折り返しにメールを選んだときは、メールアドレスを入力してください",
    });
  });

  it("TC-19 #7 折り返しが無い・一覧に無い値: callback「折り返しの方法を選んでください」", () => {
    expect(fieldsOf({ ...valid, callback: undefined })).toEqual({
      callback: "折り返しの方法を選んでください",
    });
    expect(fieldsOf({ ...valid, callback: "fax" })).toEqual({
      callback: "折り返しの方法を選んでください",
    });
  });

  it("TC-19 #8 電話「03-1234-567」（数字 9 桁）/「03-1234-ABCD」/ 数字 12 桁: tel の形式のエラー", () => {
    const message =
      "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）";
    expect(fieldsOf({ ...valid, tel: "03-1234-567" })).toEqual({
      tel: message,
    });
    expect(fieldsOf({ ...valid, tel: "03-1234-ABCD" })).toEqual({
      tel: message,
    });
    expect(fieldsOf({ ...valid, tel: "090-1234-56789" })).toEqual({
      tel: message,
    });
  });

  it("TC-19 #9 電話「090-1234-5678」（11 桁）/「0312345678」（10 桁）は通る", () => {
    expect(fieldsOf({ ...valid, tel: "090-1234-5678" })).toEqual({});
    expect(fieldsOf({ ...valid, tel: "0312345678" })).toEqual({});
  });

  it("TC-19 #10 メール「a@b」/ 255 文字: email「メールアドレスの形式が正しくありません」", () => {
    const message = "メールアドレスの形式が正しくありません";
    expect(fieldsOf({ ...valid, email: "a@b" })).toEqual({ email: message });
    expect(
      fieldsOf({ ...valid, email: `${"a".repeat(243)}@example.com` }),
    ).toEqual({ email: message });
  });

  it("TC-19 #11 部署が空、他は正しい: エラーなし（部署は任意）", () => {
    expect(fieldsOf({ ...valid, dept: "" })).toEqual({});
  });

  it("形式のエラーと R-05-4 のエラーが重なるときは形式のエラー。複数の欄のエラーは同時に出す", () => {
    expect(
      fieldsOf({
        ...valid,
        tel: "03-1234-ABCD",
        email: "a@b",
        callback: "mail",
      }),
    ).toEqual({
      tel: "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
      email: "メールアドレスの形式が正しくありません",
    });
    expect(fieldsOf({ name: "", tel: "", email: "" })).toEqual({
      name: "氏名を入力してください",
      either: "電話番号かメールアドレスのどちらかを入力してください",
      callback: "折り返しの方法を選んでください",
    });
  });
});

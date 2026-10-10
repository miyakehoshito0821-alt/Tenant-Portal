import { z } from "zod";

import { MESSAGES } from "@/domain/errors";

// API-07 の入力（R-05-2〜R-05-5、画面設計書 S-04 の入力バリデーション）。S-04（画面内）と API-07（サーバー）で
// 同じ判定とメッセージを使う。fields は入力欄の名前ごとのメッセージ（name / dept / tel / email / either / callback）

const NAME_MAX = 50;
const DEPT_MAX = 50;
const EMAIL_MAX = 254;
// 電話番号は数字とハイフンだけで、数字が 10〜11 桁（共通の電話番号の形式）
const TEL_CHARS = /^[0-9-]+$/;

export type HandoffInput = {
  name: string;
  dept: string | null;
  tel: string | null;
  email: string | null;
  callback: "tel" | "mail";
};

export type HandoffFields = Partial<
  Record<"name" | "dept" | "tel" | "email" | "either" | "callback", string>
>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function telIsValid(tel: string): boolean {
  const digits = tel.replace(/-/g, "").length;
  return TEL_CHARS.test(tel) && digits >= 10 && digits <= 11;
}

function emailIsValid(email: string): boolean {
  return email.length <= EMAIL_MAX && z.email().safeParse(email).success;
}

export function parseHandoffInput(
  raw: Record<string, unknown>,
): { ok: true; data: HandoffInput } | { ok: false; fields: HandoffFields } {
  const name = text(raw.name);
  const dept = text(raw.dept);
  const tel = text(raw.tel);
  const email = text(raw.email);
  const callback =
    raw.callback === "tel" || raw.callback === "mail" ? raw.callback : null;
  const fields: HandoffFields = {};

  if (name === "") fields.name = MESSAGES["S-04.name.required"];
  else if (name.length > NAME_MAX) fields.name = MESSAGES["S-04.name.max"];
  if (dept.length > DEPT_MAX) fields.dept = MESSAGES["S-04.dept.max"];

  // 両方が空なら either だけ。形式のエラーと R-05-4 のエラーが重なるときは形式のエラー
  if (tel === "" && email === "") {
    fields.either = MESSAGES["S-04.either"];
  } else {
    if (tel !== "" && !telIsValid(tel)) {
      fields.tel = MESSAGES["S-04.tel.format"];
    } else if (tel === "" && callback === "tel") {
      fields.tel = MESSAGES["S-04.tel.callback"];
    }
    if (email !== "" && !emailIsValid(email)) {
      fields.email = MESSAGES["S-04.email.format"];
    } else if (email === "" && callback === "mail") {
      fields.email = MESSAGES["S-04.email.callback"];
    }
  }
  if (!callback) fields.callback = MESSAGES["S-04.callback"];

  if (Object.keys(fields).length > 0 || !callback) {
    return { ok: false, fields };
  }
  return {
    ok: true,
    data: {
      name,
      dept: dept === "" ? null : dept,
      tel: tel === "" ? null : tel,
      email: email === "" ? null : email,
      callback,
    },
  };
}

import { MESSAGES } from "@/domain/errors";

import { isTel } from "./tel";

// 物件の入力（R-09-1、画面設計書 S-11 の入力バリデーション）。S-11・S-12（画面内）と API-22・API-24（サーバー）で同じ判定
const NAME_MAX = 100;

export type PropertyInput = {
  name: string;
  emergencyName: string;
  emergencyTel: string;
  officeName: string;
  officeTel: string;
};

export type PropertyFields = Partial<Record<keyof PropertyInput, string>>;

const NAME_FIELDS = ["name", "emergencyName", "officeName"] as const;
const TEL_FIELDS = ["emergencyTel", "officeTel"] as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parsePropertyInput(
  raw: Record<string, unknown>,
): { ok: true; data: PropertyInput } | { ok: false; fields: PropertyFields } {
  const data: PropertyInput = {
    name: text(raw.name),
    emergencyName: text(raw.emergencyName),
    emergencyTel: text(raw.emergencyTel),
    officeName: text(raw.officeName),
    officeTel: text(raw.officeTel),
  };
  const fields: PropertyFields = {};
  for (const key of NAME_FIELDS) {
    if (data[key] === "") fields[key] = MESSAGES[`S-11.${key}.required`];
    else if (data[key].length > NAME_MAX) {
      fields[key] = MESSAGES[`S-11.${key}.max`];
    }
  }
  for (const key of TEL_FIELDS) {
    if (data[key] === "") fields[key] = MESSAGES[`S-11.${key}.required`];
    else if (!isTel(data[key])) fields[key] = MESSAGES["S-11.tel.format"];
  }
  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, data };
}

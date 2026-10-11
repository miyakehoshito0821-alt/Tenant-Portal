import { MESSAGES } from "@/domain/errors";

// テナント名（R-08-6、画面設計書 S-10 の入力バリデーション）。S-10（画面内）と API-18（サーバー）で同じ判定
const NAME_MAX = 100;

export function parseTenantName(
  raw: unknown,
): { ok: true; name: string } | { ok: false; fields: { name: string } } {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name === "") {
    return { ok: false, fields: { name: MESSAGES["S-10.name.required"] } };
  }
  if (name.length > NAME_MAX) {
    return { ok: false, fields: { name: MESSAGES["S-10.name.max"] } };
  }
  return { ok: true, name };
}

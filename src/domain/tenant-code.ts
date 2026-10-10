import { createHmac, randomBytes } from "node:crypto";

// テナントコード（API・IPO 契約書「認証」、R-01-1、R-08-2）。
// 見間違えやすい I・O・0・1 を除いた 32 文字から 12 文字を選び、4 文字ずつハイフンで区切って見せる
export const TENANT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 12;
const GROUP = 4;

// 乱数源はテストで差し替える（検証設計書 前提環境）。既定は暗号論的乱数
export type RandomBytes = (size: number) => Uint8Array;

export function generateTenantCode(random: RandomBytes = randomBytes): string {
  const bytes = random(CODE_LENGTH);
  // 256 は 32 で割り切れるので、下位 5 ビットで選べば偏らない
  return Array.from(bytes, (b) => TENANT_CODE_ALPHABET[b & 31]).join("");
}

export function formatTenantCode(code: string): string {
  return code.match(new RegExp(`.{1,${GROUP}}`, "g"))?.join("-") ?? code;
}

// 照合の前に大文字にそろえ、ハイフンと空白を除く
export function normalizeTenantCode(input: string): string {
  return input.toUpperCase().replace(/[-\s]/g, "");
}

// DB にはコードそのものではなく、この HMAC-SHA256（16 進）だけを持つ（T-02.code_hmac）
export function hashTenantCode(code: string, key: string): string {
  return createHmac("sha256", key)
    .update(normalizeTenantCode(code))
    .digest("hex");
}
